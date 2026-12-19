import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { resolveMx } from "node:dns/promises";
import net, { type Socket } from "node:net";
import tls from "node:tls";
import type { Pool } from "pg";
import type { EmailAttachment, EmailConnector, EmailMessage } from "../module-sdk.js";

export type EmailMode = "direct" | "smtp";
export type SmtpSecurity = "none" | "starttls" | "tls";
export type EmailSettingsDraft = {
  mode: EmailMode; enabled: boolean; fromName: string; fromEmail: string;
  smtpHost: string; smtpPort: number; smtpSecurity: SmtpSecurity; smtpUsername: string;
  smtpPassword: string; clearPassword: boolean;
};
type StoredSettings = Omit<EmailSettingsDraft, "smtpPassword" | "clearPassword"> & { encryptedSmtpPassword: string | null; passwordConfigured: boolean };
type DbSettings = { mode: EmailMode; enabled: boolean; from_name: string; from_email: string; smtp_host: string; smtp_port: number; smtp_security: SmtpSecurity; smtp_username: string; encrypted_smtp_password: string | null };

function encryptionKey() {
  const keySource = process.env.SMART_CHURCH_EMAIL_ENCRYPTION_KEY?.trim() || process.env.DATABASE_URL;
  if (!keySource) throw new Error("Set SMART_CHURCH_EMAIL_ENCRYPTION_KEY or DATABASE_URL before configuring SMTP credentials.");
  return createHash("sha256").update(`smart-church/email-worker/v1:${keySource}`).digest();
}
export function emailEncryptionKeyFingerprint() {
  return createHash("sha256").update(encryptionKey()).digest("hex");
}
function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}
function decrypt(value: string) {
  const [iv, tag, ciphertext] = value.split(".");
  if (!iv || !tag || !ciphertext) throw new Error("Stored SMTP credentials are invalid. Re-enter the password.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

export function encryptEmailSecret(value: string) { return encrypt(value); }
export function decryptEmailSecret(value: string) { return decrypt(value); }

function validEmail(value: string) {
  return value.length <= 254 && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);
}

type SmtpMessage = {
  subject: string; text: string; html?: string; replyTo?: string; to: string[]; attachment?: EmailAttachment;
};

const calendarAttachmentBytes = 64 * 1024;
const calendarAttachmentType = "text/calendar; charset=UTF-8";

function calendarAttachment(attachments: EmailMessage["attachments"]): EmailAttachment | undefined {
  if (attachments === undefined) return undefined;
  if (!Array.isArray(attachments) || attachments.length > 1) {
    throw new Error("An email can contain at most one Calendar file.");
  }
  if (attachments.length === 0) return undefined;
  const attachment = attachments[0];
  if (!attachment || typeof attachment.filename !== "string" || attachment.filename !== cleanHeader(attachment.filename)
    || !/^[a-z0-9][a-z0-9 _-]{0,79}\.ics$/i.test(attachment.filename)
    || typeof attachment.contentType !== "string" || attachment.contentType !== cleanHeader(attachment.contentType)
    || !/^text\/calendar(?:; *charset=UTF-8)?$/i.test(attachment.contentType)
    || !Buffer.isBuffer(attachment.content) || attachment.content.length < 1 || attachment.content.length > calendarAttachmentBytes) {
    throw new Error("Use a valid .ics file of up to 64 KiB for the Calendar attachment.");
  }
  return { filename: attachment.filename, contentType: calendarAttachmentType, content: Buffer.from(attachment.content) };
}

function ready(settings: DbSettings) {
  return settings.enabled && validEmail(settings.from_email) && (settings.mode === "direct" || Boolean(settings.smtp_host.trim()));
}

/** A rejected SMTP submission never reached an accepting server. An
 * interrupted DATA acknowledgement may already have accepted delivery. */
export class EmailDeliveryError extends Error {
  constructor(message:string,readonly outcome:"not-delivered"|"uncertain",readonly retryable=true){super(message);}
}
class SmtpReplyError extends Error {
  constructor(readonly replyCode:number,message:string){super(message);}
}
class SmtpChannel {
  private buffer = "";
  private lines: string[] = [];
  private waiter: ((line: string) => void) | undefined;
  private ended = false;
  private readonly onData = (chunk: Buffer) => {
    this.buffer += chunk.toString("utf8");
    while (this.buffer.includes("\n")) {
      const index = this.buffer.indexOf("\n");
      const line = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      if (this.waiter) { const next = this.waiter; this.waiter = undefined; next(line); } else this.lines.push(line);
    }
  };
  constructor(private socket: Socket) {
    socket.setTimeout(20_000, () => socket.destroy(new Error("SMTP server timed out.")));
    socket.on("data", this.onData);
    socket.on("close", () => { this.ended = true; this.waiter?.(""); this.waiter = undefined; });
    socket.on("error", () => { this.ended = true; this.waiter?.(""); this.waiter = undefined; });
  }
  write(line: string) { this.socket.write(`${line}\r\n`); }
  writeData(data: string) { this.socket.write(data); }
  async response() {
    const first = await this.readLine();
    if (!/^\d{3}[ -]/.test(first)) throw new Error(first ? `Unexpected SMTP response: ${first.slice(0, 200)}` : "SMTP connection closed unexpectedly.");
    const code = first.slice(0, 3);
    const lines = [first];
    let current = first;
    while (current.startsWith(`${code}-`)) {
      current = await this.readLine();
      if (!current.startsWith(`${code}-`) && !current.startsWith(`${code} `)) throw new Error("SMTP multiline response was interrupted or invalid.");
      lines.push(current);
    }
    return { code: Number(code), lines };
  }
  async expect(...codes: number[]) {
    const result = await this.response();
    if (!codes.includes(result.code)) throw new SmtpReplyError(result.code,`SMTP server replied ${result.code}: ${result.lines.at(-1)?.slice(4, 300) ?? "request rejected"}`);
    return result;
  }
  async upgradeTls(host: string) {
    this.socket.off("data", this.onData);
    const secure = tls.connect({ socket: this.socket, servername: host, rejectUnauthorized: true });
    secure.setTimeout(20_000,()=>secure.destroy(new Error("SMTP TLS connection timed out.")));
    await new Promise<void>((resolve, reject) => {
      secure.once("secureConnect", resolve);
      secure.once("error", reject);
      secure.once("close",()=>reject(new Error("SMTP TLS connection closed.")));
    });
    this.socket = secure;
    this.buffer = "";
    this.lines = [];
    secure.on("data",this.onData);
    secure.on("close",()=>{this.ended=true;this.waiter?.("");this.waiter=undefined;});
    secure.on("error",()=>{this.ended=true;this.waiter?.("");this.waiter=undefined;});
  }
  close() { this.socket.end(); }
  private readLine() {
    const line = this.lines.shift();
    if (line !== undefined) return Promise.resolve(line);
    if (this.ended) return Promise.resolve("");
    return new Promise<string>((resolve) => { this.waiter = resolve; });
  }
}

async function smtpConnect(host: string, port: number, secure: boolean) {
  const socket = secure
    ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
    : net.createConnection({ host, port });
  await new Promise<void>((resolve, reject) => {
    const connected = secure ? "secureConnect" : "connect";
    socket.once(connected, resolve);
    socket.once("error", reject);
    socket.setTimeout(20_000, () => socket.destroy(new Error("SMTP connection timed out.")));
  });
  return new SmtpChannel(socket);
}

function cleanHeader(value: string) { return value.replace(/[\r\n]+/g, " ").trim(); }
function encodedHeader(value: string) { return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString("base64")}?=`; }
function formatAddress(name: string, email: string) { return name.trim() ? `"${cleanHeader(name).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}" <${email}>` : email; }
function base64MimePart(data: string | Buffer, headers: string[]) {
  const bytes = typeof data === "string" ? Buffer.from(data) : data;
  const encoded = bytes.toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
  return [...headers, "Content-Transfer-Encoding: base64", "", encoded].join("\r\n");
}

function multipartMime(subtype: "alternative" | "mixed", parts: string[]) {
  const boundary = `smart-church-${randomBytes(16).toString("hex")}`;
  return [`Content-Type: multipart/${subtype}; boundary="${boundary}"`, "",
    ...parts.map(part => `--${boundary}\r\n${part}`), `--${boundary}--`].join("\r\n");
}

function mimeMessage(fromName: string, fromEmail: string, message: SmtpMessage) {
  const to = message.to.map((address) => address.trim());
  const headers = [
    `From: ${formatAddress(fromName, fromEmail)}`, `To: ${to.join(", ")}`,
    `Subject: ${encodedHeader(cleanHeader(message.subject))}`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomUUID()}@${fromEmail.split("@").at(-1)}>`, "MIME-Version: 1.0",
    ...(message.replyTo ? [`Reply-To: ${cleanHeader(message.replyTo)}`] : []),
  ];
  const plain = base64MimePart(message.text, ["Content-Type: text/plain; charset=UTF-8"]);
  const body = message.html ? multipartMime("alternative", [
    plain, base64MimePart(message.html, ["Content-Type: text/html; charset=UTF-8"]),
  ]) : plain;
  const attachment = message.attachment && base64MimePart(message.attachment.content, [
    `Content-Type: ${message.attachment.contentType}`,
    `Content-Disposition: attachment; filename="${message.attachment.filename}"`,
  ]);
  return [...headers, attachment ? multipartMime("mixed", [body, attachment]) : body, ""].join("\r\n");
}

async function deliver(host: string, port: number, security: SmtpSecurity, opportunisticTls: boolean, username: string, password: string, fromName: string, fromEmail: string, message: SmtpMessage) {
  const senderDomain = fromEmail.split("@").at(-1)!;
  let channel: SmtpChannel;
  try { channel = await smtpConnect(host,port,security==="tls"); }
  catch (error) { throw new EmailDeliveryError(error instanceof Error ? error.message : "SMTP connection failed.","not-delivered"); }
  let messageWritten=false;
  try {
    await channel.expect(220);
    channel.write(`EHLO ${senderDomain}`);
    let hello = await channel.expect(250);
    if (security === "starttls" || (opportunisticTls && hello.lines.some((line) => /\bSTARTTLS\b/i.test(line)))) {
      if (!hello.lines.some((line) => /\bSTARTTLS\b/i.test(line))) throw new Error("The SMTP server does not offer STARTTLS.");
      channel.write("STARTTLS"); await channel.expect(220); await channel.upgradeTls(host);
      channel.write(`EHLO ${senderDomain}`); hello = await channel.expect(250);
    }
    if (username || password) {
      const authLine = hello.lines.find((line) => /\bAUTH\b/i.test(line));
      if (!authLine) throw new Error("The SMTP server does not offer authentication.");
      if (/\bPLAIN\b/i.test(authLine)) {
        channel.write("AUTH PLAIN " + Buffer.from(`\0${username}\0${password}`).toString("base64"));
        await channel.expect(235);
      } else if (/\bLOGIN\b/i.test(authLine)) {
        channel.write("AUTH LOGIN"); await channel.expect(334);
        channel.write(Buffer.from(username).toString("base64")); await channel.expect(334);
        channel.write(Buffer.from(password).toString("base64")); await channel.expect(235);
      } else throw new Error("The SMTP server does not offer a supported authentication method (PLAIN or LOGIN).");
    }
    channel.write(`MAIL FROM:<${fromEmail}>`); await channel.expect(250);
    for (const recipient of message.to) { channel.write(`RCPT TO:<${recipient}>`); await channel.expect(250, 251); }
    channel.write("DATA"); await channel.expect(354);
    const raw = mimeMessage(fromName, fromEmail, message);
    messageWritten=true;
    channel.writeData(raw.replace(/\r?\n/g, "\r\n").replace(/\r\n\./g, "\r\n..").replace(/\.$/g, "..") + "\r\n.\r\n");
    await channel.expect(250);
    // A successful DATA acknowledgement is acceptance. A failed QUIT cannot
    // turn it into a retryable error or cause a second delivery via another MX.
    try { channel.write("QUIT"); await channel.expect(221); } catch { /* already accepted */ }
  } catch(error) {
    const rejected=error instanceof SmtpReplyError && error.replyCode>=400 && error.replyCode<600;
    throw new EmailDeliveryError(error instanceof Error ? error.message : "SMTP delivery failed.",messageWritten&&!rejected?"uncertain":"not-delivered",!(error instanceof SmtpReplyError&&error.replyCode>=500));
  } finally { channel.close(); }
}

export function createEmailConnector(pool: Pool | null, isDatabaseReady: () => boolean): EmailConnector {
  async function settings(departmentId?: string): Promise<DbSettings | null> {
    if (!pool || !isDatabaseReady()) return null;
    if (departmentId) {
      const scoped = await pool.query<DbSettings>(
        `SELECT mode,enabled,from_name,from_email,smtp_host,smtp_port,smtp_security,smtp_username,encrypted_smtp_password
           FROM email_worker_department_settings WHERE department_id=$1`, [departmentId],
      );
      if (scoped.rows[0]) return scoped.rows[0];
    }
    const result = await pool.query<DbSettings>(
      `SELECT mode,enabled,from_name,from_email,smtp_host,smtp_port,smtp_security,smtp_username,encrypted_smtp_password
         FROM installation_email_settings settings JOIN installations installation ON installation.id=settings.installation_id
        WHERE installation.is_current=true`,
    );
    return result.rows[0] ?? null;
  }
  return {
    isConfigured: async (departmentId) => { const current = await settings(departmentId); return current ? ready(current) : false; },
    send: async (message, departmentId) => {
      if (process.env.SMART_CHURCH_DEMO_MODE === "1") {
        throw new EmailDeliveryError("Email sending is disabled in this demo.","not-delivered");
      }
      const attachment = calendarAttachment(message.attachments);
      const current = await settings(departmentId);
      if (!current || !ready(current)) throw new EmailDeliveryError("Email delivery is not configured by the server administrator.","not-delivered");
      if (!pool || !isDatabaseReady()) throw new EmailDeliveryError("User email addresses are unavailable because the database is offline.","not-delivered");
      const recipientEmail = "recipientUserId" in message
        ? (await pool.query<{ email: string | null }>("SELECT email FROM app_users WHERE id=$1", [message.recipientUserId])).rows[0]?.email?.trim()
        : message.recipientEmail.trim();
      if (!recipientEmail || !validEmail(recipientEmail)) throw new EmailDeliveryError("The selected recipient has no valid email address.","not-delivered");
      const recipientList = [recipientEmail];
      if (!recipientList.length || recipientList.some((address) => !validEmail(address.trim()))) throw new EmailDeliveryError("Enter valid recipient email addresses.","not-delivered");
      if (pool && isDatabaseReady()) {
        const {rows:[storage]}=await pool.query<{present:boolean}>("SELECT to_regclass('public.module_notification_email_suppressions') IS NOT NULL AS present");
        if(storage?.present){
          const suppressed = await pool.query("SELECT 1 FROM module_notification_email_suppressions WHERE email=ANY($1::text[])", [recipientList.map((address) => address.trim().toLowerCase())]);
          if (suppressed.rowCount) throw new EmailDeliveryError("Email delivery is unavailable for this recipient.","not-delivered",false);
        }
      }
      if (!message.subject.trim() || message.subject.length > 998 || message.text.length > 1_000_000 || (message.html?.length ?? 0) > 1_000_000) throw new EmailDeliveryError("The email content is empty or too large.","not-delivered");
      if (message.replyTo && !validEmail(message.replyTo.trim())) throw new EmailDeliveryError("The reply-to email address is invalid.","not-delivered");
      const password = current.encrypted_smtp_password ? decrypt(current.encrypted_smtp_password) : "";
      const messageId = `<${randomUUID()}@${current.from_email.split("@").at(-1)}>`;
      for (const recipientEmail of recipientList) {
        const recipientDomain = recipientEmail.split("@").at(-1)!;
        const hosts = current.mode === "smtp"
          ? [{ exchange: current.smtp_host, priority: 0 }]
          : await resolveMx(recipientDomain).then((mx) => mx.sort((a, b) => a.priority - b.priority)).catch(() => [{ exchange: recipientDomain, priority: 0 }]);
        if(current.mode==="direct"&&hosts.some(mx=>mx.exchange==="."||mx.exchange==="")){
          throw new EmailDeliveryError("The recipient domain does not accept email.","not-delivered",false);
        }
        if(!hosts.length)hosts.push({exchange:recipientDomain,priority:0});
        let lastError: unknown;
        for (const mx of hosts) {
          try {
            await deliver(mx.exchange, current.mode === "smtp" ? current.smtp_port : 25, current.mode === "smtp" ? current.smtp_security : "none", current.mode === "direct", current.mode === "smtp" ? current.smtp_username : "", current.mode === "smtp" ? password : "", current.from_name, current.from_email, { ...message, attachment, to: [recipientEmail] });
            lastError = null;
            break;
          } catch (error) {
            if (error instanceof EmailDeliveryError && error.outcome==="uncertain") throw error;
            lastError=error;
          }
        }
        if (lastError) throw lastError instanceof EmailDeliveryError ? lastError : new EmailDeliveryError(lastError instanceof Error ? lastError.message : "Email could not be delivered.","not-delivered");
      }
      return { messageId };
    },
  };
}

export async function readEmailSettings(pool: Pool, installationId: string): Promise<StoredSettings> {
  const result = await pool.query<DbSettings>("SELECT * FROM installation_email_settings WHERE installation_id=$1", [installationId]);
  const row = result.rows[0];
  return row ? {
    mode: row.mode, enabled: row.enabled, fromName: row.from_name, fromEmail: row.from_email,
    smtpHost: row.smtp_host, smtpPort: row.smtp_port, smtpSecurity: row.smtp_security,
    smtpUsername: row.smtp_username, encryptedSmtpPassword: row.encrypted_smtp_password,
    passwordConfigured: Boolean(row.encrypted_smtp_password),
  } : {
    mode: "direct", enabled: false, fromName: "Smart Church", fromEmail: "",
    smtpHost: "", smtpPort: 587, smtpSecurity: "starttls", smtpUsername: "",
    encryptedSmtpPassword: null, passwordConfigured: false,
  };
}

export async function saveEmailSettings(pool: Pool, installationId: string, draft: EmailSettingsDraft) {
  const old = await readEmailSettings(pool, installationId);
  const encryptedPassword = draft.clearPassword ? null : draft.smtpPassword ? encrypt(draft.smtpPassword) : old.encryptedSmtpPassword;
  await pool.query(
    `INSERT INTO installation_email_settings (installation_id,mode,enabled,from_name,from_email,smtp_host,smtp_port,smtp_security,smtp_username,encrypted_smtp_password,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
     ON CONFLICT (installation_id) DO UPDATE SET mode=EXCLUDED.mode,enabled=EXCLUDED.enabled,from_name=EXCLUDED.from_name,from_email=EXCLUDED.from_email,smtp_host=EXCLUDED.smtp_host,smtp_port=EXCLUDED.smtp_port,smtp_security=EXCLUDED.smtp_security,smtp_username=EXCLUDED.smtp_username,encrypted_smtp_password=EXCLUDED.encrypted_smtp_password,updated_at=now()`,
    [installationId,draft.mode,draft.enabled,draft.fromName.trim(),draft.fromEmail.trim(),draft.smtpHost.trim(),draft.smtpPort,draft.smtpSecurity,draft.smtpUsername.trim(),encryptedPassword],
  );
}

export async function readDepartmentEmailSettings(pool: Pool, departmentId: string): Promise<StoredSettings> {
  const result = await pool.query<DbSettings>("SELECT * FROM email_worker_department_settings WHERE department_id=$1", [departmentId]);
  const row = result.rows[0];
  if (row) return {
    mode: row.mode, enabled: row.enabled, fromName: row.from_name, fromEmail: row.from_email,
    smtpHost: row.smtp_host, smtpPort: row.smtp_port, smtpSecurity: row.smtp_security,
    smtpUsername: row.smtp_username, encryptedSmtpPassword: row.encrypted_smtp_password,
    passwordConfigured: Boolean(row.encrypted_smtp_password),
  };
  const installation = await pool.query<{ id: string }>("SELECT installation_id AS id FROM departments WHERE id=$1", [departmentId]);
  return installation.rows[0] ? readEmailSettings(pool, installation.rows[0].id) : readEmailSettings(pool, "");
}

export async function saveDepartmentEmailSettings(pool: Pool, departmentId: string, draft: EmailSettingsDraft) {
  const old = await readDepartmentEmailSettings(pool, departmentId);
  const encryptedPassword = draft.clearPassword ? null : draft.smtpPassword ? encrypt(draft.smtpPassword) : old.encryptedSmtpPassword;
  await pool.query(
    `INSERT INTO email_worker_department_settings (department_id,mode,enabled,from_name,from_email,smtp_host,smtp_port,smtp_security,smtp_username,encrypted_smtp_password,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
     ON CONFLICT (department_id) DO UPDATE SET mode=EXCLUDED.mode,enabled=EXCLUDED.enabled,from_name=EXCLUDED.from_name,from_email=EXCLUDED.from_email,smtp_host=EXCLUDED.smtp_host,smtp_port=EXCLUDED.smtp_port,smtp_security=EXCLUDED.smtp_security,smtp_username=EXCLUDED.smtp_username,encrypted_smtp_password=EXCLUDED.encrypted_smtp_password,updated_at=now()`,
    [departmentId,draft.mode,draft.enabled,draft.fromName.trim(),draft.fromEmail.trim(),draft.smtpHost.trim(),draft.smtpPort,draft.smtpSecurity,draft.smtpUsername.trim(),encryptedPassword],
  );
}

import {
  createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual,
} from "node:crypto";
import type { Pool, PoolClient } from "pg";

const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const hashPattern = /^[0-9a-f]{64}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const maxRevision = 2_147_483_647;
const recoveryCount = 10;
const maxChallengeAttempts = 5;
const maxAccountFailures = 20;
const loginTtlMs = 5 * 60_000;
const enrollmentTtlMs = 10 * 60_000;
const periodMs = 30_000;
const issuer = "Smart-Church";

function configuredKey() {
  return process.env.SMART_CHURCH_MFA_ENCRYPTION_KEY?.trim()
    || process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY?.trim() || null;
}
export function mfaKeyAvailable(): boolean {
  return configuredKey() !== null;
}
function encryptionKey() {
  const source = configuredKey();
  return source ? createHmac("sha256", source).update("smart-church/auth/mfa/encryption/v1").digest() : null;
}
function secretAad(userId: string) {
  if (!uuidPattern.test(userId)) throw new Error("Invalid MFA account identity.");
  return Buffer.from("smart-church/auth/mfa/secret/v1:" + userId.toLowerCase(), "utf8");
}
function encodeBase32(input: Buffer) {
  let result = "", carry = 0, bits = 0;
  for (const byte of input) {
    carry = (carry << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += base32Alphabet[(carry >>> bits) & 31];
    }
  }
  if (bits) result += base32Alphabet[(carry << (5 - bits)) & 31];
  return result;
}
export function validMfaSeed(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z2-7]{32}$/.test(value);
}
function decodeSeed(seed: string) {
  if (!validMfaSeed(seed)) throw new Error("Invalid MFA seed.");
  const input = Buffer.alloc(20);
  let index = 0, carry = 0, bits = 0;
  for (const character of seed) {
    carry = (carry << 5) | base32Alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      input[index++] = (carry >>> bits) & 255;
    }
  }
  return input;
}
function canonicalBase64Url(value: string, bytes: number) {
  return /^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, "base64url").length === bytes
    && Buffer.from(value, "base64url").toString("base64url") === value;
}
export function validMfaSecretCiphertext(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 100) return false;
  const [version,iv,ciphertext,tag,...extra] = value.split(".");
  return version === "v1" && !extra.length && Boolean(iv && canonicalBase64Url(iv,12)
    && ciphertext && canonicalBase64Url(ciphertext,20) && tag && canonicalBase64Url(tag,16));
}
export function encryptMfaSecret(userId: string, seedBase32: string) {
  const key = encryptionKey();
  if (!key) throw new Error("MFA encryption is unavailable.");
  const seed = decodeSeed(seedBase32), iv = randomBytes(12);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(secretAad(userId));
    const ciphertext = Buffer.concat([cipher.update(seed),cipher.final()]);
    return ["v1",iv.toString("base64url"),ciphertext.toString("base64url"),cipher.getAuthTag().toString("base64url")].join(".");
  } finally {
    seed.fill(0); key.fill(0);
  }
}
export function decryptMfaSecret(userId: string, value: string) {
  const key = encryptionKey();
  if (!key) throw new Error("MFA encryption is unavailable.");
  try {
    if (!validMfaSecretCiphertext(value)) throw new Error("Invalid MFA ciphertext.");
    const [,iv,ciphertext,tag] = value.split(".");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv!, "base64url"));
    decipher.setAAD(secretAad(userId));
    decipher.setAuthTag(Buffer.from(tag!, "base64url"));
    const seed = Buffer.concat([decipher.update(Buffer.from(ciphertext!, "base64url")),decipher.final()]);
    try {
      return encodeBase32(seed);
    } finally {
      seed.fill(0);
    }
  } catch {
    throw new Error("MFA secret cannot be decrypted.");
  } finally { key.fill(0); }
}

/** RFC 6238 dynamic truncation. Production uses six digits and 30-second periods. */
export function totpAtStep(seed: Buffer, step: bigint, digits = 6) {
  if (step < 0n || step > 0xffffffffffffffffn || (digits !== 6 && digits !== 8)) throw new Error("Invalid TOTP parameters.");
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(step);
  const digest = createHmac("sha1",seed).update(counter).digest(), offset = digest[digest.length-1]! & 15;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 10 ** digits).padStart(digits,"0");
}
function sameString(left: string, right: string) {
  const a = Buffer.from(left,"utf8"), b = Buffer.from(right,"utf8");
  return a.length === b.length && timingSafeEqual(a,b);
}
export function matchingTotpStep(seedBase32: string, code: unknown, lastUsed: bigint | null, now = Date.now()): bigint | null {
  if (typeof code !== "string" || !/^\d{6}$/.test(code) || !validMfaSeed(seedBase32) || !Number.isSafeInteger(now) || now < 0) return null;
  const current = BigInt(Math.floor(now / periodMs)), seed = decodeSeed(seedBase32);
  let matched: bigint | null = null;
  try {
    for (const step of [current-1n,current,current+1n]) {
      if (step < 0n) continue;
      const matches = sameString(code,totpAtStep(seed,step));
      // Choose the highest matching unused step, including the rare case of an
      // identical numerical code in two neighbouring periods.
      if (matches && (lastUsed === null || step > lastUsed)) matched = step;
    }
    return matched;
  } finally { seed.fill(0); }
}
function sha256(value: string) {
  return createHash("sha256").update(value,"utf8").digest("hex");
}
function passwordFingerprint(hash: string) {
  return sha256("smart-church/auth/mfa/password-fingerprint/v1\0" + hash);
}
function tokenHash(token: string) {
  return sha256("smart-church/auth/mfa/challenge/v1\0" + token);
}
function recoveryHash(code: string) {
  return sha256("smart-church/auth/mfa/recovery/v1\0" + code);
}
export function validMfaRecoveryHashes(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= recoveryCount && value.every(item => typeof item === "string" && hashPattern.test(item))
    && new Set(value).size === value.length;
}
function normalizeRecoveryCode(input: unknown) {
  if (typeof input !== "string" || input.length > 100) return null;
  const canonical = input.trim().replaceAll("-","").toUpperCase();
  return /^[0-9A-F]{32}$/.test(canonical) ? canonical : null;
}
function newRecoveryCodes() {
  const raw = new Set<string>();
  while (raw.size < recoveryCount) raw.add(randomBytes(16).toString("hex").toUpperCase());
  return {
    codes: [...raw].map(code => code.match(/.{4}/g)!.join("-")),
    hashes: [...raw].map(recoveryHash),
  };
}

type Db = Pick<PoolClient,"query">;
type MfaAccount = {
  id: string; username: string; password_hash: string | null; is_enabled: boolean; is_service_user: boolean; is_demo_account: boolean;
  role: string; server_permissions: string[]; must_change_password: boolean; can_change_password: boolean;
  support_access_allowed: boolean; support_access_generation: string | null; support_access_deadline: Date | null;
  mfa_required: boolean; mfa_group_required: boolean; mfa_person_required: boolean; mfa_secret: string | null; mfa_last_used_step: string | null;
  mfa_recovery_hashes: unknown; mfa_revision: number; mfa_recovery_generation: number; mfa_failed_attempts: number; mfa_locked_until: Date | null;
};
export type MfaChallengeMode = "login" | "required_enrollment" | "settings_enrollment";
type Pending = {
  user_id: string; token_hash: string; kind: MfaChallengeMode; seed_cipher: string | null;
  expected_revision: number; password_fingerprint: string; expires_at: Date; attempts: number;
};
export type MfaFailure = { status: "invalid" | "stale" | "unavailable" | "locked" | "expired" | "already_enabled" | "not_enabled" | "required"; retryAfterSeconds?: number };
export type MfaVerified = { status: "verified"; userId: string; passwordHash: string; mfaRevision: number; supportGeneration: string | null; recoveryCodes?: string[] };
export type MfaChallengeResult = MfaFailure
  | { status: "not_required"; passwordHash: string; mfaRevision: number; supportGeneration: string | null }
  | { status: "challenge"; mode: MfaChallengeMode; token: string; expiresAt: string; revision: number; secret?: string; otpauthUri?: string };
type MfaPolicyResult = MfaFailure | { status: "updated"; mfaRevision: number };
type MfaStatus = { required: boolean; directRequired: boolean; groupRequired: boolean; personRequired: boolean; enabled: boolean; revision: number; recoveryCodesRemaining: number; available: boolean };
const accountColumns = "id,username,password_hash,is_enabled,is_service_user,is_demo_account,role,server_permissions,must_change_password,can_change_password,mfa_required,mfa_secret,mfa_last_used_step,mfa_recovery_hashes,mfa_revision,mfa_recovery_generation,mfa_failed_attempts,mfa_locked_until";

const derivedPolicyColumns = "account_group_mfa_required(id) AS mfa_group_required, account_person_mfa_required(id) AS mfa_person_required, account_support_access_allowed(id) AS support_access_allowed, account_support_access_generation(id) AS support_access_generation, account_support_access_deadline(id) AS support_access_deadline";
function effectiveMfaRequired(user: MfaAccount) {
  return user.mfa_required || user.mfa_group_required || user.mfa_person_required;
}
export async function readMfaStatus(db: Db, userId: string): Promise<MfaStatus | null> {
  if (!uuidPattern.test(userId)) return null;
  const { rows: [user] } = await db.query<MfaAccount>("SELECT " + accountColumns + "," + derivedPolicyColumns + " FROM app_users WHERE id=$1",[userId]);
  return user ? { required: effectiveMfaRequired(user), directRequired: user.mfa_required, groupRequired: user.mfa_group_required, personRequired: user.mfa_person_required, enabled: user.mfa_secret !== null, revision: user.mfa_revision,
    recoveryCodesRemaining: validMfaRecoveryHashes(user.mfa_recovery_hashes) ? user.mfa_recovery_hashes.length : 0,
    available: mfaKeyAvailable() && !user.is_demo_account && !user.is_service_user } : null;
}
async function lockedAccount(client: PoolClient,userId: string) {
  const { rows: [user] } = await client.query<MfaAccount>("SELECT " + accountColumns + " FROM app_users WHERE id=$1 FOR UPDATE",[userId]);
  if (!user) return undefined;
  const { rows: [policy] } = await client.query<Pick<MfaAccount, "mfa_group_required" | "mfa_person_required" | "support_access_allowed" | "support_access_generation" | "support_access_deadline">>(
    "SELECT " + derivedPolicyColumns + " FROM app_users WHERE id=$1", [userId],
  );
  return { ...user, ...policy };
}
async function currentMfaSession(client: PoolClient, user: MfaAccount, sessionHash?: string) {
  if (sessionHash === undefined) return true;
  const { rows: [session] } = await client.query<{mfa_verified:boolean}>(
    "SELECT mfa_verified FROM auth_sessions WHERE user_id=$1 AND token_hash=$2 AND mfa_revision=$3 AND expires_at>clock_timestamp() AND account_support_access_allowed(user_id) AND account_support_access_generation(user_id) IS NOT DISTINCT FROM $4::text FOR UPDATE",
    [user.id,sessionHash,user.mfa_revision,user.support_access_generation],
  );
  return Boolean(session && ((session.mfa_verified && user.mfa_secret !== null) || (!user.mfa_secret && !effectiveMfaRequired(user))));
}

function interactiveAccount(user: MfaAccount | undefined): user is MfaAccount & { password_hash: string } {
  return Boolean(user && user.is_enabled && user.support_access_allowed && !user.is_service_user && typeof user.password_hash === "string" && user.password_hash);
}
async function transaction<T>(pool: Pool,run: (client: PoolClient) => Promise<T>): Promise<T | MfaFailure> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    // Rejected authenticator attempts deliberately commit their account throttle.
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    // MFA replay state must be written on the active account primary. A fenced
    // account cannot safely authenticate with MFA, and the trigger remains authoritative.
    const databaseError = error as {code?: string;message?: string};
    if (databaseError?.code==="55000" && databaseError.message?.includes("read-only")) return {status:"unavailable"};
    throw error;
  } finally { client.release(); }
}
function lockFailure(user: MfaAccount,now: number): MfaFailure | null {
  const remaining = user.mfa_locked_until ? Math.ceil((user.mfa_locked_until.getTime()-now)/1000) : 0;
  return remaining > 0 ? { status: "locked", retryAfterSeconds: remaining } : null;
}
async function failedFactor(client: PoolClient,user: MfaAccount,now: number,pending?: Pending): Promise<MfaFailure> {
  const failures = Math.min(maxAccountFailures,user.mfa_failed_attempts+1);
  const retryAfterSeconds = failures < 3 ? 0 : Math.min(300,15*2**(failures-3));
  const until = retryAfterSeconds ? new Date(now+retryAfterSeconds*1000) : null;
  await client.query("UPDATE app_users SET mfa_failed_attempts=$2,mfa_locked_until=$3 WHERE id=$1",[user.id,failures,until]);
  if (pending) {
    if (pending.attempts+1 >= maxChallengeAttempts) {
      await client.query("DELETE FROM auth_mfa_pending WHERE user_id=$1 AND token_hash=$2",[user.id,pending.token_hash]);
    } else {
      await client.query("UPDATE auth_mfa_pending SET attempts=attempts+1 WHERE user_id=$1 AND token_hash=$2",[user.id,pending.token_hash]);
    }
  }
  return retryAfterSeconds ? { status: "locked",retryAfterSeconds } : { status: "invalid" };
}
async function audit(client: PoolClient,actorId: string,userId: string,action: "enrolled" | "disabled" | "recovery-rotated" | "required-enabled" | "required-disabled" | "reset") {
  await client.query("INSERT INTO auth_mfa_audit(actor_user_id,target_user_id,action) VALUES($1,$2,$3)",[actorId,userId,action]);
}
async function revokeSessionsAndPending(client: PoolClient,userId: string) {
  await client.query("DELETE FROM auth_sessions WHERE user_id=$1",[userId]);
  await client.query("DELETE FROM auth_mfa_pending WHERE user_id=$1",[userId]);
}
type FactorSuccess = { step: string | null; hashes: string[] };
type FactorResult = FactorSuccess | MfaFailure;
function checkFactor(user: MfaAccount,code: unknown,now: number): FactorResult {
  if (!user.mfa_secret) return { status: "not_enabled" };
  if (!mfaKeyAvailable() || !validMfaSecretCiphertext(user.mfa_secret) || !validMfaRecoveryHashes(user.mfa_recovery_hashes)) return { status: "unavailable" };
  if (typeof code === "string" && /^\d{6}$/.test(code)) {
    let seed: string;
    try { seed = decryptMfaSecret(user.id,user.mfa_secret); } catch { return { status: "unavailable" }; }
    const step = matchingTotpStep(seed,code,user.mfa_last_used_step === null ? null : BigInt(user.mfa_last_used_step),now);
    return step === null ? { status: "invalid" } : { step: step.toString(),hashes:user.mfa_recovery_hashes };
  }
  const recovery = normalizeRecoveryCode(code);
  if (!recovery) return { status: "invalid" };
  const hash = recoveryHash(recovery);
  let match = -1;
  user.mfa_recovery_hashes.forEach((entry,index) => { if (sameString(entry,hash)) match = index; });
  return match < 0 ? { status: "invalid" }
    : { step: user.mfa_last_used_step,hashes:user.mfa_recovery_hashes.filter((_entry,index) => index !== match) };
}
function verifiedResult(user: MfaAccount & {password_hash: string},revision: number,recoveryCodes?: string[]): MfaVerified {
  return { status: "verified",userId:user.id,passwordHash:user.password_hash,mfaRevision:revision,supportGeneration:user.support_access_generation,...(recoveryCodes && { recoveryCodes }) };
}
function provisioningUri(username: string,secret: string) {
  const query = new URLSearchParams({ secret,issuer,algorithm:"SHA1",digits:"6",period:"30" });
  return "otpauth://totp/" + encodeURIComponent(issuer + ":" + username) + "?" + query;
}

/** The caller has already verified this password; verify it again against the locked row. */
export async function beginMfaChallenge(pool: Pool,userId: string,passwordHash: string,purpose: "login" | "settings",expectedRevision?: number,sessionHash?:string): Promise<MfaChallengeResult> {
  if (!uuidPattern.test(userId) || (purpose !== "login" && purpose !== "settings")) return { status: "invalid" };
  return transaction(pool,async client => {
    const user = await lockedAccount(client,userId);
    if (!interactiveAccount(user)) return { status: "invalid" };
    if (!sameString(user.password_hash,passwordHash) || (expectedRevision !== undefined && user.mfa_revision !== expectedRevision)
      || (purpose === "settings" && expectedRevision === undefined)) return { status: "stale" };
    if (user.is_demo_account && (purpose === "settings" || effectiveMfaRequired(user) || user.mfa_secret)) return { status: "invalid" };
    if (purpose === "settings" && !await currentMfaSession(client,user,sessionHash)) return { status: "stale" };
    if (purpose === "settings" && user.mfa_secret) return { status: "already_enabled" };
    if (purpose === "login" && !effectiveMfaRequired(user) && !user.mfa_secret) return { status: "not_required",passwordHash:user.password_hash,mfaRevision:user.mfa_revision,supportGeneration:user.support_access_generation };
    if (!mfaKeyAvailable()) return { status: "unavailable" };
    const now = Date.now(), locked = lockFailure(user,now);
    if (locked) return locked;
    const mode: MfaChallengeMode = purpose === "settings" ? "settings_enrollment"
      : user.mfa_secret ? "login" : "required_enrollment";
    if (mode !== "login" && (user.mfa_revision >= maxRevision || user.mfa_recovery_generation >= maxRevision)) return { status: "stale" };
    const secret = mode === "login" ? undefined : encodeBase32(randomBytes(20));
    const seedCipher = secret ? encryptMfaSecret(user.id,secret) : null;
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Math.min(now+(mode === "login" ? loginTtlMs : enrollmentTtlMs),user.support_access_deadline?.getTime() ?? Infinity));
    if (expiresAt.getTime()<=now) return {status:"expired"};
    await client.query(`
      INSERT INTO auth_mfa_pending(user_id,token_hash,kind,seed_cipher,expected_revision,password_fingerprint,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT(user_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,kind=EXCLUDED.kind,seed_cipher=EXCLUDED.seed_cipher,
        expected_revision=EXCLUDED.expected_revision,password_fingerprint=EXCLUDED.password_fingerprint,
        created_at=now(),expires_at=EXCLUDED.expires_at,attempts=0`,
      [user.id,tokenHash(token),mode,seedCipher,user.mfa_revision,passwordFingerprint(user.password_hash),expiresAt]);
    return { status:"challenge",mode,token,expiresAt:expiresAt.toISOString(),revision:user.mfa_revision,
      ...(secret && {secret,otpauthUri:provisioningUri(user.username,secret)}) };
  });
}

/** Complete only a challenge of the caller's expected mode. Settings challenges require the authenticated user. */
export async function completeMfaChallenge(pool: Pool,token: string,code: unknown,mode: MfaChallengeMode,authenticatedUserId?: string,sessionHash?:string): Promise<MfaVerified | MfaFailure> {
  if (typeof token !== "string" || !tokenPattern.test(token) || !canonicalBase64Url(token,32)
    || (mode === "settings_enrollment" && (!authenticatedUserId || !uuidPattern.test(authenticatedUserId)))
    || (mode !== "settings_enrollment" && authenticatedUserId !== undefined)) return {status:"invalid"};
  return transaction(pool,async client => {
    const hash = tokenHash(token);
    // Acquire the account first; all challenge and factor mutations use this lock order.
    const {rows:[lookup]}=await client.query<{user_id:string}>("SELECT user_id FROM auth_mfa_pending WHERE token_hash=$1 AND kind=$2",[hash,mode]);
    if (!lookup || (authenticatedUserId && lookup.user_id!==authenticatedUserId.toLowerCase())) return {status:"invalid"};
    const user = await lockedAccount(client,lookup.user_id);
    if (!interactiveAccount(user) || user.is_demo_account) return {status:"invalid"};
    if (mode === "settings_enrollment" && !await currentMfaSession(client,user,sessionHash)) return {status:"stale"};
    const {rows:[pending]}=await client.query<Pending>(`
      SELECT user_id,token_hash,kind,seed_cipher,expected_revision,password_fingerprint,expires_at,attempts
      FROM auth_mfa_pending WHERE user_id=$1 AND token_hash=$2 AND kind=$3 FOR UPDATE`,[user.id,hash,mode]);
    if (!pending) return {status:"invalid"};
    const now=Date.now();
    if (pending.expires_at.getTime()<=now || pending.attempts>=maxChallengeAttempts) {
      await client.query("DELETE FROM auth_mfa_pending WHERE user_id=$1 AND token_hash=$2",[user.id,hash]);
      return {status:"expired"};
    }
    const validState = mode === "login" ? user.mfa_secret !== null
      : !user.mfa_secret && (mode === "settings_enrollment" || effectiveMfaRequired(user));
    if (!validState || pending.expected_revision!==user.mfa_revision || !sameString(pending.password_fingerprint,passwordFingerprint(user.password_hash))) {
      await client.query("DELETE FROM auth_mfa_pending WHERE user_id=$1 AND token_hash=$2",[user.id,hash]);
      return {status:"stale"};
    }
    if (!mfaKeyAvailable()) return {status:"unavailable"};
    const locked=lockFailure(user,now);
    if (locked) return locked;
    if (mode==="login") {
      const factor=checkFactor(user,code,now);
      if ("status" in factor) return factor.status==="invalid" ? failedFactor(client,user,now,pending) : factor;
      await client.query("UPDATE app_users SET mfa_last_used_step=$2,mfa_recovery_hashes=$3::jsonb,mfa_failed_attempts=0,mfa_locked_until=NULL WHERE id=$1",
        [user.id,factor.step,JSON.stringify(factor.hashes)]);
      await client.query("DELETE FROM auth_mfa_pending WHERE user_id=$1 AND token_hash=$2",[user.id,hash]);
      return verifiedResult(user,user.mfa_revision);
    }
    if (!pending.seed_cipher || user.mfa_revision>=maxRevision || user.mfa_recovery_generation>=maxRevision) return {status:"stale"};
    let seed:string;
    try { seed=decryptMfaSecret(user.id,pending.seed_cipher); } catch { return {status:"unavailable"}; }
    const step=matchingTotpStep(seed,code,null,now);
    if (step===null) return failedFactor(client,user,now,pending);
    const recovery=newRecoveryCodes(),revision=user.mfa_revision+1;
    await client.query(`
      UPDATE app_users SET mfa_secret=$2,mfa_last_used_step=$3,mfa_recovery_hashes=$4::jsonb,mfa_revision=$5,mfa_recovery_generation=mfa_recovery_generation+1,
        mfa_failed_attempts=0,mfa_locked_until=NULL,api_key_hash=NULL WHERE id=$1`,[user.id,pending.seed_cipher,step.toString(),JSON.stringify(recovery.hashes),revision]);
    await revokeSessionsAndPending(client,user.id);
    await audit(client,user.id,user.id,"enrolled");
    return verifiedResult(user,revision,recovery.codes);
  });
}

async function changeSelfMfa(pool: Pool,userId:string,passwordHash:string,expectedRevision:number,code:unknown,action:"disable"|"rotate",sessionHash?:string):Promise<MfaVerified | MfaFailure> {
  if (!uuidPattern.test(userId)) return {status:"invalid"};
  return transaction(pool,async client=>{
    const user=await lockedAccount(client,userId);
    if (!interactiveAccount(user) || user.is_demo_account) return {status:"invalid"};
    if (user.mfa_revision!==expectedRevision || !sameString(user.password_hash,passwordHash) || user.mfa_revision>=maxRevision || user.mfa_recovery_generation>=maxRevision) return {status:"stale"};
    if (!await currentMfaSession(client,user,sessionHash)) return {status:"stale"};
    if (!user.mfa_secret) return {status:"not_enabled"};
    if (action==="disable" && effectiveMfaRequired(user)) return {status:"required"};
    const now=Date.now(),locked=lockFailure(user,now);
    if (locked) return locked;
    const factor=checkFactor(user,code,now);
    if ("status" in factor) return factor.status==="invalid" ? failedFactor(client,user,now) : factor;
    const revision=user.mfa_revision+1;
    if (action==="disable") {
      await client.query(`UPDATE app_users SET mfa_secret=NULL,mfa_last_used_step=NULL,mfa_recovery_hashes='[]'::jsonb,
        mfa_revision=$2,mfa_recovery_generation=mfa_recovery_generation+1,mfa_failed_attempts=0,mfa_locked_until=NULL WHERE id=$1`,[user.id,revision]);
      await revokeSessionsAndPending(client,user.id);
      await audit(client,user.id,user.id,"disabled");
      return verifiedResult(user,revision);
    }
    const recovery=newRecoveryCodes();
    await client.query(`UPDATE app_users SET mfa_last_used_step=$2,mfa_recovery_hashes=$3::jsonb,
      mfa_revision=$4,mfa_recovery_generation=mfa_recovery_generation+1,mfa_failed_attempts=0,mfa_locked_until=NULL WHERE id=$1`,[user.id,factor.step,JSON.stringify(recovery.hashes),revision]);
    await revokeSessionsAndPending(client,user.id);
    await audit(client,user.id,user.id,"recovery-rotated");
    return verifiedResult(user,revision,recovery.codes);
  });
}
export function disableMfa(pool:Pool,userId:string,passwordHash:string,expectedRevision:number,code:unknown,sessionHash?:string) {
  return changeSelfMfa(pool,userId,passwordHash,expectedRevision,code,"disable",sessionHash);
}
export function rotateMfaRecoveryCodes(pool:Pool,userId:string,passwordHash:string,expectedRevision:number,code:unknown,sessionHash?:string) {
  return changeSelfMfa(pool,userId,passwordHash,expectedRevision,code,"rotate",sessionHash);
}

/** Lock actor and target in a stable order before rechecking current administrative authority. */
async function lockedMfaAdminAccounts(client: PoolClient,userId: string,actorId: string) {
  const {rows}=await client.query<MfaAccount>("SELECT "+accountColumns+" FROM app_users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",[[userId,actorId]]);
  const {rows: policies} = await client.query<Pick<MfaAccount, "id"|"mfa_group_required"|"mfa_person_required"|"support_access_allowed"|"support_access_generation"|"support_access_deadline">>(
    "SELECT id,"+derivedPolicyColumns+" FROM app_users WHERE id=ANY($1::uuid[])", [[userId,actorId]],
  );
  const accounts = rows.map(row => ({...row,...policies.find(policy => policy.id===row.id)}));
  const target=accounts.find(row=>row.id===userId.toLowerCase()), actor=accounts.find(row=>row.id===actorId.toLowerCase());
  return {target,actor};
}
function mfaAdminAllowed(actor: MfaAccount | undefined,reset: boolean) {
  return interactiveAccount(actor) && !actor.is_demo_account && !(actor.must_change_password && actor.can_change_password)
    && (actor.role==="server_admin" || (!reset && actor.server_permissions.includes("server_manage")));
}

/** The route authenticates the actor; authority and revisions are rechecked under lock. */
export async function setMfaRequired(pool:Pool,userId:string,required:boolean,expectedRevision:number,actorId:string,actorExpectedRevision?:number,sessionHash?:string):Promise<MfaPolicyResult> {
  if (!uuidPattern.test(userId) || !uuidPattern.test(actorId) || typeof required!=="boolean") return {status:"invalid"};
  return transaction(pool,async client=>{
    const {target:user,actor}=await lockedMfaAdminAccounts(client,userId,actorId);
    if (!mfaAdminAllowed(actor,false) || !actor || !user || user.is_service_user || user.is_demo_account
      || (user.role==="server_admin" && actor.role!=="server_admin")) return {status:"invalid"};
    if (user.mfa_revision!==expectedRevision || (actorExpectedRevision!==undefined && actor.mfa_revision!==actorExpectedRevision)) return {status:"stale"};
    if (!await currentMfaSession(client,actor,sessionHash)) return {status:"stale"};
    if (user.mfa_required===required) return {status:"updated",mfaRevision:user.mfa_revision};
    if (user.mfa_revision>=maxRevision) return {status:"stale"};
    if (required && !mfaKeyAvailable()) return {status:"unavailable"};
    const revision=user.mfa_revision+1;
    await client.query("UPDATE app_users SET mfa_required=$2,mfa_revision=$3,api_key_hash=CASE WHEN $2 THEN NULL ELSE api_key_hash END WHERE id=$1",[user.id,required,revision]);
    await revokeSessionsAndPending(client,user.id);
    await audit(client,actorId,user.id,required?"required-enabled":"required-disabled");
    return {status:"updated",mfaRevision:revision};
  });
}
export async function resetMfa(pool:Pool,userId:string,expectedRevision:number,actorId:string,actorExpectedRevision?:number,actorExpectedPasswordHash?:string,sessionHash?:string):Promise<MfaPolicyResult> {
  if (!uuidPattern.test(userId) || !uuidPattern.test(actorId) || userId.toLowerCase()===actorId.toLowerCase()) return {status:"invalid"};
  return transaction(pool,async client=>{
    const {target:user,actor}=await lockedMfaAdminAccounts(client,userId,actorId);
    if (!mfaAdminAllowed(actor,true) || !actor || !user || user.is_service_user || user.is_demo_account) return {status:"invalid"};
    if (user.mfa_revision!==expectedRevision || (actorExpectedRevision!==undefined && actor.mfa_revision!==actorExpectedRevision)
      || (actorExpectedPasswordHash!==undefined && (!actor.password_hash || !sameString(actor.password_hash,actorExpectedPasswordHash)))
      || user.mfa_revision>=maxRevision || user.mfa_recovery_generation>=maxRevision) return {status:"stale"};
    const revision=user.mfa_revision+1;
    if (!await currentMfaSession(client,actor,sessionHash)) return {status:"stale"};
    // Reset the factor but preserve a mandatory-enrollment policy.
    await client.query(`UPDATE app_users SET mfa_secret=NULL,mfa_last_used_step=NULL,mfa_recovery_hashes='[]'::jsonb,
      mfa_revision=$2,mfa_recovery_generation=mfa_recovery_generation+1,mfa_failed_attempts=0,mfa_locked_until=NULL,api_key_hash=NULL WHERE id=$1`,[user.id,revision]);
    await revokeSessionsAndPending(client,user.id);
    await audit(client,actorId,user.id,"reset");
    return {status:"updated",mfaRevision:revision};
  });
}

export async function purgeExpiredMfaChallenges(db: Db) {
  await db.query("DELETE FROM auth_mfa_pending WHERE expires_at<=now()");
}

/** Password-verified sensitive account operation, with a fresh factor if enrolled. */
export async function verifyMfaForSensitiveAction(pool:Pool,userId:string,passwordHash:string,expectedRevision:number,code:unknown,sessionHash?:string):Promise<MfaVerified | MfaFailure> {
  if (!uuidPattern.test(userId)) return {status:"invalid"};
  return transaction(pool,async client=>{
    const user=await lockedAccount(client,userId);
    if (!interactiveAccount(user) || user.is_demo_account) return {status:"invalid"};
    if (user.mfa_revision!==expectedRevision || !sameString(user.password_hash,passwordHash)) return {status:"stale"};
    if (!await currentMfaSession(client,user,sessionHash)) return {status:"stale"};
    if (!user.mfa_secret) return effectiveMfaRequired(user) ? {status:"required"} : verifiedResult(user,user.mfa_revision);
    const now=Date.now(),locked=lockFailure(user,now);
    if (locked) return locked;
    const factor=checkFactor(user,code,now);
    if ("status" in factor) return factor.status==="invalid" ? failedFactor(client,user,now) : factor;
    await client.query("UPDATE app_users SET mfa_last_used_step=$2,mfa_recovery_hashes=$3::jsonb,mfa_failed_attempts=0,mfa_locked_until=NULL WHERE id=$1",
      [user.id,factor.step,JSON.stringify(factor.hashes)]);
    return verifiedResult(user,user.mfa_revision);
  });
}

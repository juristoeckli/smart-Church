import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;
type PasswordState = { draftHash: string | null; publishedHash: string | null };
const format = /^scrypt\$32768\$8\$3\$([0-9a-f]{64})\$([0-9a-f]{64})$/;
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export function isValidWebsitePagePassword(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && Array.from(value).length <= 128
    && Buffer.byteLength(value, "utf8") <= 512 && !/[\p{Cc}\p{Cs}]/u.test(value);
}

export function isWebsitePagePasswordHash(value: unknown): value is string {
  return typeof value === "string" && value.length === 146 && format.test(value);
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, options, (error, result) => error ? reject(error) : resolve(result));
  });
}

export async function hashWebsitePagePassword(password: string) {
  if (!isValidWebsitePagePassword(password)) throw new Error("Invalid website page password.");
  const salt = randomBytes(32);
  const digest = await derive(password, salt);
  return "scrypt$32768$8$3$" + salt.toString("hex") + "$" + digest.toString("hex");
}

export async function verifyWebsitePagePassword(password: string, hash: string): Promise<boolean> {
  if (!isValidWebsitePagePassword(password) || !isWebsitePagePasswordHash(hash)) return false;
  const match = format.exec(hash)!;
  const salt = Buffer.from(match[1]!, "hex"), expected = Buffer.from(match[2]!, "hex");
  return timingSafeEqual(await derive(password, salt), expected);
}

export async function readWebsitePagePasswordState(db: Db, departmentId: string, pageId: string): Promise<PasswordState> {
  const { rows: [state] } = await db.query<PasswordState>(
    'SELECT draft_hash AS "draftHash",published_hash AS "publishedHash" FROM website_page_passwords WHERE department_id=$1 AND page_id=$2',
    [departmentId, pageId],
  );
  return state ?? { draftHash: null, publishedHash: null };
}

export async function readPublishedWebsitePagePassword(db: Db, departmentId: string, pageId: string) {
  const { publishedHash } = await readWebsitePagePasswordState(db, departmentId, pageId);
  return isWebsitePagePasswordHash(publishedHash) ? publishedHash : null;
}

export async function saveWebsitePagePasswordState(db: Db, departmentId: string, pageId: string, state: PasswordState) {
  if (!state.draftHash && !state.publishedHash) {
    await db.query("DELETE FROM website_page_passwords WHERE department_id=$1 AND page_id=$2", [departmentId, pageId]);
    return;
  }
  await db.query(`INSERT INTO website_page_passwords(department_id,page_id,draft_hash,published_hash)
    VALUES($1,$2,$3,$4) ON CONFLICT(department_id,page_id) DO UPDATE
    SET draft_hash=EXCLUDED.draft_hash,published_hash=EXCLUDED.published_hash`,
    [departmentId, pageId, state.draftHash, state.publishedHash]);
}

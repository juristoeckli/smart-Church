import type { PoolClient } from "pg";
import {
  decryptMfaSecret, encryptMfaSecret, mfaKeyAvailable, validMfaRecoveryHashes,
  validMfaSecretCiphertext, validMfaSeed,
} from "./auth-mfa.js";

export const coreMfaSnapshotVersion = 97;
export const coreMfaAdapterVersion = "88";
export const coreMfaColumns = ["mfa_required", "mfa_secret", "mfa_last_used_step", "mfa_recovery_hashes",
  "mfa_revision", "mfa_recovery_generation", "mfa_failed_attempts", "mfa_locked_until"] as const;
type Row = Record<string, unknown>;
type Db = Pick<PoolClient, "query">;
type MfaState = {
  mfa_required: boolean; mfa_secret: string | null; mfa_last_used_step: string | null;
  mfa_recovery_hashes: string[]; mfa_revision: number; mfa_recovery_generation: number;
  mfa_failed_attempts: number; mfa_locked_until: string | null;
};
type LocalMfaAccount = Row & { id: string; role: string; is_service_user: boolean };
const invalid = "The core site snapshot has invalid protected MFA state.";
const keyError = "The server MFA encryption key is unavailable or an enrolled factor cannot be decrypted.";
const legacyOmission = "The incoming standby snapshot omits existing account MFA security state.";
const conflict = "A replicated account conflicts with local MFA security state. Resolve the account before restoring this site.";
const maxBigint = 9223372036854775807n;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function integer(value: unknown, max = 2_147_483_647): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;
}

function counter(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= maxBigint);
}

function utcTimestamp(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value ? value : undefined;
}

function sealedValue(value: unknown, open: (envelope: string) => string) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 1
    || !Object.hasOwn(value, "sealed")) throw new Error(invalid);
  const { sealed } = value as { sealed: unknown };
  if (typeof sealed !== "string" || sealed.length > 65536 || sealed.length < 1) throw new Error(invalid);
  try { return open(sealed); } catch { throw new Error(invalid); }
}

export function withoutCoreMfa(row: Row) {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !(coreMfaColumns as readonly string[]).includes(key)));
}

export function hasCoreMfaFields(row: Row) {
  return coreMfaColumns.some(column => Object.hasOwn(row, column));
}

function stateConfigured(state: MfaState) {
  return state.mfa_required || state.mfa_secret !== null || state.mfa_revision > 0 || state.mfa_recovery_generation > 0
    || state.mfa_failed_attempts > 0 || state.mfa_locked_until !== null;
}

function mfaSeed(accountId: string, secret: string | null): string | null {
  if (secret === null) return null;
  try {
    const seed = decryptMfaSecret(accountId, secret);
    if (!validMfaSeed(seed)) throw new Error(keyError);
    return seed;
  } catch { throw new Error(keyError); }
}

function cipherForUser(accountId: string, seed: string | null): string | null {
  if (seed === null) return null;
  try { return encryptMfaSecret(accountId, seed); } catch { throw new Error(keyError); }
}

function localMfaState(row: Row): MfaState {
  const { mfa_required, mfa_secret, mfa_last_used_step, mfa_recovery_hashes, mfa_revision,
    mfa_recovery_generation, mfa_failed_attempts } = row;
  const mfa_locked_until = utcTimestamp(row.mfa_locked_until);
  if (typeof row.id !== "string" || !uuid.test(row.id) || typeof row.is_service_user !== "boolean"
    || typeof mfa_required !== "boolean" || (mfa_secret !== null && (typeof mfa_secret !== "string" || !validMfaSecretCiphertext(mfa_secret)))
    || !counter(mfa_last_used_step) || !validMfaRecoveryHashes(mfa_recovery_hashes)
    || !integer(mfa_revision) || !integer(mfa_recovery_generation) || mfa_recovery_generation > mfa_revision
    || (mfa_secret !== null && (mfa_revision === 0 || mfa_recovery_generation === 0)) || (mfa_required && mfa_revision === 0)
    || !integer(mfa_failed_attempts, 20) || mfa_locked_until === undefined
    || (mfa_secret === null && (mfa_last_used_step !== null || mfa_recovery_hashes.length))) throw new Error(invalid);
  const state = { mfa_required, mfa_secret, mfa_last_used_step, mfa_recovery_hashes, mfa_revision,
    mfa_recovery_generation, mfa_failed_attempts, mfa_locked_until };
  if (row.is_service_user && (state.mfa_required || state.mfa_secret !== null || state.mfa_last_used_step !== null
    || state.mfa_recovery_hashes.length || state.mfa_failed_attempts > 0 || state.mfa_locked_until !== null)) throw new Error(invalid);
  return state;
}

/** Validate local ciphertext or open the peer-protected factors, never keeping a raw seed in a snapshot. */
export function normalizeCoreMfaAccount(row: Row, open?: (envelope: string) => string) {
  if (!open) return { ...row, ...localMfaState(row) };
  if (typeof row.id !== "string" || !uuid.test(row.id) || !Array.isArray(row.mfa_recovery_hashes)
    || row.mfa_recovery_hashes.length > 10) throw new Error(invalid);
  const seed = row.mfa_secret === null ? null : sealedValue(row.mfa_secret, open);
  if (seed !== null && !validMfaSeed(seed)) throw new Error(invalid);
  const hashes = row.mfa_recovery_hashes.map(value => sealedValue(value, open));
  return normalizeCoreMfaAccount({ ...row, mfa_secret: cipherForUser(row.id, seed), mfa_recovery_hashes: hashes });
}

export function protectCoreMfaAccount(row: Row, seal: (value: string) => string) {
  const state = localMfaState(row);
  const seed = mfaSeed(String(row.id), state.mfa_secret);
  try {
    return { ...row, ...state, mfa_secret: seed === null ? null : { sealed: seal(seed) },
      mfa_recovery_hashes: state.mfa_recovery_hashes.map(hash => ({ sealed: seal(hash) })) };
  } catch { throw new Error(invalid); }
}

export function assertCoreMfaExportAvailable(rows: readonly Row[]) {
  for (const row of rows) {
    const state = localMfaState(row);
    if ((state.mfa_required || state.mfa_secret !== null) && !mfaKeyAvailable()) throw new Error(keyError);
    mfaSeed(String(row.id), state.mfa_secret);
  }
}

/** Older signed snapshots cannot describe a configured target account's MFA state. */
export async function protectExistingCoreMfa(client: Db, departmentId: string, version: number, incoming: readonly Row[]) {
  if (version >= coreMfaSnapshotVersion) return;
  const ids = incoming.flatMap(row => typeof row.id === "string" && uuid.test(row.id) ? [row.id] : []);
  const emails = incoming.flatMap(row => typeof row.email === "string" ? [row.email.toLowerCase()] : []);
  const { rowCount } = await client.query(`
    SELECT 1 FROM app_users account WHERE
      (account.id=ANY($2::uuid[]) OR lower(account.email)=ANY($3::text[])
        OR (account.role<>'server_admin' AND EXISTS(SELECT 1 FROM department_memberships member WHERE member.department_id=$1 AND member.user_id=account.id)))
      AND (account.mfa_required OR account.mfa_secret IS NOT NULL OR account.mfa_revision>0 OR account.mfa_recovery_generation>0
        OR account.mfa_failed_attempts>0 OR account.mfa_locked_until IS NOT NULL) LIMIT 1`, [departmentId, ids, emails]);
  if (rowCount) throw new Error(legacyOmission);
}

function latestCounter(left: string | null, right: string | null) {
  if (left === null) return right;
  if (right === null) return left;
  return BigInt(left) > BigInt(right) ? left : right;
}

function latestLock(left: string | null, right: string | null) {
  if (left === null) return right;
  if (right === null) return left;
  return left > right ? left : right;
}

/**
 * Consume-once state is monotonic within the same factor/recovery generation.
 * Conflicting credential changes need a newer authoritative site replica.
 */
export async function restoreExistingCoreMfa(client: Db, departmentId: string, source: Row, existing: LocalMfaAccount,
  replicaOwned: boolean, version: number) {
  if (version < coreMfaSnapshotVersion) return;
  const incoming = localMfaState(source), current = localMfaState(existing);
  const sourceSeed = mfaSeed(String(source.id), incoming.mfa_secret);
  const currentSeed = mfaSeed(existing.id, current.mfa_secret);
  const sameSeed = sourceSeed === currentSeed;
  const sameRecovery = incoming.mfa_recovery_generation === current.mfa_recovery_generation;
  const samePolicy = incoming.mfa_required === current.mfa_required;
  const configured = stateConfigured(current);
  if (configured && (incoming.mfa_revision < current.mfa_revision || incoming.mfa_recovery_generation < current.mfa_recovery_generation)) throw new Error(conflict);
  const configurationChanged = !sameSeed || !sameRecovery || !samePolicy;
  if (configured && configurationChanged) {
    const { rowCount } = await client.query("SELECT 1 FROM department_memberships WHERE user_id=$1 AND department_id<>$2 LIMIT 1",
      [existing.id, departmentId]);
    if (!replicaOwned || existing.role === "server_admin" || rowCount || incoming.mfa_revision <= current.mfa_revision
      || (!sameSeed && sameRecovery)) throw new Error(conflict);
  }
  const effective: MfaState = {
    ...incoming,
    mfa_secret: sameSeed ? current.mfa_secret : cipherForUser(existing.id, sourceSeed),
    mfa_last_used_step: sameSeed ? latestCounter(current.mfa_last_used_step, incoming.mfa_last_used_step) : incoming.mfa_last_used_step,
    mfa_recovery_hashes: sameSeed && sameRecovery ? incoming.mfa_recovery_hashes.filter(hash => current.mfa_recovery_hashes.includes(hash))
      : incoming.mfa_recovery_hashes,
    mfa_failed_attempts: sameSeed ? Math.max(current.mfa_failed_attempts, incoming.mfa_failed_attempts) : incoming.mfa_failed_attempts,
    mfa_locked_until: sameSeed ? latestLock(current.mfa_locked_until, incoming.mfa_locked_until) : incoming.mfa_locked_until,
  };
  if (effective.mfa_required && !mfaKeyAvailable()) throw new Error(keyError);
  await client.query(`UPDATE app_users SET mfa_required=$2,mfa_secret=$3,mfa_last_used_step=$4,mfa_recovery_hashes=$5::jsonb,
    mfa_revision=$6,mfa_recovery_generation=$7,mfa_failed_attempts=$8,mfa_locked_until=$9 WHERE id=$1`,
    [existing.id, effective.mfa_required, effective.mfa_secret, effective.mfa_last_used_step, JSON.stringify(effective.mfa_recovery_hashes),
      effective.mfa_revision, effective.mfa_recovery_generation, effective.mfa_failed_attempts, effective.mfa_locked_until]);
  if (configurationChanged || current.mfa_revision !== effective.mfa_revision) {
    if (!existing.is_service_user) await client.query("UPDATE app_users SET api_key_hash=NULL WHERE id=$1", [existing.id]);
    await client.query("DELETE FROM auth_sessions WHERE user_id=$1", [existing.id]);
    await client.query("DELETE FROM auth_mfa_pending WHERE user_id=$1", [existing.id]);
  }
}

/** Exact configuration verification with acceptance only for monotonic local factor consumption. */
export function verifyCoreMfaAccount(source: Row, actual: Row) {
  const incoming = localMfaState(source), current = localMfaState(actual);
  if (mfaSeed(String(source.id), incoming.mfa_secret) !== mfaSeed(String(actual.id), current.mfa_secret)
    || incoming.mfa_required !== current.mfa_required || incoming.mfa_revision !== current.mfa_revision
    || incoming.mfa_recovery_generation !== current.mfa_recovery_generation
    || !current.mfa_recovery_hashes.every(hash => incoming.mfa_recovery_hashes.includes(hash))
    || latestCounter(incoming.mfa_last_used_step, current.mfa_last_used_step) !== current.mfa_last_used_step
    || current.mfa_failed_attempts < incoming.mfa_failed_attempts
    || latestLock(incoming.mfa_locked_until, current.mfa_locked_until) !== current.mfa_locked_until) return false;
  return true;
}

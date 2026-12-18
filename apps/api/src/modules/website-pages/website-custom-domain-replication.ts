import type { PoolClient } from "pg";
import { websitePageRevision } from "./model.js";
import { normalizeWebsiteCustomHostname, websiteCustomHostnameIsReserved } from "./website-custom-domain-host.js";

type Db = Pick<PoolClient, "query">;
export type WebsiteCustomDomainSnapshot = {
  department_id: string;
  revision: number;
  hostname: string | null;
  challenge: string | null;
  verified_at: string | null;
};

const invalid = "The Website Pages custom domain snapshot is invalid.";
const conflict = "The Website Pages custom domain is reserved or belongs to another location.";

function canonicalTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) || value.startsWith("0000-")) return false;
  const milliseconds = value.slice(0, 23) + "Z";
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) && date.toISOString() === milliseconds;
}

export function normalizeWebsiteCustomDomainSnapshot(input: unknown, departmentId: string): WebsiteCustomDomainSnapshot | null {
  if (input === null) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error(invalid);
  const fields = ["department_id", "revision", "hostname", "challenge", "verified_at"] as const;
  if (Object.keys(input).length !== fields.length || !fields.every(field => Object.hasOwn(input, field))) throw new Error(invalid);
  const row = input as Record<typeof fields[number], unknown>;
  if (row.department_id !== departmentId || !websitePageRevision(row.revision)) throw new Error(invalid);
  if (row.hostname === null) {
    if (row.challenge !== null || row.verified_at !== null) throw new Error(invalid);
  } else if (typeof row.hostname !== "string" || normalizeWebsiteCustomHostname(row.hostname) !== row.hostname
    || typeof row.challenge !== "string" || !/^[0-9a-f]{64}$/.test(row.challenge)
    || (row.verified_at !== null && !canonicalTimestamp(row.verified_at))) throw new Error(invalid);
  return row as WebsiteCustomDomainSnapshot;
}

export async function loadWebsiteCustomDomainSnapshot(db: Db, departmentId: string) {
  const { rows: [row] } = await db.query<WebsiteCustomDomainSnapshot>(`
    SELECT department_id,revision,hostname,challenge,
      to_char(verified_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS verified_at
    FROM website_custom_domains WHERE department_id=$1`, [departmentId]);
  return row ?? null;
}

export async function hasWebsiteCustomDomainState(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM website_custom_domains WHERE department_id=$1", [departmentId]);
  return rowCount === 1;
}

export async function inspectWebsiteCustomDomainSnapshot(db: Db, departmentId: string) {
  const { rows: [summary] } = await db.query<{ recordCount: number; metadataBytes: number }>(`
    SELECT count(*)::int AS "recordCount",COALESCE(sum(octet_length(to_jsonb(domain)::text)+32),0)::int AS "metadataBytes"
    FROM website_custom_domains domain WHERE department_id=$1`, [departmentId]);
  return summary!;
}

/** A standby peer may retain verified ownership, but cannot claim a hostname reserved on its own deployment or by another location. */
export async function checkWebsiteCustomDomainSnapshotScope(db: Db, departmentId: string, domain: WebsiteCustomDomainSnapshot | null) {
  if (!domain?.hostname) return;
  if (websiteCustomHostnameIsReserved(domain.hostname)) throw new Error(conflict);
  const { rowCount } = await db.query("SELECT 1 FROM website_custom_domains WHERE department_id<>$1 AND hostname=$2", [departmentId, domain.hostname]);
  if (rowCount) throw new Error(conflict);
}

export async function restoreWebsiteCustomDomainSnapshot(db: Db, departmentId: string, domain: WebsiteCustomDomainSnapshot | null) {
  await db.query("DELETE FROM website_custom_domains WHERE department_id=$1", [departmentId]);
  if (!domain) return;
  await db.query(`
    INSERT INTO website_custom_domains(department_id,revision,hostname,challenge,verified_at)
    VALUES($1,$2,$3,$4,$5::timestamptz)`, [departmentId, domain.revision, domain.hostname, domain.challenge, domain.verified_at]);
}

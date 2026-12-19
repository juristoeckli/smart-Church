import { randomBytes } from "node:crypto";
import { Resolver } from "node:dns/promises";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { maxRevision, normalizeWebsitePageId, websitePageRevision } from "./model.js";
import {
  normalizeWebsiteCustomHostname, normalizeWebsiteDomainHost, websiteCustomDomainTargetInstructions,
  websiteCustomHostnameIsReserved, websiteDomainChallengePrefix,
} from "./website-custom-domain-host.js";

export { normalizeWebsiteCustomHostname, normalizeWebsiteDomainHost, websiteCustomHostnameIsReserved } from "./website-custom-domain-host.js";

type Db = Pick<PoolClient, "query">;
type DomainRow = { revision: number; hostname: string | null; challenge: string | null; verifiedAt: Date | null };
type Result = { status: number; body?: unknown };
type Operate = (request: FastifyRequest, reply: FastifyReply, write: boolean,
  run: (client: PoolClient, departmentId: string) => Promise<Result>) => Promise<FastifyReply>;
export type WebsiteDomainTxtResolver = (hostname: string) => Promise<string[][]>;

const base = "/api/modules/website-pages/custom-domain";
const columns = 'revision,hostname,challenge,verified_at AS "verifiedAt"';
const initial: DomainRow = { revision: 0, hostname: null, challenge: null, verifiedAt: null };
const invalid = { status: 400, body: { error: "Enter valid website domain settings." } };
const invalidDomain = { status: 400, body: { error: "Enter a valid public website domain." } };
const stale = { status: 409, body: { error: "Website domain settings changed. Reload before saving." } };
const reserved = { status: 409, body: { error: "This website domain is already reserved." } };
const missingDomain = { status: 400, body: { error: "Configure a website domain before verification." } };
const txtValuePrefix = "smart-church-domain=";
const dnsTimeoutMs = 2_500;

function exactFields(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === fields.length
    && fields.every(field => Object.hasOwn(value, field)));
}
function validRevision(value: unknown): value is number {
  return value === 0 || websitePageRevision(value);
}

async function readRow(db: Db, departmentId: string) {
  const { rows: [row] } = await db.query<DomainRow>(
    `SELECT ${columns} FROM website_custom_domains WHERE department_id=$1`, [departmentId]);
  return row ?? initial;
}

function domainSettings(row: DomainRow, verificationResult?: "verified" | "failed") {
  const { revision, hostname, challenge, verifiedAt } = row;
  const canonicalHostname = hostname ? "www." + hostname : null;
  const challengeRecords = hostname && canonicalHostname && challenge
    ? [hostname, canonicalHostname].map(name => ({ name: websiteDomainChallengePrefix + name, type: "TXT" as const, value: txtValuePrefix + challenge }))
    : [];
  return { revision, hostname, canonicalHostname, verifiedAt, challengeRecords, target: websiteCustomDomainTargetInstructions(),
    ...(verificationResult && { verificationResult }) };
}

export async function readWebsiteCustomDomainSettings(db: Db, departmentId: string) {
  return domainSettings(await readRow(db, departmentId));
}

async function writeClaim(db: Db, departmentId: string, current: DomainRow, hostname: string | null, challenge: string | null) {
  const { rows: [saved] } = current.revision
    ? await db.query<DomainRow>(`UPDATE website_custom_domains
        SET revision=revision+1,hostname=$3,challenge=$4,verified_at=NULL
        WHERE department_id=$1 AND revision=$2 RETURNING ${columns}`, [departmentId, current.revision, hostname, challenge])
    : await db.query<DomainRow>(`INSERT INTO website_custom_domains(department_id,revision,hostname,challenge)
        VALUES($1,1,$2,$3) ON CONFLICT(department_id) DO NOTHING RETURNING ${columns}`, [departmentId, hostname, challenge]);
  return saved ?? null;
}

export async function saveWebsiteCustomDomain(db: Db, departmentId: string, body: unknown): Promise<Result> {
  if (!exactFields(body, ["hostname","expectedRevision"]) || !validRevision(body.expectedRevision)) return invalid;
  const hostname = normalizeWebsiteCustomHostname(body.hostname);
  if (!hostname) return invalidDomain;
  if (websiteCustomHostnameIsReserved(hostname)) return reserved;
  const current = await readRow(db, departmentId);
  if (current.revision !== body.expectedRevision) return stale;
  if (current.hostname === hostname) return { status: 200, body: domainSettings(current) };
  if (current.revision >= maxRevision) return stale;
  try {
    const saved = await writeClaim(db, departmentId, current, hostname, randomBytes(32).toString("hex"));
    return saved ? { status: 200, body: domainSettings(saved) } : stale;
  } catch (error) {
    // The unique base-name reservation represents both hostnames and prevents races across locations.
    if ((error as { code?: string; constraint?: string })?.code === "23505"
      && (error as { constraint?: string }).constraint === "website_custom_domains_hostname_key") return reserved;
    throw error;
  }
}

export async function revokeWebsiteCustomDomain(db: Db, departmentId: string, body: unknown): Promise<Result> {
  if (!exactFields(body, ["expectedRevision"]) || !validRevision(body.expectedRevision)) return invalid;
  const current = await readRow(db, departmentId);
  if (current.revision !== body.expectedRevision) return stale;
  if (!current.hostname) return { status: 200, body: domainSettings(current) };
  if (current.revision >= maxRevision) return stale;
  const saved = await writeClaim(db, departmentId, current, null, null);
  return saved ? { status: 200, body: domainSettings(saved) } : stale;
}

const resolveTxt: WebsiteDomainTxtResolver = hostname => new Resolver({ timeout: 1_750, tries: 1 }).resolveTxt(hostname);

async function verifiesRecord(name: string, expected: string, resolver: WebsiteDomainTxtResolver): Promise<boolean> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      Promise.resolve().then(() => resolver(name)),
      new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), dnsTimeoutMs); }),
    ]);
    // DNS TXT records may be split into multiple strings by their provider.
    return Array.isArray(records) && records.some(parts => Array.isArray(parts) && parts.every(part => typeof part === "string") && parts.join("") === expected);
  } catch {
    return false;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export async function verifyWebsiteCustomDomain(db: Db, departmentId: string, body: unknown, resolver: WebsiteDomainTxtResolver = resolveTxt): Promise<Result> {
  if (!exactFields(body, ["expectedRevision"]) || !validRevision(body.expectedRevision)) return invalid;
  const current = await readRow(db, departmentId);
  if (current.revision !== body.expectedRevision) return stale;
  if (!current.hostname || !current.challenge) return missingDomain;
  if (websiteCustomHostnameIsReserved(current.hostname)) return reserved;
  if (current.revision >= maxRevision) return stale;
  const hostname = current.hostname;
  const proof = txtValuePrefix + current.challenge;
  const checks = await Promise.all([hostname, "www." + hostname].map(name =>
    verifiesRecord(websiteDomainChallengePrefix + name, proof, resolver)));
  const verified = checks.every(Boolean);
  if (!verified && !current.verifiedAt) return { status: 200, body: domainSettings(current,"failed") };
  // A failed explicit re-check revokes earlier verification. A successful check records when DNS ownership was last confirmed.
  const { rows: [saved] } = await db.query<DomainRow>(`
    UPDATE website_custom_domains SET revision=revision+1,verified_at=CASE WHEN $3 THEN statement_timestamp() ELSE NULL END
      WHERE department_id=$1 AND revision=$2 RETURNING ${columns}`, [departmentId, current.revision, verified]);
  return saved ? { status: 200, body: domainSettings(saved, verified ? "verified" : "failed") } : stale;
}

export type VerifiedWebsiteCustomDomain = { departmentId: string; siteId: string; hostname: string; canonicalHostname: string };
export type WebsiteDomainBinding = { hostname: string; departmentId: string; siteId: string; primaryHostname: string };

const verifiedDomain = `SELECT domain.department_id AS "departmentId",site.site_id AS "siteId",domain.hostname,
    'www.'||domain.hostname AS "canonicalHostname"
  FROM website_custom_domains domain JOIN website_page_settings site USING(department_id)
  JOIN departments department ON department.id=domain.department_id
  WHERE domain.verified_at IS NOT NULL AND domain.hostname IS NOT NULL AND site.enabled
    AND 'website-pages'=ANY(department.enabled_modules)`;

/** The Host value is a lookup key, never an authority by itself. */
export async function readVerifiedWebsiteCustomDomain(db: Db, requestedHostname: string): Promise<VerifiedWebsiteCustomDomain | null> {
  const host = normalizeWebsiteDomainHost(requestedHostname);
  const hostname = normalizeWebsiteCustomHostname(host);
  if (!hostname || (host !== hostname && host !== "www." + hostname) || websiteCustomHostnameIsReserved(hostname)) return null;
  const { rows: [row] } = await db.query<VerifiedWebsiteCustomDomain>(verifiedDomain + " AND domain.hostname=$1", [hostname]);
  return row ?? null;
}

export async function readWebsiteDomainBinding(db: Db, requestedHostname: string): Promise<WebsiteDomainBinding | null> {
  const match = await readVerifiedWebsiteCustomDomain(db, requestedHostname);
  const hostname = normalizeWebsiteDomainHost(requestedHostname);
  if (!match || !hostname) return null;
  return { hostname, departmentId: match.departmentId, siteId: match.siteId, primaryHostname: match.canonicalHostname };
}

/** Used by the website projection independently of visitor-supplied Host values. */
export async function readVerifiedWebsiteCustomDomainForSite(db: Db, requestedSiteId: string): Promise<VerifiedWebsiteCustomDomain | null> {
  const siteId = normalizeWebsitePageId(requestedSiteId);
  if (!siteId) return null;
  const { rows: [row] } = await db.query<VerifiedWebsiteCustomDomain>(verifiedDomain + " AND site.site_id=$1", [siteId]);
  return row && !websiteCustomHostnameIsReserved(row.hostname) ? row : null;
}

export function registerWebsiteCustomDomains(app: FastifyInstance, operate: Operate, resolver: WebsiteDomainTxtResolver = resolveTxt) {
  const config = { realtimeBroadcast: false } as const;
  app.get(base, (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    ({ status: 200, body: await readWebsiteCustomDomainSettings(client, departmentId) })));
  app.put(base, { config }, (request, reply) => operate(request, reply, true, (client, departmentId) =>
    saveWebsiteCustomDomain(client, departmentId, request.body)));
  app.delete(base, { config }, (request, reply) => operate(request, reply, true, (client, departmentId) =>
    revokeWebsiteCustomDomain(client, departmentId, request.body)));
  app.post(base + "/verify", { config }, (request, reply) => operate(request, reply, true, (client, departmentId) =>
    verifyWebsiteCustomDomain(client, departmentId, request.body, resolver)));
}

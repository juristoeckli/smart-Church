import type { PoolClient } from "pg";
import { publicHttpsUrl } from "../church-calendar/website-calendar-occurrences.js";
import { maxRevision, normalizeWebsitePageId, websitePageLine, websitePageRevision, websitePagesModuleId } from "./model.js";

type Address = { line1: string; line2: string; postalCode: string; city: string; region: string; country: string };
type SocialLink = { label: string; href: string };
type ServiceHours = { day: number; opens: string; closes: string };

export type WebsiteSiteIdentity = {
  organizationName: string;
  address: Address;
  email: string;
  phone: string;
  socialLinks: SocialLink[];
  serviceHours: ServiceHours[];
  googleVerification: string;
  bingVerification: string;
};
export type WebsiteSiteIdentitySettings = WebsiteSiteIdentity & { revision: number };
export type WebsiteSiteIdentitySnapshot = { department_id: string; revision: number; identity: WebsiteSiteIdentity };
type Queryable = Pick<PoolClient, "query">;
type SaveResult = { status: 200; body: WebsiteSiteIdentitySettings } | { status: 400 | 409; body: { error: string } };

const identityKeys = ["organizationName", "address", "email", "phone", "socialLinks", "serviceHours", "googleVerification", "bingVerification"];
const addressKeys = ["line1", "line2", "postalCode", "city", "region", "country"];
const verificationCode = /^[A-Za-z0-9._-]*$/;
const wallTime = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
const emailLocalPart = /^[A-Za-z0-9_+.!#$%&'*\/=?^{}|~`-]+$/;
const emailDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const emptyIdentity: WebsiteSiteIdentity = {
  organizationName: "", address: { line1: "", line2: "", postalCode: "", city: "", region: "", country: "" },
  email: "", phone: "", socialLinks: [], serviceHours: [], googleVerification: "", bingVerification: "",
};
const invalid = { error: "Enter valid public website identity details." };
const stale = { error: "Website identity changed. Reload before saving." };

function exactFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function normalizeAddress(value: unknown): Address | null {
  if (!exactFields(value, addressKeys)) return null;
  const line1 = websitePageLine(value.line1, 160), line2 = websitePageLine(value.line2, 160);
  const postalCode = websitePageLine(value.postalCode, 32), city = websitePageLine(value.city, 120);
  const region = websitePageLine(value.region, 120), country = websitePageLine(value.country, 80);
  return line1 === null || line2 === null || postalCode === null || city === null || region === null || country === null
    ? null : { line1, line2, postalCode, city, region, country };
}

function normalizeEmail(value: unknown) {
  const email = websitePageLine(value, 254);
  if (!email) return email;
  const [name, domain, extra] = email.split("@");
  if (!name || !domain || extra !== undefined || name.length > 64 || domain.length > 253 || name.startsWith(".")
      || name.endsWith(".") || name.includes("..") || !emailLocalPart.test(name) || !emailDomain.test(domain)) return null;
  return name + "@" + domain.toLowerCase();
}

function normalizePhone(value: unknown) {
  const phone = websitePageLine(value, 48);
  if (!phone) return phone;
  const digits = phone.replace(/[^0-9]/g, "");
  return /^\+?[0-9(). -]+$/.test(phone) && digits.length >= 3 && digits.length <= 20 ? phone : null;
}

function normalizeSocialLinks(value: unknown): SocialLink[] | null {
  if (!Array.isArray(value) || value.length > 12) return null;
  const links: SocialLink[] = [];
  const seen = new Set<string>();
  for (const candidate of value) {
    if (!exactFields(candidate, ["label", "href"])) return null;
    const label = websitePageLine(candidate.label, 80, true);
    const address = websitePageLine(candidate.href, 2000, true);
    const href = address ? publicHttpsUrl(address) : null;
    if (!label || !href || href.length > 2000 || seen.has(href)) return null;
    links.push({ label, href });
    seen.add(href);
  }
  return links;
}

function normalizeServiceHours(value: unknown): ServiceHours[] | null {
  if (!Array.isArray(value) || value.length > 28) return null;
  const hours: ServiceHours[] = [];
  for (const item of value) {
    if (!exactFields(item, ["day", "opens", "closes"])) return null;
    const { day, opens, closes } = item;
    if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 7 || typeof opens !== "string"
      || typeof closes !== "string" || !wallTime.test(opens) || !wallTime.test(closes) || opens >= closes) return null;
    hours.push({ day, opens, closes });
  }
  hours.sort((first, next) => first.day - next.day || first.opens.localeCompare(next.opens));
  const overlap = hours.some((range, index) => {
    const prior = hours[index - 1];
    return prior && prior.day === range.day && prior.closes > range.opens;
  });
  return overlap ? null : hours;
}

export function normalizeWebsiteSiteIdentity(value: unknown): WebsiteSiteIdentity | null {
  if (!exactFields(value, identityKeys)) return null;
  const organizationName = websitePageLine(value.organizationName, 160);
  const googleVerification = websitePageLine(value.googleVerification, 256);
  const bingVerification = websitePageLine(value.bingVerification, 256);
  const address = normalizeAddress(value.address);
  const email = normalizeEmail(value.email);
  const phone = normalizePhone(value.phone);
  const socialLinks = normalizeSocialLinks(value.socialLinks);
  const serviceHours = normalizeServiceHours(value.serviceHours);
  if (organizationName === null || googleVerification === null || bingVerification === null || email === null || phone === null
      || !address || !socialLinks || !serviceHours || !verificationCode.test(googleVerification) || !verificationCode.test(bingVerification)) return null;
  return { organizationName, address, email, phone, socialLinks, serviceHours, googleVerification, bingVerification };
}

export function normalizeWebsiteSiteIdentitySnapshot(value: unknown, sourceDepartmentId: string): WebsiteSiteIdentitySnapshot | null {
  if (!exactFields(value, ["department_id", "revision", "identity"]) || !websitePageRevision(value.revision)) return null;
  const department_id = normalizeWebsitePageId(value.department_id);
  const identity = normalizeWebsiteSiteIdentity(value.identity);
  return department_id && department_id === normalizeWebsitePageId(sourceDepartmentId) && identity
    ? { department_id, revision: value.revision, identity } : null;
}

export async function readWebsiteSiteIdentitySnapshot(client: Queryable, departmentId: string, lock = false) {
  const { rows: [row] } = await client.query<WebsiteSiteIdentitySnapshot>(
    "SELECT department_id,revision,identity FROM website_site_identity WHERE department_id=$1" + (lock ? " FOR UPDATE" : ""), [departmentId],
  );
  if (!row) return null;
  const snapshot = normalizeWebsiteSiteIdentitySnapshot(row, departmentId);
  if (!snapshot) throw new Error("Stored Website site identity is invalid.");
  return snapshot;
}

export async function readWebsiteSiteIdentity(client: Queryable, departmentId: string): Promise<WebsiteSiteIdentitySettings> {
  const row = await readWebsiteSiteIdentitySnapshot(client, departmentId);
  return { ...(row?.identity ?? emptyIdentity), revision: row?.revision ?? 0 };
}

export async function saveWebsiteSiteIdentity(client: Queryable, departmentId: string, body: unknown): Promise<SaveResult> {
  if (!exactFields(body, [...identityKeys, "expectedRevision"])) return { status: 400, body: invalid };
  const { expectedRevision, ...values } = body;
  const identity = normalizeWebsiteSiteIdentity(values);
  if (!identity || (expectedRevision !== 0 && !websitePageRevision(expectedRevision))) return { status: 400, body: invalid };
  const previous = await readWebsiteSiteIdentitySnapshot(client, departmentId, true);
  const revision = previous?.revision ?? 0;
  if (revision !== expectedRevision) return { status: 409, body: stale };
  if (JSON.stringify(identity) === JSON.stringify(previous?.identity ?? emptyIdentity)) return { status: 200, body: { ...identity, revision } };
  if (revision >= maxRevision) return { status: 409, body: stale };
  const saved = previous
    ? await client.query<{ revision: number }>(
        "UPDATE website_site_identity SET revision=revision+1,identity=$3::jsonb WHERE department_id=$1 AND revision=$2 RETURNING revision",
        [departmentId, revision, JSON.stringify(identity)],
      )
    : await client.query<{ revision: number }>(
        "INSERT INTO website_site_identity(department_id,revision,identity) VALUES($1,1,$2::jsonb) ON CONFLICT (department_id) DO NOTHING RETURNING revision",
        [departmentId, JSON.stringify(identity)],
      );
  return saved.rows[0] ? { status: 200, body: { ...identity, revision: saved.rows[0].revision } } : { status: 409, body: stale };
}

/** Public projection contains only administrator-entered values and is gated by the enabled website. */
export async function readPublicWebsiteSiteIdentity(client: Queryable, departmentId: string): Promise<WebsiteSiteIdentity | null> {
  const { rows: [row] } = await client.query<{ identity: unknown }>(`
    SELECT details.identity FROM website_site_identity details
    JOIN website_page_settings site ON site.department_id=details.department_id AND site.enabled
    JOIN departments location ON location.id=details.department_id AND $2=ANY(location.enabled_modules)
    WHERE details.department_id=$1`, [departmentId, websitePagesModuleId]);
  return row ? normalizeWebsiteSiteIdentity(row.identity) : null;
}

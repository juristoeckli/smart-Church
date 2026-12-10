import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;
type Row = Record<string, unknown>;
type SettingsRow = {
  department_id: string; page_id: string; revision: number; title: string;
  enabled: boolean; show_email: boolean; show_phone: boolean;
};
type CardRow = {
  department_id: string; id: string; contact_id: string | null; revision: number;
  first_name: string | null; last_name: string | null; role_title: string; description: string;
  email: string | null; phone: string | null; show_email: boolean; show_phone: boolean;
  manual_consent_at: string | null; published_at: string | null;
};
export type WebsitePeoplePublicationSnapshot = { settings: SettingsRow | null; cards: CardRow[] };

export const websitePeoplePublicationPayloadVersion = 3;
export const websitePeoplePublicationAdapterVersion = "11";
const invalid = "The Website People publication snapshot is invalid.";
const foreignContact = "A Website People card refers to a missing or out-of-location Core contact.";
const foreignPage = "A Website People page is already assigned to another location.";
const legacyOmission = "The incoming standby snapshot omits existing Website People publication settings.";
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
export const websitePeoplePublicationTimestampSql = (column: string) => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function object(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 2_147_483_647;
}

export function isWebsitePeoplePublicationTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !timestamp.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 23) === value.slice(0, 23);
}

function text(value: unknown, min: number, max: number, multiline = false): value is string {
  if (typeof value !== "string" || value.trim() !== value) return false;
  const visible = multiline ? value.replace(/[\n\t]/g, "") : value;
  if (/\p{Cc}/u.test(visible)) return false;
  const length = [...value].length;
  return length >= min && length <= max;
}

function readSettings(input: unknown, departmentId: string): SettingsRow | null {
  if (input === null) return null;
  if (!object(input) || Object.keys(input).length !== 7 || input.department_id !== departmentId
    || !isUuid(input.page_id) || !isRevision(input.revision) || !text(input.title, 1, 120)
    || typeof input.enabled !== "boolean" || typeof input.show_email !== "boolean" || typeof input.show_phone !== "boolean") {
    throw new Error(invalid);
  }
  return {
    department_id: departmentId, page_id: input.page_id, revision: input.revision, title: input.title,
    enabled: input.enabled, show_email: input.show_email, show_phone: input.show_phone,
  };
}

function readCard(input: unknown, departmentId: string): CardRow {
  if (!object(input) || Object.keys(input).length !== 14 || input.department_id !== departmentId
    || !isUuid(input.id) || (input.contact_id !== null && !isUuid(input.contact_id)) || !isRevision(input.revision)
    || !text(input.role_title, 0, 120) || !text(input.description, 0, 2_000, true)
    || typeof input.show_email !== "boolean" || typeof input.show_phone !== "boolean"
    || (input.manual_consent_at !== null && !isWebsitePeoplePublicationTimestamp(input.manual_consent_at))
    || (input.published_at !== null && !isWebsitePeoplePublicationTimestamp(input.published_at))) throw new Error(invalid);

  if (input.contact_id === null) {
    if (!text(input.first_name, 1, 80) || !text(input.last_name, 1, 80)
      || (input.email !== null && !text(input.email, 1, 254)) || (input.phone !== null && !text(input.phone, 1, 40))
      || (input.published_at !== null && input.manual_consent_at === null)) throw new Error(invalid);
  } else if ([input.first_name, input.last_name, input.email, input.phone, input.manual_consent_at].some(field => field !== null)) {
    throw new Error(invalid);
  }

  return input as CardRow;
}

export function websitePeoplePublicationFromSnapshot(input: unknown, sourceDepartmentId: unknown): WebsitePeoplePublicationSnapshot {
  if (!isUuid(sourceDepartmentId) || !object(input) || Object.keys(input).length !== 2 || !Array.isArray(input.cards)) throw new Error(invalid);
  const settings = readSettings(input.settings, sourceDepartmentId);
  if (!settings && input.cards.length) throw new Error(invalid);
  const ids = new Set<string>();
  const contactIds = new Set<string>();
  const cards = input.cards.map((row: unknown) => {
    const card = readCard(row, sourceDepartmentId);
    if (ids.has(card.id) || (card.contact_id !== null && contactIds.has(card.contact_id))) throw new Error(invalid);
    ids.add(card.id);
    if (card.contact_id !== null) contactIds.add(card.contact_id);
    return card;
  });
  return { settings, cards };
}

function linkedContactIds(snapshot: WebsitePeoplePublicationSnapshot) {
  return snapshot.cards.flatMap(card => card.contact_id ?? []);
}

export function assertWebsitePeoplePublicationDependencies(
  snapshot: WebsitePeoplePublicationSnapshot, sourceDepartmentId: string, core: Row,
) {
  if (core.sourceDepartmentId !== sourceDepartmentId || !object(core.tables)) throw new Error(foreignContact);
  const selected = new Set(linkedContactIds(snapshot));
  const inside = new Set<string>();
  const contacts = Array.isArray(core.tables.contacts) ? core.tables.contacts : [];
  for (const person of contacts) {
    if (!object(person) || !isUuid(person.id) || !selected.has(person.id)) continue;
    if (person.department_id !== sourceDepartmentId || inside.has(person.id)) throw new Error(foreignContact);
    inside.add(person.id);
  }
  if (inside.size !== selected.size) throw new Error(foreignContact);
}

export async function checkWebsitePeoplePublicationScope(db: Db, departmentId: string, snapshot: WebsitePeoplePublicationSnapshot) {
  if (!snapshot.settings) return;
  const { rowCount } = await db.query(
    "SELECT 1 FROM people_website_public_settings WHERE department_id<>$1 AND page_id=$2", [departmentId, snapshot.settings.page_id],
  );
  if (rowCount) throw new Error(foreignPage);
  const contacts = linkedContactIds(snapshot);
  if (contacts.length) {
    const found = await db.query("SELECT 1 FROM contacts WHERE department_id<>$1 AND id=ANY($2::uuid[])", [departmentId, contacts]);
    if (found.rowCount) throw new Error(foreignContact);
  }
}

export async function protectWebsitePeoplePublication(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM people_website_public_settings WHERE department_id=$1", [departmentId]);
  if (rowCount) throw new Error(legacyOmission);
}

export async function loadWebsitePeoplePublication(db: Db, departmentId: string): Promise<WebsitePeoplePublicationSnapshot> {
  const { rows: [settings] } = await db.query<SettingsRow>(
    "SELECT department_id,page_id,revision,title,enabled,show_email,show_phone FROM people_website_public_settings WHERE department_id=$1", [departmentId],
  );
  if (!settings) return { settings: null, cards: [] };
  const { rows: cards } = await db.query<CardRow>(
    `SELECT department_id,id,contact_id,revision,first_name,last_name,role_title,description,email,phone,show_email,show_phone,
              ${websitePeoplePublicationTimestampSql("manual_consent_at")} AS manual_consent_at,
              ${websitePeoplePublicationTimestampSql("published_at")} AS published_at
         FROM people_website_cards WHERE department_id=$1 ORDER BY id`,
    [departmentId],
  );
  return { settings, cards };
}

export async function clearWebsitePeoplePublication(db: Db, departmentId: string) {
  await db.query("DELETE FROM people_website_public_settings WHERE department_id=$1", [departmentId]);
}

export async function insertWebsitePeoplePublication(
  db: Db, departmentId: string, { settings, cards }: WebsitePeoplePublicationSnapshot,
) {
  if (!settings) return;
  await db.query(
    `INSERT INTO people_website_public_settings(department_id,page_id,revision,title,enabled,show_email,show_phone)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [departmentId, settings.page_id, settings.revision, settings.title, settings.enabled, settings.show_email, settings.show_phone],
  );
  if (!cards.length) return;
  await db.query(
    `INSERT INTO people_website_cards(department_id,id,contact_id,revision,first_name,last_name,role_title,description,
                                      email,phone,show_email,show_phone,manual_consent_at,published_at)
      SELECT $1,id,contact_id,revision,first_name,last_name,role_title,description,email,phone,show_email,show_phone,manual_consent_at,published_at
        FROM jsonb_to_recordset($2::jsonb) AS item(id uuid,contact_id uuid,revision int,first_name text,last_name text,role_title text,
          description text,email text,phone text,show_email bool,show_phone bool,manual_consent_at timestamptz,published_at timestamptz)`,
    [departmentId, JSON.stringify(cards)],
  );
}

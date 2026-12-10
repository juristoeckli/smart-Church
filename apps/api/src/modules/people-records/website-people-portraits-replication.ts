import type { PoolClient } from "pg";
import { isWebsitePeoplePortrait, maxWebsitePeoplePortraitBytes } from "./website-people-portraits.js";
import type { WebsitePeoplePublicationSnapshot } from "./website-people-cards-replication.js";

type Db = Pick<PoolClient, "query">;
type PortraitRow = {
  department_id: string; card_id: string; content_type: string; content_base64: string; alt_text: string; credit: string;
};
export type WebsitePeoplePortraitSnapshot = { showPortraits: boolean; portraits: PortraitRow[] };

export const websitePeoplePortraitPayloadVersion = 4;
export const websitePeoplePortraitAdapterVersion = "12";
const invalid = "The Website People portrait snapshot is invalid.";
const legacyOmission = "The incoming standby snapshot omits existing Website People portraits.";
const maxEncodedLength = 4 * Math.ceil(maxWebsitePeoplePortraitBytes / 3);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.trim() === value && !/\p{Cc}/u.test(value) && [...value].length <= maximum;
}

function decode(contentType: string, value: string) {
  if (value.length > maxEncodedLength || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error(invalid);
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value || !isWebsitePeoplePortrait(contentType, bytes)) throw new Error(invalid);
  return bytes;
}

export function websitePeoplePortraitsFromSnapshot(
  input: unknown, sourceDepartmentId: unknown, publication: WebsitePeoplePublicationSnapshot,
): WebsitePeoplePortraitSnapshot {
  if (typeof sourceDepartmentId !== "string" || !record(input) || Object.keys(input).length !== 2
    || typeof input.showPortraits !== "boolean" || !Array.isArray(input.portraits)
    || (!publication.settings && (input.showPortraits || input.portraits.length))) throw new Error(invalid);
  const eligibleIds = new Set(publication.cards.map(card => card.id));
  const seen = new Set<string>();
  const portraits = input.portraits.map((item: unknown): PortraitRow => {
    if (!record(item) || Object.keys(item).length !== 6 || item.department_id !== sourceDepartmentId
      || typeof item.card_id !== "string" || !eligibleIds.has(item.card_id) || seen.has(item.card_id)
      || typeof item.content_type !== "string" || typeof item.content_base64 !== "string"
      || !text(item.alt_text, 300) || !text(item.credit, 120)) throw new Error(invalid);
    decode(item.content_type, item.content_base64);
    seen.add(item.card_id);
    return {
      department_id: sourceDepartmentId, card_id: item.card_id, content_type: item.content_type,
      content_base64: item.content_base64, alt_text: item.alt_text, credit: item.credit,
    };
  });
  return { showPortraits: input.showPortraits, portraits };
}

export async function loadWebsitePeoplePortraits(db: Db, departmentId: string): Promise<WebsitePeoplePortraitSnapshot> {
  const { rows: [settings] } = await db.query<{ showPortraits: boolean }>(
    `SELECT show_portraits AS "showPortraits" FROM people_website_public_settings WHERE department_id=$1`, [departmentId],
  );
  if (!settings) return { showPortraits: false, portraits: [] };
  const { rows: portraits } = await db.query<PortraitRow>(
    `SELECT department_id,card_id,content_type,replace(encode(content,'base64'),chr(10),'') AS content_base64,alt_text,credit
        FROM people_website_portraits WHERE department_id=$1 ORDER BY card_id`,
    [departmentId],
  );
  return { showPortraits: settings.showPortraits, portraits };
}

export async function protectWebsitePeoplePortraits(db: Db, departmentId: string) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM people_website_public_settings WHERE department_id=$1 AND show_portraits
      UNION ALL SELECT 1 FROM people_website_portraits WHERE department_id=$1 LIMIT 1`,
    [departmentId],
  );
  if (rowCount) throw new Error(legacyOmission);
}

export async function insertWebsitePeoplePortraits(db: Db, departmentId: string, snapshot: WebsitePeoplePortraitSnapshot) {
  if (snapshot.showPortraits) await db.query("UPDATE people_website_public_settings SET show_portraits=true WHERE department_id=$1", [departmentId]);
  for (const row of snapshot.portraits) {
    await db.query(
      `INSERT INTO people_website_portraits(department_id,card_id,content_type,content,alt_text,credit) VALUES($1,$2,$3,$4,$5,$6)`,
      [departmentId, row.card_id, row.content_type, decode(row.content_type, row.content_base64), row.alt_text, row.credit],
    );
  }
}

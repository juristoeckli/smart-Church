import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { normalizeWebsiteShareChannels, type WebsiteShareChannel } from "@smart-church/contracts";
import { maxRevision, normalizeWebsitePageId, websitePageRevision } from "./model.js";

export type WebsiteSiteSharingSettings = { revision: number; channels: WebsiteShareChannel[] };
export type WebsiteSiteSharingSnapshot = WebsiteSiteSharingSettings & { department_id: string };
type Queryable = Pick<PoolClient, "query">;
type SaveResult = { status: 200; body: WebsiteSiteSharingSettings } | { status: 400 | 409; body: { error: string } };

const invalid = { error: "Choose valid website sharing methods." };
const stale = { error: "Website sharing settings changed. Reload before saving." };

function exactFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function normalizeWebsiteSiteSharingSnapshot(value: unknown, sourceDepartmentId: string): WebsiteSiteSharingSnapshot | null {
  if (!exactFields(value, ["department_id", "revision", "channels"]) || !websitePageRevision(value.revision)) return null;
  const department_id = normalizeWebsitePageId(value.department_id);
  const channels = normalizeWebsiteShareChannels(value.channels);
  if (!department_id || department_id !== normalizeWebsitePageId(sourceDepartmentId) || !channels) return null;
  const snapshot = { department_id, revision: value.revision, channels };
  return isDeepStrictEqual(value, snapshot) ? snapshot : null;
}

export async function readWebsiteSiteSharingSnapshot(client: Queryable, departmentId: string, lock = false): Promise<WebsiteSiteSharingSnapshot | null> {
  const { rows: [row] } = await client.query<WebsiteSiteSharingSnapshot>(
    "SELECT department_id,revision,channels FROM website_site_sharing WHERE department_id=$1" + (lock ? " FOR UPDATE" : ""),
    [departmentId],
  );
  if (!row) return null;
  const snapshot = normalizeWebsiteSiteSharingSnapshot(row, departmentId);
  if (!snapshot) throw new Error("Stored website sharing settings are invalid.");
  return snapshot;
}

export async function readWebsiteSiteSharing(client: Queryable, departmentId: string): Promise<WebsiteSiteSharingSettings> {
  const row = await readWebsiteSiteSharingSnapshot(client, departmentId);
  return { revision: row?.revision ?? 0, channels: row?.channels ?? [] };
}

export async function saveWebsiteSiteSharing(client: Queryable, departmentId: string, body: unknown): Promise<SaveResult> {
  if (!exactFields(body, ["expectedRevision", "channels"])) return { status: 400, body: invalid };
  const { expectedRevision } = body;
  const channels = normalizeWebsiteShareChannels(body.channels);
  if (!channels || (expectedRevision !== 0 && !websitePageRevision(expectedRevision))) return { status: 400, body: invalid };

  const previous = await readWebsiteSiteSharingSnapshot(client, departmentId, true);
  const revision = previous?.revision ?? 0;
  if (revision !== expectedRevision) return { status: 409, body: stale };
  if (isDeepStrictEqual(channels, previous?.channels ?? [])) return { status: 200, body: { revision, channels } };
  if (revision >= maxRevision) return { status: 409, body: stale };

  const saved = previous
    ? await client.query<{ revision: number }>(
        "UPDATE website_site_sharing SET revision=revision+1,channels=$3::jsonb WHERE department_id=$1 AND revision=$2 RETURNING revision",
        [departmentId, revision, JSON.stringify(channels)],
      )
    : await client.query<{ revision: number }>(
        "INSERT INTO website_site_sharing(department_id,revision,channels) VALUES($1,1,$2::jsonb) ON CONFLICT (department_id) DO NOTHING RETURNING revision",
        [departmentId, JSON.stringify(channels)],
      );
  return saved.rows[0] ? { status: 200, body: { revision: saved.rows[0].revision, channels } } : { status: 409, body: stale };
}

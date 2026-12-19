import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;

type WebsiteNewsSettingsRow = {
  department_id: string;
  page_id: string;
  revision: number;
  title: string;
  display_limit: number;
  group_ids: string[];
  enabled: boolean;
  last_import_at: string | null;
  next_import_at: string | null;
  import_complete: boolean | null;
};

type WebsiteNewsPostRow = {
  department_id: string;
  publication_id: string;
  post_id: string;
  group_id: string;
  group_name: string;
  title: string;
  body: string;
  published_at: string;
};

type WebsiteNewsSnapshot = { settings: WebsiteNewsSettingsRow | null; posts: WebsiteNewsPostRow[] };

export const feedWebsiteNewsVersion = 23;
export const websiteNewsRequiresSource = "Community Feed Website News requires its source location in the Core site snapshot.";
const invalid = "The Community Feed Website News snapshot is invalid.";
const conflict = "The Website News page already belongs to another location.";
const emptyNews: WebsiteNewsSnapshot = { settings: null, posts: [] };
const datePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const utc = (column: string) => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\0");
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !datePattern.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 23) === value.slice(0, 23);
}

function readSettings(value: unknown, siteId: string): WebsiteNewsSettingsRow | null {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 10) throw new Error(invalid);
  const row = value as Partial<WebsiteNewsSettingsRow>;
  if (row.department_id !== siteId || !isUuid(row.page_id) || typeof row.revision !== "number"
    || !Number.isInteger(row.revision) || row.revision < 1 || row.revision > 2_147_483_647
    || !isText(row.title) || !row.title || row.title.trim() !== row.title || [...row.title].length > 120
    || typeof row.display_limit !== "number" || !Number.isInteger(row.display_limit) || row.display_limit < 1 || row.display_limit > 50
    || !Array.isArray(row.group_ids) || row.group_ids.length > 100 || !row.group_ids.every(isUuid) || new Set(row.group_ids).size !== row.group_ids.length
    || typeof row.enabled !== "boolean" || (row.last_import_at !== null && !isTimestamp(row.last_import_at))
    || (row.next_import_at !== null && !isTimestamp(row.next_import_at))
    || (row.import_complete !== null && typeof row.import_complete !== "boolean")
    || (row.last_import_at === null) !== (row.import_complete === null)
    || row.enabled !== (row.next_import_at !== null)) throw new Error(invalid);
  return row as WebsiteNewsSettingsRow;
}

function readPosts(value: unknown, settings: WebsiteNewsSettingsRow | null, siteId: string): WebsiteNewsPostRow[] {
  if (!Array.isArray(value) || (value.length && !settings?.last_import_at)) throw new Error(invalid);
  const seen = new Set<string>();
  return value.map((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item) || Object.keys(item).length !== 8) throw new Error(invalid);
    const row = item as Partial<WebsiteNewsPostRow>;
    if (row.department_id !== siteId || !isUuid(row.publication_id) || !isUuid(row.post_id) || !isUuid(row.group_id)
      || !isText(row.group_name) || !isText(row.title) || !isText(row.body) || !isTimestamp(row.published_at)) throw new Error(invalid);
    const key = row.publication_id + ":" + row.post_id;
    if (seen.has(key)) throw new Error(invalid);
    seen.add(key);
    return row as WebsiteNewsPostRow;
  });
}

export function websiteNewsFromSnapshot(input: unknown): WebsiteNewsSnapshot {
  const snapshot = input as { version?: unknown; sourceDepartmentId?: unknown; websiteNews?: unknown } | null | undefined;
  if (!(Number(snapshot?.version) >= feedWebsiteNewsVersion)) {
    if (snapshot?.websiteNews !== undefined) throw new Error(invalid);
    return emptyNews;
  }
  const data = snapshot?.websiteNews;
  const siteId = snapshot?.sourceDepartmentId;
  if (!isUuid(siteId) || !data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).length !== 2) throw new Error(invalid);
  const raw = data as { settings?: unknown; posts?: unknown };
  const settings = readSettings(raw.settings, siteId);
  return { settings, posts: readPosts(raw.posts, settings, siteId) };
}

export function assertWebsiteNewsSnapshotDependencies(input: unknown, dependencies: ReadonlyMap<string, unknown>) {
  const { settings, posts } = websiteNewsFromSnapshot(input);
  if (!settings) return;
  const core = dependencies.get("core-site") as {
    sourceDepartmentId?: unknown;
    tables?: { church_groups?: Array<{ id?: unknown; department_id?: unknown }> };
  } | null | undefined;
  if (core?.sourceDepartmentId !== settings.department_id) throw new Error(websiteNewsRequiresSource);
  const selected = new Set([...settings.group_ids, ...posts.map(post => post.group_id)]);
  const coreGroups = core.tables?.church_groups;
  if (Array.isArray(coreGroups) && coreGroups.some(group =>
    typeof group?.id === "string" && selected.has(group.id) && group.department_id !== settings.department_id)) {
    throw new Error(websiteNewsRequiresSource);
  }
}

export async function loadWebsiteNews(db: Db, departmentId: string): Promise<WebsiteNewsSnapshot> {
  const { rows: [settings] } = await db.query<WebsiteNewsSettingsRow>(`
    SELECT department_id,page_id,revision,title,display_limit,group_ids,enabled,
           ${utc("last_import_at")} AS last_import_at,${utc("next_import_at")} AS next_import_at,import_complete
      FROM community_website_news_settings WHERE department_id=$1`, [departmentId]);
  if (!settings) return emptyNews;
  const { rows: posts } = await db.query<WebsiteNewsPostRow>(`
    SELECT department_id,publication_id,post_id,group_id,group_name,title,body,${utc("published_at")} AS published_at
      FROM community_website_news_posts WHERE department_id=$1 ORDER BY publication_id,post_id`, [departmentId]);
  return { settings, posts };
}

export async function hasWebsiteNews(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM community_website_news_settings WHERE department_id=$1", [departmentId]);
  return Boolean(rowCount);
}

export async function protectWebsiteNews(db: Db, departmentId: string, input: unknown) {
  const { settings } = websiteNewsFromSnapshot(input);
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedWebsiteNewsVersion) && await hasWebsiteNews(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits existing Website News settings.");
  }
  if (settings) {
    const other = await db.query(
      "SELECT 1 FROM community_website_news_settings WHERE department_id<>$1 AND page_id=$2", [departmentId, settings.page_id],
    );
    if (other.rowCount) throw new Error(conflict);
  }
}

export async function restoreWebsiteNews(db: Db, departmentId: string, { settings, posts }: WebsiteNewsSnapshot) {
  if (!settings) {
    await db.query("DELETE FROM community_website_news_settings WHERE department_id=$1", [departmentId]);
    return;
  }
  await db.query(`
    INSERT INTO community_website_news_settings
      (department_id,page_id,revision,title,display_limit,group_ids,enabled,last_import_at,next_import_at,import_complete)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT (department_id) DO UPDATE SET page_id=EXCLUDED.page_id,revision=EXCLUDED.revision,title=EXCLUDED.title,
      display_limit=EXCLUDED.display_limit,group_ids=EXCLUDED.group_ids,enabled=EXCLUDED.enabled,
      last_import_at=EXCLUDED.last_import_at,next_import_at=EXCLUDED.next_import_at,import_complete=EXCLUDED.import_complete`,
    [departmentId, settings.page_id, settings.revision, settings.title, settings.display_limit, settings.group_ids,
      settings.enabled, settings.last_import_at, settings.next_import_at, settings.import_complete]);
  await db.query("DELETE FROM community_website_news_posts WHERE department_id=$1", [departmentId]);
  if (posts.length) {
    await db.query(`
      INSERT INTO community_website_news_posts(department_id,publication_id,post_id,group_id,group_name,title,body,published_at)
      SELECT $1,publication_id,post_id,group_id,group_name,title,body,published_at
        FROM jsonb_to_recordset($2::jsonb) AS item(
          publication_id uuid,post_id uuid,group_id uuid,group_name text,title text,body text,published_at timestamptz)`,
      [departmentId, JSON.stringify(posts)]);
  }
}

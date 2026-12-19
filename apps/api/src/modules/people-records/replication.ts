import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import type { ModuleServerContext, ReplicationRestoreContext } from "../module-sdk.js";
import { isPortraitPng } from "./portrait-png.js";
import {
  insertWebsitePeopleContact, loadWebsitePeopleContact, protectWebsitePeopleContact, websitePeopleContactFromSnapshot,
  websitePeopleContactPayloadVersion, type WebsitePeopleContactSnapshot,
} from "./website-people-contact-replication.js";
import {
  assertWebsitePeopleSectionDependencies, checkWebsitePeopleSectionScope, clearWebsitePeopleSections, insertWebsitePeopleSections,
  loadWebsitePeopleSections, protectWebsitePeopleSections, websitePeopleSectionsFromSnapshot,
  websitePeopleSectionsPayloadVersion, type WebsitePeopleSectionSnapshot,
} from "./website-people-sections-replication.js";
import {
  insertWebsitePeoplePortraits, loadWebsitePeoplePortraits, protectWebsitePeoplePortraits,
  websitePeoplePortraitPayloadVersion, websitePeoplePortraitsFromSnapshot, type WebsitePeoplePortraitSnapshot,
} from "./website-people-portraits-replication.js";
import {
  checkWebsitePeopleTagScope, insertWebsitePeopleTags, loadWebsitePeopleTags, protectWebsitePeopleTags,
  websitePeopleTagsFromSnapshot, websitePeopleTagsPayloadVersion, type WebsitePeopleTagsSnapshot,
} from "./website-people-tags-replication.js";
import {
  assertWebsitePeoplePublicationDependencies, checkWebsitePeoplePublicationScope, clearWebsitePeoplePublication,
  insertWebsitePeoplePublication, isWebsitePeoplePublicationTimestamp, loadWebsitePeoplePublication, protectWebsitePeoplePublication,
  websitePeoplePublicationFromSnapshot, websitePeoplePublicationPayloadVersion,
  websitePeoplePublicationTimestampSql, type WebsitePeoplePublicationSnapshot,
} from "./website-people-cards-replication.js";
import {
  assertWebsitePeopleImportDependencies, checkWebsitePeopleImportScope, clearWebsitePeopleImport, insertWebsitePeopleImport,
  loadWebsitePeopleImport, protectWebsitePeopleImport, websitePeopleImportFromSnapshot,
  websitePeoplePayloadVersion, type WebsitePeopleImportSnapshot,
} from "./website-people-import-replication.js";
import { assertPeopleNoteDependencies, checkPeopleNoteScope, peopleNoteVisibilityPayloadVersion,
  peopleNoteWithDefaultVisibility, protectPeopleNoteVisibility, validatePeopleNoteRows } from "./note-visibility-replication.js";
import { assertPersonMfaDependencies, clearPersonMfaPolicies, loadPersonMfaPolicies, peopleMfaPolicyAdapterVersion,
  peopleMfaPolicyPayloadVersion, protectExistingPersonMfaPolicies, readPersonMfaPolicies, restorePersonMfaPolicies, scopedPersonMfaContactIds,
  type PersonMfaPolicy } from "./person-mfa-replication.js";

const tables = {
  fields: { name: "people_record_fields", key: "id", columns: "id label field_key field_type options required active position created_at updated_at visibility tag_color category text_max_length show_on_create" },
  relationshipTypes: { name: "people_record_relationship_types", key: "id", columns: "id label reverse_label active created_by updated_at visibility historical_actor_id historical_actor_name" },
  households: { name: "people_record_households", key: "id", columns: "id label salutation postal_address created_at updated_at" },
  values: { name: "people_record_values", key: "contact_id,field_id", columns: "contact_id field_id value updated_by updated_at historical_actor_id historical_actor_name" },
  relationships: { name: "people_record_relationships", key: "id", columns: "id person_id related_person_id relationship created_by created_at relationship_type_id historical_actor_id historical_actor_name" },
  consents: { name: "people_record_consents", key: "id", columns: "id contact_id purpose status captured_at expires_at notes actor_user_id created_at source historical_actor_id historical_actor_name" },
  history: { name: "people_record_history", key: "id", columns: "id contact_id actor_user_id action subject before_value after_value created_at managers_only historical_actor_id historical_actor_name" },
  imports: { name: "people_record_import_audits", key: "id", columns: "id actor_user_id selected_count created_count skipped_count outcomes created_at historical_actor_id historical_actor_name" },
  dates: { name: "people_record_person_dates", key: "contact_id,date_kind", columns: "contact_id date_kind date_value updated_by updated_at historical_actor_id historical_actor_name" },
  merges: { name: "people_record_merges", key: "id", columns: "id keeper_contact_id merged_contact_id actor_user_id source_snapshot profile_conflicts_confirmed created_at historical_actor_id historical_actor_name" },
  views: { name: "people_record_saved_views", key: "id", columns: "id user_id name criteria created_at updated_at" },
  attachments: { name: "people_record_attachments", key: "id", columns: "id contact_id file_name file_size file_data uploaded_by created_at is_portrait managers_only historical_actor_id historical_actor_name" },
  householdMembers: { name: "people_record_household_members", key: "contact_id", columns: "contact_id household_id added_at" },
  notes: { name: "people_record_private_notes", key: "id", columns: "id contact_id body revision created_at created_by edited_at edited_by archived_at archived_by created_actor_id created_actor_name edited_actor_id edited_actor_name archived_actor_id archived_actor_name visibility" },
  growth: { name: "people_growth_config", key: "department_id", columns: "revision steps mappings visibility" },
  followups: { name: "people_personal_followups", key: "id", columns: "id contact_id owner_user_id title details due_on revision completed_at" },
} satisfies Record<string, { name: string; columns: string; key: string }>;
type Table = keyof typeof tables;
type Row = Record<string, unknown>;
type ImportSnapshot = { version: typeof websitePeoplePayloadVersion; sourceDepartmentId: string; websitePeopleImport: WebsitePeopleImportSnapshot };
type PublicationSnapshot = Omit<ImportSnapshot, "version"> & {
  version: typeof websitePeoplePublicationPayloadVersion; websitePeoplePublication: WebsitePeoplePublicationSnapshot;
};
type PortraitSnapshot = Omit<PublicationSnapshot, "version"> & {
  version: typeof websitePeoplePortraitPayloadVersion; websitePeoplePortraits: WebsitePeoplePortraitSnapshot;
};
type TagsSnapshot = Omit<PortraitSnapshot, "version"> & {
  version: typeof websitePeopleTagsPayloadVersion; websitePeopleTags: WebsitePeopleTagsSnapshot;
};
type SectionsSnapshot = Omit<TagsSnapshot, "version"> & {
  version: typeof websitePeopleSectionsPayloadVersion; websitePeopleSections: WebsitePeopleSectionSnapshot[];
} & Record<Table, Row[]>;
type ContactSnapshot = Omit<SectionsSnapshot, "version"> & {
  version: typeof websitePeopleContactPayloadVersion; websitePeopleContact: WebsitePeopleContactSnapshot;
};
type NotesSnapshot = Omit<ContactSnapshot, "version"> & { version: typeof peopleNoteVisibilityPayloadVersion };
type CurrentSnapshot = Omit<NotesSnapshot, "version"> & { version: typeof peopleMfaPolicyPayloadVersion; personMfaPolicies: PersonMfaPolicy[] };
type Snapshot = (({ version: 1 } | ImportSnapshot | PublicationSnapshot | PortraitSnapshot | TagsSnapshot) & Record<Table, Row[]>) | SectionsSnapshot | ContactSnapshot | NotesSnapshot | CurrentSnapshot;
function hasWebsitePeopleContact(snapshot: Snapshot): snapshot is ContactSnapshot | NotesSnapshot | CurrentSnapshot {
  return snapshot.version === websitePeopleContactPayloadVersion || snapshot.version === peopleNoteVisibilityPayloadVersion || snapshot.version === peopleMfaPolicyPayloadVersion;
}
function personPolicies(snapshot: Snapshot) {
  return snapshot.version === peopleMfaPolicyPayloadVersion ? snapshot.personMfaPolicies : undefined;
}
const keys = Object.keys(tables) as Table[];
const dateColumns = new Set(["expires_at", "date_value", "due_on"]);
const jsonColumns = new Set(["options", "postal_address", "value", "before_value", "after_value", "outcomes", "source_snapshot", "criteria", "steps", "mappings"]);
const userColumns = new Set(["owner_user_id", "user_id", "created_by", "updated_by", "actor_user_id", "uploaded_by", "edited_by", "archived_by"]);
const maxSnapshotBytes = 64 * 1024 * 1024;
const maxAttachmentBytes = 10 * 1024 * 1024;
const maxRecords = 100_000;
const envelopeContext = Buffer.from("smart-church/people-records-standby/v1");
const inactiveOwner = "People Records has saved views or follow-ups belonging to accounts outside this location.";
const overLimit = "People Records exceed the standby snapshot size or record limit.";

function record(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readSnapshot(input: unknown): Snapshot {
  if (!record(input) || (input.version !== 1 && input.version !== websitePeoplePayloadVersion
    && input.version !== websitePeoplePublicationPayloadVersion && input.version !== websitePeoplePortraitPayloadVersion
    && input.version !== websitePeopleTagsPayloadVersion && input.version !== websitePeopleSectionsPayloadVersion
    && input.version !== websitePeopleContactPayloadVersion && input.version !== peopleNoteVisibilityPayloadVersion && input.version !== peopleMfaPolicyPayloadVersion)) {
    throw new Error("The People Records snapshot is invalid.");
  }
  if (input.version >= peopleNoteVisibilityPayloadVersion) {
    const fields = ["version", "sourceDepartmentId", "websitePeopleImport", "websitePeoplePublication", "websitePeoplePortraits",
      "websitePeopleTags", "websitePeopleSections", "websitePeopleContact", ...keys,
      ...(input.version === peopleMfaPolicyPayloadVersion ? ["personMfaPolicies"] : [])];
    if (Object.keys(input).length !== fields.length || !fields.every(field => Object.hasOwn(input, field))) {
      throw new Error("The People Records snapshot is invalid.");
    }
  }
  if ((input.version === 1 && (Object.hasOwn(input, "websitePeopleImport") || Object.hasOwn(input, "sourceDepartmentId")))
    || (input.version < websitePeoplePublicationPayloadVersion && Object.hasOwn(input, "websitePeoplePublication"))
    || (input.version < websitePeoplePortraitPayloadVersion && Object.hasOwn(input, "websitePeoplePortraits"))
    || (input.version < websitePeopleTagsPayloadVersion && Object.hasOwn(input, "websitePeopleTags"))
    || (input.version < websitePeopleSectionsPayloadVersion && Object.hasOwn(input, "websitePeopleSections"))
    || (input.version < websitePeopleContactPayloadVersion && Object.hasOwn(input, "websitePeopleContact"))
    || (input.version < peopleMfaPolicyPayloadVersion && Object.hasOwn(input, "personMfaPolicies"))) {
    throw new Error("The People Records snapshot is invalid.");
  }
  const website = input.version !== 1 ? websitePeopleImportFromSnapshot(input.websitePeopleImport, input.sourceDepartmentId) : null;
  const publication = input.version >= websitePeoplePublicationPayloadVersion
    ? websitePeoplePublicationFromSnapshot(input.websitePeoplePublication, input.sourceDepartmentId) : null;
  const portraits = input.version >= websitePeoplePortraitPayloadVersion && publication
    ? websitePeoplePortraitsFromSnapshot(input.websitePeoplePortraits, input.sourceDepartmentId, publication) : null;
  const tags = input.version >= websitePeopleTagsPayloadVersion && publication
    ? websitePeopleTagsFromSnapshot(input.websitePeopleTags, input.sourceDepartmentId, publication) : null;
  const sections = input.version >= websitePeopleSectionsPayloadVersion
    ? websitePeopleSectionsFromSnapshot(input.websitePeopleSections, input.sourceDepartmentId) : [];
  const includesNoteVisibility = input.version >= peopleNoteVisibilityPayloadVersion;
  for (const key of keys) {
    const columns = tables[key].columns.split(" ").filter(column => key !== "notes" || includesNoteVisibility || column !== "visibility");
    const rows = input[key];
    if (!Array.isArray(rows) || !rows.every((row) => record(row) &&
      Object.keys(row).length === columns.length && columns.every((column) => Object.hasOwn(row, column)))) {
      throw new Error(`People Records snapshot rows for ${key} are invalid.`);
    }
  }
  validatePeopleNoteRows(input.notes as Row[], input.version);
  const personMfaPolicies = input.version === peopleMfaPolicyPayloadVersion ? readPersonMfaPolicies(input.personMfaPolicies) : [];
  if (input.version >= websitePeoplePublicationPayloadVersion && (input.consents as Row[]).some(row =>
    !isWebsitePeoplePublicationTimestamp(row.captured_at) || !isWebsitePeoplePublicationTimestamp(row.created_at))) {
    throw new Error("People Records consent timestamps are invalid.");
  }
  const websiteRecords = (website ? Number(Boolean(website.settings)) + website.drafts.length : 0)
    + (publication ? Number(Boolean(publication.settings)) + publication.cards.length : 0) + (portraits?.portraits.length ?? 0)
    + (tags ? tags.tags.length + tags.assignments.length : 0) + sections.length + personMfaPolicies.length;
  if (keys.reduce((total, key) => total + (input[key] as Row[]).length, websiteRecords) > maxRecords) throw new Error(overLimit);
  if (input.version >= websitePeopleContactPayloadVersion && publication) {
    const contact = websitePeopleContactFromSnapshot(input.websitePeopleContact, publication, sections);
    return { ...input, websitePeopleContact: contact } as Snapshot;
  }
  return input as Snapshot;
}


async function readiness(client: Pick<PoolClient, "query">, departmentId: string) {
  const result = await client.query<{ count: string; bytes: string; orphan_owner: boolean }>(`WITH totals AS (
    ${keys.map((key) => `SELECT count(*) AS records,COALESCE(sum(${key === "attachments" ? "file_size * 2 + 512" : "octet_length(row_to_json(item)::text)"}),0) AS bytes
      FROM ${tables[key].name} item WHERE department_id=$1`).join(" UNION ALL ")}
    UNION ALL SELECT count(*),COALESCE(sum(octet_length(row_to_json(item)::text)),0)
      FROM people_website_import_settings item WHERE department_id=$1
    UNION ALL SELECT count(*),COALESCE(sum(octet_length(row_to_json(item)::text)),0)
      FROM people_website_import_drafts item WHERE department_id=$1
    UNION ALL SELECT count(*),COALESCE(sum(octet_length(row_to_json(item)::text)),0)
      FROM people_website_public_settings item WHERE department_id=$1
    UNION ALL SELECT count(*),COALESCE(sum(octet_length(row_to_json(item)::text)),0)
      FROM people_website_cards item WHERE department_id=$1
    UNION ALL SELECT count(*),COALESCE(sum(4*((octet_length(content)+2)/3)
        + octet_length(alt_text)+octet_length(credit)+512),0)
      FROM people_website_portraits WHERE department_id=$1
    UNION ALL SELECT count(*),COALESCE(sum(octet_length(row_to_json(item)::text)),0)
      FROM people_website_tags item WHERE department_id=$1
    UNION ALL SELECT count(*),COALESCE(sum(octet_length(row_to_json(item)::text)),0)
      FROM people_website_card_tags item WHERE department_id=$1
    UNION ALL SELECT count(*),COALESCE(sum(octet_length(row_to_json(item)::text)),0)
      FROM people_website_sections item WHERE department_id=$1
    UNION ALL SELECT count(*),COALESCE(sum(octet_length(row_to_json(item)::text)),0)
      FROM person_mfa_policies item WHERE department_id=$1
  ) SELECT sum(records)::text AS count,sum(bytes)::text AS bytes,
    EXISTS(SELECT 1 FROM people_record_saved_views item WHERE item.department_id=$1
      AND NOT EXISTS(SELECT 1 FROM department_memberships member WHERE member.department_id=$1 AND member.user_id=item.user_id))
    OR EXISTS(SELECT 1 FROM people_personal_followups item WHERE item.department_id=$1
      AND NOT EXISTS(SELECT 1 FROM department_memberships member WHERE member.department_id=$1 AND member.user_id=item.owner_user_id)) AS orphan_owner
    FROM totals`, [departmentId]);
  const row = result.rows[0];
  const blockers: string[] = [];
  if (row.orphan_owner) blockers.push(inactiveOwner);
  if (Number(row.count) > maxRecords || Number(row.bytes) > maxSnapshotBytes) blockers.push(overLimit);
  return { blockers, recordCount: Number(row.count) };
}

function incomingMfaContacts(snapshot: Snapshot, core: unknown) {
  if (snapshot.version !== peopleMfaPolicyPayloadVersion || !record(core) || !record(core.tables)
    || core.sourceDepartmentId !== snapshot.sourceDepartmentId || !Array.isArray(core.tables.contacts)) return undefined;
  return scopedPersonMfaContactIds(snapshot.sourceDepartmentId, core.tables.contacts);
}

function assertDependencies(snapshot: Snapshot, core: unknown, community: unknown) {
  if (!record(core) || !record(core.tables)) throw new Error("People Records standby requires a corresponding Core snapshot.");
  if (snapshot.version !== 1) {
    assertWebsitePeopleImportDependencies(snapshot.websitePeopleImport, snapshot.sourceDepartmentId, core, community);
    assertPeopleNoteDependencies(snapshot.notes, snapshot.sourceDepartmentId, core.tables.contacts);
    if (snapshot.version === peopleMfaPolicyPayloadVersion) assertPersonMfaDependencies(snapshot.personMfaPolicies, snapshot.sourceDepartmentId, core.tables.contacts);
  }
  if (snapshot.version === websitePeoplePublicationPayloadVersion || snapshot.version === websitePeoplePortraitPayloadVersion
      || snapshot.version === websitePeopleTagsPayloadVersion || (snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))) {
    assertWebsitePeoplePublicationDependencies(snapshot.websitePeoplePublication, snapshot.sourceDepartmentId, core);
  }
  if ((snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))) {
    assertWebsitePeopleSectionDependencies(snapshot.websitePeopleSections, snapshot.sourceDepartmentId, core, community);
  }
  const ids = (name: string, key = "id") => {
    const rows = (core.tables as Row)[name];
    return new Set(Array.isArray(rows) ? rows.filter(record).map((row) => row[key]) : []);
  };
  const people = ids("contacts");
  const members = ids("department_memberships", "user_id");
  const fields = new Set(snapshot.fields.map((row) => row.id));
  const types = new Set(snapshot.relationshipTypes.map((row) => row.id));
  const households = new Set(snapshot.households.map((row) => row.id));
  const contactTables = ["values", "consents", "history", "dates", "attachments", "householdMembers", "notes", "followups"] as const;
  if (contactTables.some((key) => snapshot[key].some((row) => !people.has(row.contact_id))) ||
      snapshot.relationships.some((row) => !people.has(row.person_id) || !people.has(row.related_person_id)) ||
      snapshot.merges.some((row) => !people.has(row.keeper_contact_id))) {
    throw new Error("A People Records snapshot refers to a missing or out-of-location contact.");
  }
  if (snapshot.values.some((row) => !fields.has(row.field_id)) ||
      snapshot.relationships.some((row) => row.relationship_type_id !== null && !types.has(row.relationship_type_id)) ||
      snapshot.householdMembers.some((row) => !households.has(row.household_id))) {
    throw new Error("A People Records snapshot refers to a missing field, relationship type or household.");
  }
  if (snapshot.views.some((row) => !members.has(row.user_id)) || snapshot.followups.some((row) => !members.has(row.owner_user_id))) throw new Error(inactiveOwner);
  for (const file of snapshot.attachments) {
    if (typeof file.file_size !== "number" || !Number.isInteger(file.file_size) || file.file_size < 1 || file.file_size > maxAttachmentBytes ||
        typeof file.managers_only !== "boolean" || typeof file.is_portrait !== "boolean" ||
        typeof file.file_data !== "string" || file.file_data.length !== Math.ceil(file.file_size / 3) * 4) {
      throw new Error("A People Records attachment has invalid binary or access metadata.");
    }
    const bytes = Buffer.from(file.file_data, "base64");
    if (bytes.length !== file.file_size || bytes.toString("base64") !== file.file_data || (file.is_portrait && !isPortraitPng(bytes))) {
      throw new Error("A People Records attachment or portrait is damaged.");
    }
  }
}

async function collect(client: Pick<PoolClient, "query">, departmentId: string): Promise<CurrentSnapshot> {
  const snapshot = {
    version: peopleMfaPolicyPayloadVersion, sourceDepartmentId: departmentId,
    personMfaPolicies: await loadPersonMfaPolicies(client, departmentId),
    websitePeopleImport: await loadWebsitePeopleImport(client, departmentId),
    websitePeoplePublication: await loadWebsitePeoplePublication(client, departmentId),
    websitePeoplePortraits: await loadWebsitePeoplePortraits(client, departmentId),
    websitePeopleTags: await loadWebsitePeopleTags(client, departmentId),
    websitePeopleSections: await loadWebsitePeopleSections(client, departmentId),
    websitePeopleContact: await loadWebsitePeopleContact(client, departmentId),
  } as CurrentSnapshot;
  for (const key of keys) {
    const table = tables[key];
    const columns = table.columns.split(" ").map((column) => {
      if (key === "consents" && (column === "captured_at" || column === "created_at")) {
        return `${websitePeoplePublicationTimestampSql("item." + column)} AS ${column}`;
      }
      if (dateColumns.has(column)) return `to_char(item.${column},'YYYY-MM-DD') AS ${column}`;
      if (column === "file_data") return "replace(encode(item.file_data,'base64'),chr(10),'') AS file_data";
      return `item.${column}`;
    }).join(",");
    const order = table.key.split(",").map((column) => `item.${column}`).join(",");
    snapshot[key] = (await client.query(`SELECT ${columns} FROM ${table.name} item WHERE item.department_id=$1 ORDER BY ${order}`, [departmentId])).rows;
  }
  return snapshot;
}

function mappedRow(row: Row, context: ReplicationRestoreContext) {
  return Object.fromEntries(Object.entries(row).map(([column, value]) => [
    column, userColumns.has(column) && value != null ? context.userIdMap.get(String(value)) ?? null : value,
  ]));
}

async function insert(client: PoolClient, departmentId: string, key: Table, rows: Row[], context: ReplicationRestoreContext) {
  const table = tables[key];
  const columns = table.columns.split(" ");
  columns.unshift("department_id");
  const sql = `INSERT INTO ${table.name}(${columns.join(",")}) VALUES(${columns.map((_, index) => "$" + (index + 1)).join(",")})`;
  for (const source of rows) {
    const row = { ...mappedRow(key === "notes" ? peopleNoteWithDefaultVisibility(source) : source, context), department_id: departmentId };
    const result = await client.query(sql, columns.map((column) => {
      const value = (row as Row)[column];
      if (column === "file_data") return Buffer.from(String(value), "base64");
      return jsonColumns.has(column) && value != null ? JSON.stringify(value) : value;
    }));
    if (result.rowCount !== 1) throw new Error("A People Records snapshot record could not be restored.");
  }
}

function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
}

function normalizeConsentTimeForComparison(value: unknown) {
  const iso = value instanceof Date ? value.toISOString() : value;
  return typeof iso === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(iso)
    ? iso.slice(0, -1) + "000Z" : iso;
}

export function registerPeopleRecordsReplication(context: ModuleServerContext) {
  const { pool, isDatabaseReady } = context;
  context.replication.register({
    schemaVersion: peopleMfaPolicyAdapterVersion,
    async requiresSnapshot(departmentId) {
      if (!pool || !isDatabaseReady()) return false;
      return Boolean((await readiness(pool, departmentId)).recordCount);
    },
    async inspect(departmentId) {
      if (!pool || !isDatabaseReady()) return { ready: false, blockers: ["The People Records database is unavailable."], recordCount: 0 };
      const status = await readiness(pool, departmentId);
      return { ready: status.blockers.length === 0, ...status };
    },
    async exportSnapshot(client, departmentId) {
      const { blockers } = await readiness(client, departmentId);
      if (blockers.length) throw new Error(blockers.join(" "));
      const snapshot = await collect(client, departmentId);
      await checkPeopleNoteScope(client, departmentId, snapshot.notes);
      await protectExistingPersonMfaPolicies(client, departmentId, snapshot.personMfaPolicies);
      await checkWebsitePeopleImportScope(client, departmentId, snapshot.websitePeopleImport);
      await checkWebsitePeoplePublicationScope(client, departmentId, snapshot.websitePeoplePublication);
      await checkWebsitePeopleTagScope(client, departmentId, snapshot.websitePeopleTags);
      await checkWebsitePeopleSectionScope(client, departmentId, snapshot.websitePeopleSections, snapshot.websitePeoplePublication, snapshot.websitePeopleTags);
      if (Buffer.byteLength(JSON.stringify(snapshot)) > maxSnapshotBytes) throw new Error(overLimit);
      return readSnapshot(snapshot);
    },
    prepareSnapshotForPeer: async (input, seal) => {
      const plain = Buffer.from(JSON.stringify(readSnapshot(input)), "utf8");
      if (plain.length > maxSnapshotBytes) throw new Error(overLimit);
      const key = randomBytes(32), iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(envelopeContext);
      const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
      return { version: 1, sealedKey: seal(key.toString("base64")), iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"), ciphertext: encrypted.toString("base64") };
    },
    restoreSnapshotFromPeer: async (input, open) => {
      if (!record(input) || input.version !== 1 || typeof input.sealedKey !== "string" || input.sealedKey.length > 65536 ||
          typeof input.iv !== "string" || input.iv.length !== 16 || typeof input.tag !== "string" || input.tag.length !== 24 ||
          typeof input.ciphertext !== "string" || input.ciphertext.length > Math.ceil(maxSnapshotBytes / 3) * 4) {
        throw new Error("The People Records snapshot must be protected for this standby.");
      }
      const key = Buffer.from(open(input.sealedKey), "base64");
      if (key.length !== 32) throw new Error("The People Records snapshot key is invalid.");
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(input.iv, "base64"));
      decipher.setAAD(envelopeContext);
      decipher.setAuthTag(Buffer.from(input.tag, "base64"));
      const plain = Buffer.concat([decipher.update(Buffer.from(input.ciphertext, "base64")), decipher.final()]);
      if (plain.length > maxSnapshotBytes) throw new Error(overLimit);
      return readSnapshot(JSON.parse(plain.toString("utf8")));
    },
    restoreDependencies: {
      moduleIds: ["core-site", "community"],
      validate(input, dependencies) {
        assertDependencies(readSnapshot(input), dependencies.get("core-site"), dependencies.get("community"));
      },
    },
    async validateRestoreTarget(client, departmentId, input, context) {
      if (input === undefined) {
        if ((await readiness(client, departmentId)).recordCount) throw new Error("The incoming standby snapshot omits existing People Records data.");
        return;
      }
      const snapshot = readSnapshot(input);
      await protectPeopleNoteVisibility(client, departmentId, snapshot.version);
      await checkPeopleNoteScope(client, departmentId, snapshot.notes);
      await protectExistingPersonMfaPolicies(client, departmentId, personPolicies(snapshot), incomingMfaContacts(snapshot, context?.snapshots?.get("core-site")));
      if (snapshot.version < websitePeopleContactPayloadVersion) await protectWebsitePeopleContact(client, departmentId);
      if (snapshot.version === 1) await protectWebsitePeopleImport(client, departmentId);
      else await checkWebsitePeopleImportScope(client, departmentId, snapshot.websitePeopleImport);
      if (snapshot.version === 1 || snapshot.version === websitePeoplePayloadVersion) await protectWebsitePeoplePublication(client, departmentId);
      else await checkWebsitePeoplePublicationScope(client, departmentId, snapshot.websitePeoplePublication);
      if (snapshot.version < websitePeoplePortraitPayloadVersion) await protectWebsitePeoplePortraits(client, departmentId);
      if (snapshot.version === websitePeopleTagsPayloadVersion || (snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))) {
        await checkWebsitePeopleTagScope(client, departmentId, snapshot.websitePeopleTags);
      } else await protectWebsitePeopleTags(client, departmentId);
      if ((snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))) {
        await checkWebsitePeopleSectionScope(client, departmentId, snapshot.websitePeopleSections, snapshot.websitePeoplePublication, snapshot.websitePeopleTags);
      } else await protectWebsitePeopleSections(client, departmentId);
    },
    async prepareRestore(client, departmentId, input, context) {
      if (input === undefined) return;
      const snapshot = readSnapshot(input);
      await protectPeopleNoteVisibility(client, departmentId, snapshot.version);
      await checkPeopleNoteScope(client, departmentId, snapshot.notes);
      await protectExistingPersonMfaPolicies(client, departmentId, personPolicies(snapshot), incomingMfaContacts(snapshot, context?.snapshots?.get("core-site")));
      await clearPersonMfaPolicies(client, departmentId);
      if (snapshot.version < websitePeopleContactPayloadVersion) await protectWebsitePeopleContact(client, departmentId);
      if (snapshot.version === 1) await protectWebsitePeopleImport(client, departmentId);
      if (snapshot.version < websitePeoplePortraitPayloadVersion) await protectWebsitePeoplePortraits(client, departmentId);
      if (snapshot.version < websitePeopleTagsPayloadVersion) await protectWebsitePeopleTags(client, departmentId);
      if (snapshot.version !== websitePeopleSectionsPayloadVersion && snapshot.version < websitePeopleContactPayloadVersion) await protectWebsitePeopleSections(client, departmentId);
      if (snapshot.version === 1 || snapshot.version === websitePeoplePayloadVersion) await protectWebsitePeoplePublication(client, departmentId);
      if ((snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))) await clearWebsitePeopleSections(client, departmentId);
      if (snapshot.version >= websitePeoplePublicationPayloadVersion) await clearWebsitePeoplePublication(client, departmentId);
      if (snapshot.version !== 1) await clearWebsitePeopleImport(client, departmentId);
      // Delete children before the owning lookup tables and before Core contacts.
      for (const key of [...keys].reverse()) {
        await client.query(`DELETE FROM ${tables[key].name} WHERE department_id=$1`, [departmentId]);
      }
    },
    async restoreSnapshot(client, departmentId, input, restoreContext) {
      const snapshot = readSnapshot(input);
      await protectPeopleNoteVisibility(client, departmentId, snapshot.version);
      await checkPeopleNoteScope(client, departmentId, snapshot.notes);
      await protectExistingPersonMfaPolicies(client, departmentId, personPolicies(snapshot));
      const owners = [...new Set([...snapshot.views.map((row) => row.user_id), ...snapshot.followups.map((row) => row.owner_user_id)])];
      const mappedOwners = owners.map((id) => restoreContext.userIdMap.get(String(id)));
      if (mappedOwners.some((id) => !id) || new Set(mappedOwners).size !== owners.length) throw new Error(inactiveOwner);
      const memberships = await client.query("SELECT user_id FROM department_memberships WHERE department_id=$1 AND user_id=ANY($2::uuid[])", [departmentId, mappedOwners]);
      if (memberships.rows.length !== owners.length) throw new Error(inactiveOwner);
      for (const key of keys) await insert(client, departmentId, key, snapshot[key], restoreContext);
      await clearPersonMfaPolicies(client, departmentId);
      await restorePersonMfaPolicies(client, departmentId, personPolicies(snapshot) ?? []);
      let websiteRecords = 0;
      if (snapshot.version !== 1) {
        await checkWebsitePeopleImportScope(client, departmentId, snapshot.websitePeopleImport);
        await insertWebsitePeopleImport(client, departmentId, snapshot.websitePeopleImport);
        websiteRecords = Number(Boolean(snapshot.websitePeopleImport.settings)) + snapshot.websitePeopleImport.drafts.length;
      }
      if (snapshot.version === websitePeoplePublicationPayloadVersion || snapshot.version === websitePeoplePortraitPayloadVersion
        || snapshot.version === websitePeopleTagsPayloadVersion || (snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))) {
        await checkWebsitePeoplePublicationScope(client, departmentId, snapshot.websitePeoplePublication);
        await insertWebsitePeoplePublication(client, departmentId, snapshot.websitePeoplePublication);
        websiteRecords += Number(Boolean(snapshot.websitePeoplePublication.settings)) + snapshot.websitePeoplePublication.cards.length;
      }
      if (snapshot.version === websitePeoplePortraitPayloadVersion || snapshot.version === websitePeopleTagsPayloadVersion
        || (snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))) {
        await insertWebsitePeoplePortraits(client, departmentId, snapshot.websitePeoplePortraits);
        websiteRecords += snapshot.websitePeoplePortraits.portraits.length;
      }
      if (snapshot.version === websitePeopleTagsPayloadVersion || (snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))) {
        await insertWebsitePeopleTags(client, departmentId, snapshot.websitePeopleTags);
        websiteRecords += snapshot.websitePeopleTags.tags.length + snapshot.websitePeopleTags.assignments.length;
      }
      if ((snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))) {
        await checkWebsitePeopleSectionScope(client, departmentId, snapshot.websitePeopleSections, snapshot.websitePeoplePublication, snapshot.websitePeopleTags);
        await insertWebsitePeopleSections(client, departmentId, snapshot.websitePeopleSections);
        websiteRecords += snapshot.websitePeopleSections.length;
      }
      if (hasWebsitePeopleContact(snapshot)) await insertWebsitePeopleContact(client, departmentId, snapshot.websitePeopleContact);
      return { recordCount: keys.reduce((sum, key) => sum + snapshot[key].length, websiteRecords) + (personPolicies(snapshot)?.length ?? 0) };
    },
    async verifySnapshot(client, departmentId, input, restoreContext) {
      const snapshot = readSnapshot(input);
      const actual = await collect(client, departmentId);
      const expectedPolicies = [...(personPolicies(snapshot) ?? [])].sort((a,b) => a.contact_id.localeCompare(b.contact_id));
      if (JSON.stringify(canonical(expectedPolicies)) !== JSON.stringify(canonical(actual.personMfaPolicies))) {
        return { ready: false, blockers: ["People Records person MFA policies differ from the signed snapshot."] };
      }
      for (const key of keys) {
        const sourceRows = key === "notes" ? snapshot.notes.map(peopleNoteWithDefaultVisibility) : snapshot[key];
        const rows = restoreContext ? sourceRows.map((row) => mappedRow(row, restoreContext)) : sourceRows;
        const signature = (items: Row[]) => items.map((row) => JSON.stringify(canonical(key === "consents" ? {
          ...row, captured_at: normalizeConsentTimeForComparison(row.captured_at), created_at: normalizeConsentTimeForComparison(row.created_at),
        } : row))).sort();
        if (JSON.stringify(signature(rows)) !== JSON.stringify(signature(actual[key]))) {
          return { ready: false, blockers: [`People Records ${key} differs from the signed snapshot.`] };
        }
      }
      const website = snapshot.version !== 1 ? snapshot.websitePeopleImport : { settings: null, drafts: [] };
      const remapped = {
        settings: website.settings && { ...website.settings, department_id: departmentId },
        drafts: website.drafts.map(row => ({ ...row, department_id: departmentId })).sort((left, right) => left.contact_id.localeCompare(right.contact_id)),
      };
      if (JSON.stringify(canonical(remapped)) !== JSON.stringify(canonical(actual.websitePeopleImport))) {
        return { ready: false, blockers: ["Website People import differs from the signed snapshot."] };
      }
      const publication = snapshot.version === websitePeoplePublicationPayloadVersion || snapshot.version === websitePeoplePortraitPayloadVersion
        || snapshot.version === websitePeopleTagsPayloadVersion || (snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))
        ? snapshot.websitePeoplePublication : { settings: null, cards: [] };
      const publicationRemapped = {
        settings: publication.settings && { ...publication.settings, department_id: departmentId },
        cards: publication.cards.map(row => ({ ...row, department_id: departmentId })).sort((left, right) => left.id.localeCompare(right.id)),
      };
      if (JSON.stringify(canonical(publicationRemapped)) !== JSON.stringify(canonical(actual.websitePeoplePublication))) {
        return { ready: false, blockers: ["Website People publication differs from the signed snapshot."] };
      }
      const portraits = snapshot.version === websitePeoplePortraitPayloadVersion || snapshot.version === websitePeopleTagsPayloadVersion
        || (snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))
        ? snapshot.websitePeoplePortraits : { showPortraits: false, portraits: [] };
      const portraitsRemapped = {
        showPortraits: portraits.showPortraits,
        portraits: portraits.portraits.map(row => ({ ...row, department_id: departmentId })).sort((left, right) => left.card_id.localeCompare(right.card_id)),
      };
      if (JSON.stringify(canonical(portraitsRemapped)) !== JSON.stringify(canonical(actual.websitePeoplePortraits))) {
        return { ready: false, blockers: ["Website People portraits differ from the signed snapshot."] };
      }
      const tags = snapshot.version === websitePeopleTagsPayloadVersion || (snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot))
        ? snapshot.websitePeopleTags : { visitorTagIds: [], contentTagIds: [], tags: [], assignments: [] };
      const tagsRemapped = {
        visitorTagIds: tags.visitorTagIds, contentTagIds: tags.contentTagIds,
        tags: tags.tags.map(row => ({ ...row, department_id: departmentId })).sort((left, right) => left.id.localeCompare(right.id)),
        assignments: tags.assignments.map(row => ({ ...row, department_id: departmentId })).sort((left, right) =>
          left.card_id.localeCompare(right.card_id) || left.tag_id.localeCompare(right.tag_id)),
      };
      if (JSON.stringify(canonical(tagsRemapped)) !== JSON.stringify(canonical(actual.websitePeopleTags))) {
        return { ready: false, blockers: ["Website People tags differ from the signed snapshot."] };
      }
      const sections = (snapshot.version === websitePeopleSectionsPayloadVersion || hasWebsitePeopleContact(snapshot)) ? snapshot.websitePeopleSections : [];
      const sectionsRemapped = sections.map(row => ({ ...row, department_id: departmentId })).sort((left, right) => left.id.localeCompare(right.id));
      if (JSON.stringify(canonical(sectionsRemapped)) !== JSON.stringify(canonical(actual.websitePeopleSections))) {
        return { ready: false, blockers: ["Website People sections differ from the signed snapshot."] };
      }
      const contact = hasWebsitePeopleContact(snapshot) ? snapshot.websitePeopleContact : { showContact: false, hiddenSectionIds: [] };
      if (JSON.stringify(canonical(contact)) !== JSON.stringify(canonical(actual.websitePeopleContact))) {
        return { ready: false, blockers: ["Website People contact settings differ from the signed snapshot."] };
      }
      return { ready: true, blockers: [] };
    },
  });
}

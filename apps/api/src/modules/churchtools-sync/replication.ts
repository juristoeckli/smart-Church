import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { arrangementAttachmentTable, arrangementProjectionFormats, lockArrangementAttachmentStorage, validateArrangementAttachmentSnapshot,
  type ArrangementAttachmentSnapshotVersion } from "./arrangement-attachment-data.js";
import { churchToolsEventStaffingMappingsTable, churchToolsStaffingServiceRef, lockChurchToolsEventStaffingMappings } from "./event-staffing-role-mappings.js";

type Column = { table_name: string; column_name: string; data_type: string; ordinal_position: number };
type Table = { name: string; columns: Column[]; binaryColumns: string[] };
type SnapshotTable = { name: string; columns: string[]; binaryColumns: string[]; rows: Array<Record<string, unknown>> };
const staffingSnapshotVersion = 5 as const;
type SnapshotVersion = ArrangementAttachmentSnapshotVersion | typeof staffingSnapshotVersion;
type Snapshot = { version: SnapshotVersion; tables: SnapshotTable[] };
const projections = Object.values(arrangementProjectionFormats);
const supportedVersions: readonly SnapshotVersion[] = [1, ...projections.map(projection => projection.snapshotVersion), staffingSnapshotVersion];

function attachmentSnapshotVersion(columns: readonly string[] = []): ArrangementAttachmentSnapshotVersion {
  let version: ArrangementAttachmentSnapshotVersion = 1;
  for (const projection of projections) {
    if (projection.snapshotVersion > version && columns.includes(projection.column)) version = projection.snapshotVersion;
  }
  return version;
}
const maxSnapshotBytes = 200 * 1024 * 1024;

function q(identifier: string) {
  if (!/^[a-z][a-z0-9_]*$/.test(identifier)) throw new Error("The sync module returned an unsafe SQL identifier.");
  return `"${identifier}"`;
}

function cryptoKey(purpose: "churchtools" | "elvanto") {
  const source = process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY?.trim() || process.env.DATABASE_URL?.trim() || "";
  return source ? scryptSync(source, `smart-church/${purpose === "churchtools" ? "churchtools-sync" : "elvanto-sync"}/v1`, 32) : null;
}

function decrypt(value: string, purpose: "churchtools" | "elvanto"): string {
  const key = cryptoKey(purpose);
  if (!key) throw new Error("The local integration credential encryption key is unavailable.");
  const [version, iv, tag, data] = value.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("A saved integration credential has an unsupported encryption format.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

function encrypt(value: string, purpose: "churchtools" | "elvanto") {
  const key = cryptoKey(purpose);
  if (!key) throw new Error("Configure the local integration credential encryption key before restoring credentials.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

function credentialPurpose(column: string): "churchtools" | "elvanto" | null {
  if (column === "encrypted_login_token" || column === "encrypted_snapshot" || column === "encrypted_custom_snapshot") return "churchtools";
  if (column === "encrypted_api_key" || column === "encrypted_payload") return "elvanto";
  return null;
}

function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Buffer.isBuffer(value)) return JSON.stringify(value.toString("base64"));
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value as Record<string, unknown>).sort().map((key) => JSON.stringify(key) + ":" + canonical((value as Record<string, unknown>)[key])).join(",") + "}";
  return JSON.stringify(value);
}

async function discoverTables(client: Pick<PoolClient, "query">): Promise<Table[]> {
  const result = await client.query<Column>(`SELECT table_name,column_name,data_type,ordinal_position FROM information_schema.columns
    WHERE table_schema='public' AND (table_name IN ('churchtools_sync_settings','churchtools_service_event_provenance','churchtools_event_recorded_facts','churchtools_event_attachment_copies','churchtools_event_staffing_role_mappings') OR left(table_name,22)='churchtools_migration_')
    ORDER BY table_name,ordinal_position`);
  const byName = new Map<string, Column[]>();
  for (const column of result.rows) byName.set(column.table_name, [...(byName.get(column.table_name) ?? []), column]);
  return [...byName].map(([name, columns]) => ({ name, columns, binaryColumns: columns.filter((column) => column.data_type === "bytea").map((column) => column.column_name) }));
}

async function orderedTables(client: Pick<PoolClient, "query">, tables: Table[]) {
  const names = new Set(tables.map((table) => table.name));
  const refs = await client.query<{ child: string; parent: string }>(`SELECT child.relname AS child,parent.relname AS parent FROM pg_constraint fk
    JOIN pg_class child ON child.oid=fk.conrelid JOIN pg_namespace ns ON ns.oid=child.relnamespace
    JOIN pg_class parent ON parent.oid=fk.confrelid WHERE fk.contype='f' AND ns.nspname='public'`);
  const dependencies = new Map([...names].map((name) => [name, new Set<string>()]));
  for (const ref of refs.rows) if (names.has(ref.child) && names.has(ref.parent) && ref.child !== ref.parent) dependencies.get(ref.child)!.add(ref.parent);
  const order: string[] = [];
  const pending = new Set(names);
  while (pending.size) {
    const ready = [...pending].filter((name) => [...dependencies.get(name)!].every((parent) => !pending.has(parent))).sort();
    if (!ready.length) throw new Error("The integration tables have cyclic foreign keys; safe replication is unavailable.");
    for (const name of ready) { order.push(name); pending.delete(name); }
  }
  return order;
}

async function collect(client: PoolClient, departmentId: string): Promise<Snapshot> {
  const tables = await discoverTables(client);
  const snapshots: SnapshotTable[] = [];
  for (const name of await orderedTables(client, tables)) {
    const table = tables.find((item) => item.name === name)!;
    const columns = table.columns.map((column) => column.column_name);
    const selection = columns.map((column) => {
      if (table.binaryColumns.includes(column)) return `encode(${q(column)},'base64') AS ${q(column)}`;
      if (name === churchToolsEventStaffingMappingsTable && column === "updated_at") {
        return `to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at`;
      }
      return q(column);
    });
    const result = await client.query(`SELECT ${selection.join(",")} FROM ${q(name)} WHERE department_id=$1`, [departmentId]);
    const rows = result.rows as Array<Record<string, unknown>>;
    rows.sort((left, right) => canonical(left).localeCompare(canonical(right)));
    snapshots.push({ name, columns, binaryColumns: table.binaryColumns, rows });
  }
  return { version: integrationSnapshotVersion(tables), tables: snapshots };
}

function withDefaultProjectionSelections(snapshot: Snapshot, localVersion: SnapshotVersion): Snapshot {
  const newColumns = projections.filter(projection => projection.snapshotVersion > snapshot.version && projection.snapshotVersion <= localVersion)
    .map(projection => projection.column);
  if (!newColumns.length) return snapshot;
  const files = snapshot.tables.find(table => table.name === arrangementAttachmentTable);
  if (!files) return snapshot;
  if (!Array.isArray(files.columns) || !Array.isArray(files.rows)
    || newColumns.some(column => files.columns.includes(column) || files.rows.some(row => !row || Object.hasOwn(row, column)))) {
    throw new Error("An older ChurchTools snapshot unexpectedly contains a newer projection selection.");
  }
  const defaults = Object.fromEntries(newColumns.map(column => [column, false]));
  return { ...snapshot, tables: snapshot.tables.map(table => table === files ? {
    ...table, columns: [...table.columns, ...newColumns],
    rows: table.rows.map(row => ({ ...row, ...defaults })),
  } : table) };
}

function integrationSnapshotVersion(tables: readonly Table[]): SnapshotVersion {
  return tables.some(table => table.name === churchToolsEventStaffingMappingsTable) ? staffingSnapshotVersion
    : attachmentSnapshotVersion(tables.find(table => table.name === arrangementAttachmentTable)?.columns.map(column => column.column_name));
}

function projectionVersion(version: SnapshotVersion): ArrangementAttachmentSnapshotVersion {
  return version === staffingSnapshotVersion ? arrangementProjectionFormats.propresenter6.snapshotVersion : version;
}

function withDefaultStaffingMappings(snapshot: Snapshot, local: Table | undefined): Snapshot {
  if (snapshot.version === staffingSnapshotVersion || !local) return snapshot;
  return { ...snapshot, tables: [...snapshot.tables, { name: local.name, columns: local.columns.map(column => column.column_name),
    binaryColumns: local.binaryColumns, rows: [] }] };
}

function validateStaffingMappings(rows: unknown, sourceLocation?: string, sourceRoleIds?: ReadonlySet<unknown>) {
  if (!Array.isArray(rows) || rows.length > 100_000) throw new Error("The ChurchTools staffing mapping snapshot is invalid.");
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const keys = new Set<string>();
  for (const row of rows) {
    const { department_id, instance_url, source_service_id, source_service_ref, staffing_role_id, updated_at } = row ?? {};
    let validInstance = false;
    if (typeof instance_url === "string" && instance_url.length <= 255) try {
      const url = new URL(instance_url);
      validInstance = url.protocol === "https:" && (url.hostname === "church.tools" || url.hostname.endsWith(".church.tools"))
        && !url.username && !url.password && !url.search && !url.hash && instance_url === url.toString().replace(/\/+$/, "");
    } catch { /* Invalid provider URL. */ }
    const expectedRef = typeof source_service_id === "string" && validInstance ? churchToolsStaffingServiceRef(instance_url, source_service_id) : null;
    const key = JSON.stringify([instance_url, source_service_id]);
    if (!row || typeof row !== "object" || Object.keys(row).length !== 6 || keys.has(key) || !expectedRef || expectedRef !== source_service_ref
      || typeof department_id !== "string" || !uuid.test(department_id) || (sourceLocation && department_id !== sourceLocation)
      || typeof staffing_role_id !== "string" || !uuid.test(staffing_role_id) || (sourceRoleIds && !sourceRoleIds.has(staffing_role_id))
      || (typeof updated_at !== "string" && !(updated_at instanceof Date)) || !Number.isFinite(new Date(updated_at).getTime())) {
      throw new Error("The ChurchTools staffing mapping snapshot contains an invalid provider, role or location reference.");
    }
    keys.add(key);
  }
}

async function staffingMappingsPresent(db: Pick<PoolClient, "query">) {
  return Boolean((await db.query<{ present: boolean }>("SELECT to_regclass($1) IS NOT NULL AS present", ["public." + churchToolsEventStaffingMappingsTable])).rows[0]?.present);
}

async function protectExistingStaffingMappings(client: PoolClient, departmentId: string, snapshot: Snapshot | undefined, present: boolean) {
  if (present) await lockChurchToolsEventStaffingMappings(client, departmentId);
  const table = Array.isArray(snapshot?.tables) ? snapshot.tables.find(entry => entry?.name === churchToolsEventStaffingMappingsTable) : undefined;
  if (snapshot?.version === staffingSnapshotVersion) {
    if (!table || !present) throw new Error("The ChurchTools snapshot staffing mappings table is missing or unsupported.");
    validateStaffingMappings(table.rows);
    return;
  }
  if (table) throw new Error("An older ChurchTools snapshot contains unexpected staffing mappings.");
  if (present && (await client.query(`SELECT 1 FROM ${churchToolsEventStaffingMappingsTable} WHERE department_id=$1 LIMIT 1`, [departmentId])).rowCount) {
    throw new Error("The snapshot omits the configured ChurchTools staffing mappings for this location.");
  }
}

async function inspect(client: PoolClient, departmentId: string) {
  const tables = await discoverTables(client);
  const blockers: string[] = [];
  if (!tables.some((table) => table.name === "churchtools_sync_settings")) blockers.push("ChurchTools settings storage has not been initialized.");
  const unscoped = tables.filter((table) => !table.columns.some((column) => column.column_name === "department_id"));
  if (unscoped.length) blockers.push("Integration tables are not location-scoped: " + unscoped.map((table) => table.name).join(", ") + ".");
  let records = 0;
  let bytes = 0;
  for (const table of tables) {
    if (!table.columns.some((column) => column.column_name === "department_id")) continue;
    const result = await client.query<{ count: string; bytes: string }>(`SELECT count(*)::text AS count,COALESCE(sum(pg_column_size(row_data)),0)::text AS bytes FROM (SELECT row_data FROM (SELECT t AS row_data FROM ${q(table.name)} t WHERE department_id=$1) scoped) sized`, [departmentId]);
    records += Number(result.rows[0].count);
    bytes += Number(result.rows[0].bytes);
  }
  if (bytes > maxSnapshotBytes) blockers.push("Integration settings and imported records exceed the 200 MiB snapshot limit.");
  for (const table of tables) {
    for (const column of table.columns.filter((item) => credentialPurpose(item.column_name))) {
      const rows = await client.query<{ value: string }>(`SELECT ${q(column.column_name)} AS value FROM ${q(table.name)} WHERE department_id=$1 AND ${q(column.column_name)} IS NOT NULL AND ${q(column.column_name)}<>''`, [departmentId]);
      const purpose = credentialPurpose(column.column_name)!;
      if (rows.rowCount && !cryptoKey(purpose)) {
        blockers.push("The local integration credential encryption key is unavailable; configure it before replicating saved credentials.");
        continue;
      }
      for (const row of rows.rows) {
        try { decrypt(row.value, purpose); }
        catch (error) { blockers.push(error instanceof Error ? error.message : "A saved integration credential cannot be decrypted."); break; }
      }
    }
  }
  return { tables, blockers, records, bytes };
}

async function protectExistingProjectionSelections(client: Pick<PoolClient, "query">, departmentId: string,
  incomingVersion: ArrangementAttachmentSnapshotVersion | undefined, localVersion: ArrangementAttachmentSnapshotVersion) {
  await lockArrangementAttachmentStorage(client, departmentId);
  if (incomingVersion === undefined) {
    const protectedFiles = await client.query(
      `SELECT 1 FROM ${arrangementAttachmentTable} WHERE department_id=$1 AND file_data IS NOT NULL LIMIT 1`, [departmentId],
    );
    if (protectedFiles.rowCount) throw new Error("The snapshot omits protected ChurchTools arrangement files for this location.");
    return;
  }
  for (const projection of projections) {
    if (projection.snapshotVersion <= incomingVersion || projection.snapshotVersion > localVersion) continue;
    const protectedChoice = await client.query(
      `SELECT 1 FROM ${arrangementAttachmentTable} WHERE department_id=$1 AND ${q(projection.column)} LIMIT 1`, [departmentId],
    );
    if (protectedChoice.rowCount) throw new Error("The older ChurchTools snapshot omits this location's " + projection.label + " selections.");
  }
  for (const projection of projections) {
    if (!projection.protectCopies || projection.snapshotVersion <= incomingVersion || projection.snapshotVersion > localVersion) continue;
    const activePresentations = await client.query(
      `SELECT 1 FROM ${arrangementAttachmentTable}
        WHERE department_id=$1 AND file_data IS NOT NULL AND lower(name) LIKE $2 LIMIT 1`, [departmentId, "%." + projection.extension],
    );
    if (activePresentations.rowCount) throw new Error("The older ChurchTools snapshot omits protected " + projection.label + " files for this location.");
  }
}

export function registerChurchToolsSyncReplication(context: ModuleServerContext) {
  const { pool, isDatabaseReady } = context;
  context.replication.register({
    schemaVersion: "2",
    getSchemaVersion: async () => {
      if (!pool || !isDatabaseReady()) return "2:unavailable";
      const tables = await discoverTables(pool);
      // Additive selections are carried by the payload version. Keep the
      // negotiation hash so an upgraded standby can receive older payloads.
      const shape = tables.filter(table => table.name !== churchToolsEventStaffingMappingsTable).map(table => [table.name, table.columns
        .filter(column => table.name !== arrangementAttachmentTable || !projections.some(projection => projection.column === column.column_name))
        .map(column => [column.column_name, column.data_type])]);
      return `2:${createHash("sha256").update(JSON.stringify(shape)).digest("hex")}`;
    },
    requiresSnapshot: async departmentId => {
      if (!pool || !isDatabaseReady()) return false;
      if (await staffingMappingsPresent(pool) && (await pool.query(`SELECT 1 FROM ${churchToolsEventStaffingMappingsTable} WHERE department_id=$1 LIMIT 1`, [departmentId])).rowCount) return true;
      const present = await pool.query<{ present: boolean }>("SELECT to_regclass($1) IS NOT NULL AS present", ["public." + arrangementAttachmentTable]);
      return Boolean(present.rows[0]?.present && (await pool.query(
        `SELECT 1 FROM ${arrangementAttachmentTable} WHERE department_id=$1 AND file_data IS NOT NULL LIMIT 1`, [departmentId],
      )).rowCount);
    },
    restoreDependencies: {
      moduleIds: ["core-site"],
      async validate(input, dependencies) {
        const snapshot = input as Snapshot;
        if (snapshot?.version !== staffingSnapshotVersion || !Array.isArray(snapshot.tables)) return;
        const mapped = snapshot.tables.find(table => table?.name === churchToolsEventStaffingMappingsTable);
        const core = dependencies.get("core-site") as { sourceDepartmentId?: string; tables?: { service_staffing_roles?: Array<Record<string, unknown>> } } | undefined;
        if (!mapped || !core?.sourceDepartmentId) throw new Error("The ChurchTools staffing mapping snapshot requires its source location data.");
        const roleIds = new Set((core.tables?.service_staffing_roles ?? [])
          .filter(role => role?.department_id === core.sourceDepartmentId).map(role => role.id));
        validateStaffingMappings(mapped.rows, core.sourceDepartmentId, roleIds);
      },
    },
    validateRestoreTarget: async (client, departmentId, input) => {
      const snapshot = input as Snapshot | undefined;
      await protectExistingStaffingMappings(client, departmentId, snapshot, await staffingMappingsPresent(client));
      const version = snapshot?.version;
      if (version && version >= arrangementProjectionFormats.propresenter6.snapshotVersion) return;
      const tableName = "public." + arrangementAttachmentTable;
      if (!input) {
        const { rows: [table] } = await client.query<{ present: boolean }>("SELECT to_regclass($1) IS NOT NULL AS present", [tableName]);
        if (table?.present) await protectExistingProjectionSelections(client, departmentId, undefined, 1);
        return;
      }
      const { rows } = await client.query<{ name: string }>(`SELECT attname AS name FROM pg_attribute
        WHERE attrelid=to_regclass($1) AND attname=ANY($2::text[]) AND NOT attisdropped`,
      [tableName, projections.map(projection => projection.column)]);
      const localVersion = attachmentSnapshotVersion(rows.map(column => column.name));
      if (version && projectionVersion(version) < localVersion) await protectExistingProjectionSelections(client, departmentId, projectionVersion(version), localVersion);
    },
    inspect: async (departmentId) => {
      if (!pool || !isDatabaseReady()) return { ready: false, blockers: ["Sync integration database is unavailable."], recordCount: 0 };
      try {
        const client = await pool.connect();
        try {
          await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
          const result = await inspect(client, departmentId);
          await client.query("COMMIT");
          return { ready: !result.blockers.length, blockers: result.blockers, recordCount: result.records };
        } catch (error) { await client.query("ROLLBACK"); throw error; }
        finally { client.release(); }
      } catch (error) { return { ready: false, blockers: [error instanceof Error ? error.message.slice(0, 240) : "Integration readiness could not be checked."], recordCount: 0 }; }
    },
    exportSnapshot: (client, departmentId) => collect(client, departmentId),
    prepareSnapshotForPeer: async (input, sealForPeer) => {
      const snapshot = structuredClone(input) as Snapshot & { credentialTransferVersion?: number };
      for (const table of snapshot.tables) for (const row of table.rows) for (const column of Object.keys(row)) {
        const purpose = credentialPurpose(column);
        const value = row[column];
        if (!purpose || typeof value !== "string" || !value) continue;
        row[column] = { sealedCredential: sealForPeer(decrypt(value, purpose)) };
      }
      snapshot.credentialTransferVersion = 1;
      return snapshot;
    },
    restoreSnapshotFromPeer: async (input, openForLocal) => {
      const snapshot = input as Snapshot & { credentialTransferVersion?: number };
      if (snapshot.credentialTransferVersion !== 1) return input;
      const restored = structuredClone(snapshot) as Snapshot & { credentialTransferVersion?: number };
      for (const table of restored.tables) for (const row of table.rows) for (const column of Object.keys(row)) {
        const purpose = credentialPurpose(column);
        const value = row[column];
        if (!purpose) continue;
        if (value && typeof value === "object" && "sealedCredential" in value && typeof value.sealedCredential === "string") row[column] = encrypt(openForLocal(value.sealedCredential), purpose);
        else if (typeof value === "string" && value) throw new Error("A ChurchTools or Elvanto credential was not protected for this standby server.");
      }
      return restored;
    },
    restoreSnapshot: async (client, departmentId, input) => {
      const incomingSnapshot = input as Snapshot;
      if (!incomingSnapshot || !supportedVersions.includes(incomingSnapshot.version) || !Array.isArray(incomingSnapshot.tables) || incomingSnapshot.tables.length > 300) {
        throw new Error("The integration snapshot is invalid or exceeds the supported limits.");
      }
      const localTables = await discoverTables(client);
      const localByName = new Map(localTables.map((table) => [table.name, table]));
      const localVersion = integrationSnapshotVersion(localTables);
      if (incomingSnapshot.version > localVersion) throw new Error("The integration snapshot requires newer ChurchTools storage.");
      const localMappings = localByName.get(churchToolsEventStaffingMappingsTable);
      await protectExistingStaffingMappings(client, departmentId, incomingSnapshot, Boolean(localMappings));
      const snapshot = withDefaultStaffingMappings(withDefaultProjectionSelections(incomingSnapshot, localVersion), localMappings);
      if (new Set(snapshot.tables.map((table) => table.name)).size !== snapshot.tables.length || snapshot.tables.length !== localTables.length) throw new Error("ChurchTools or Elvanto table inventory differs between servers.");
      for (const incoming of snapshot.tables) {
        const local = localByName.get(incoming.name);
        if (!local || JSON.stringify(incoming.columns) !== JSON.stringify(local.columns.map((column) => column.column_name)) || JSON.stringify(incoming.binaryColumns) !== JSON.stringify(local.binaryColumns)) throw new Error(`The integration schema differs for ${incoming.name}.`);
      }
      const arrangementFiles = snapshot.tables.find(table => table.name === arrangementAttachmentTable);
      if (arrangementFiles) validateArrangementAttachmentSnapshot(arrangementFiles.rows, projectionVersion(localVersion), projectionVersion(incomingSnapshot.version));
      if (localVersion > 1) await protectExistingProjectionSelections(client, departmentId, projectionVersion(incomingSnapshot.version), projectionVersion(localVersion));
      const order = await orderedTables(client, localTables);
      for (const name of [...order].reverse()) await client.query(`DELETE FROM ${q(name)} WHERE department_id=$1`, [departmentId]);
      let records = 0;
      for (const name of order) {
        const table = snapshot.tables.find((item) => item.name === name)!;
        for (const row of table.rows) {
          for (const column of table.columns.filter(credentialPurpose)) {
            const value = row[column];
            if (typeof value === "string" && value) {
              const purpose = credentialPurpose(column)!;
              decrypt(value, purpose);
            }
          }
          const values: Record<string, unknown> = { ...row, department_id: departmentId };
          for (const column of table.binaryColumns) if (typeof values[column] === "string") values[column] = Buffer.from(values[column] as string, "base64");
          await client.query(`INSERT INTO ${q(name)}(${table.columns.map(q).join(",")}) VALUES(${table.columns.map((_, index) => "$" + (index + 1)).join(",")})`, table.columns.map((column) => values[column]));
          records += 1;
        }
      }
      return { recordCount: records };
    },
    verifySnapshot: async (client, departmentId, input) => {
      const original = input as Snapshot;
      if (!original || !supportedVersions.includes(original.version) || !Array.isArray(original.tables)) return { ready: false, blockers: ["No supported sync integration snapshot is available."] };
      const actual = await collect(client, departmentId);
      const localMappings = (await discoverTables(client)).find(table => table.name === churchToolsEventStaffingMappingsTable);
      const expected = withDefaultStaffingMappings(withDefaultProjectionSelections(original, actual.version), localMappings);
      if (actual.tables.length !== expected.tables.length) return { ready: false, blockers: ["ChurchTools or Elvanto table inventory changed during restore."] };
      for (let index = 0; index < actual.tables.length; index += 1) {
        const actualTable = actual.tables[index];
        const expectedTable = expected.tables.find((table) => table.name === actualTable.name);
        const expectedRows = expectedTable?.rows.map(row => ({ ...row, department_id: departmentId }))
          .sort((left, right) => canonical(left).localeCompare(canonical(right)));
        if (!expectedTable || canonical(actualTable) !== canonical({ ...expectedTable, rows: expectedRows })) {
          return { ready: false, blockers: [`Integration data verification failed for ${actualTable.name}.`] };
        }
      }
      return { ready: true, blockers: [] };
    },
  });
}

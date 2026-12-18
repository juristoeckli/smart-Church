import { createHash } from "node:crypto";
import type { PoolClient } from "pg";

export const coreConfidentialitySnapshotVersion = 98;
export const coreConfidentialityAdapterVersion = "89";

type Db = Pick<PoolClient, "query">;
type Row = Record<string, unknown>;
type Policy = { enabled: boolean; revision: number; digest: string | null };
type Acceptance = { userId: string; acceptedAt: string };
export type CoreConfidentialitySnapshot = { policy: Policy; acceptances: Acceptance[] };
type LocalPolicy = Policy & { installationId: string };

const invalid = "The core site snapshot has invalid protected confidentiality declaration state.";
const incompatible = "The standby must independently enable confidentiality declaration text identical to the source before restoring this site.";
const mappingError = "A confidentiality declaration acceptance could not be mapped to a personal account in the restored location.";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const digestPattern = /^[0-9a-f]{64}$/;
const maxAcceptances = 100_000;

function object(value: unknown, columns: readonly string[]): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).length !== columns.length || columns.some(column => !Object.hasOwn(value,column))) throw new Error(invalid);
  return value as Row;
}

function acceptedTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) || value.startsWith("0000-")) return false;
  const milliseconds = value.slice(0,23)+"Z";
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) && date.toISOString()===milliseconds;
}

function policy(value: unknown): Policy {
  const row = object(value,["enabled","revision","digest"]);
  if (typeof row.enabled !== "boolean" || typeof row.revision !== "number" || !Number.isInteger(row.revision)
    || row.revision < 0 || row.revision > 2_147_483_647
    || (row.enabled ? row.revision===0 || typeof row.digest!=="string" || !digestPattern.test(row.digest) : row.digest!==null)) throw new Error(invalid);
  return { enabled:row.enabled, revision:row.revision, digest:row.digest as string | null };
}

function opened(value: unknown, open: (envelope:string)=>string): unknown {
  const {sealed} = object(value,["sealed"]);
  if (typeof sealed !== "string" || sealed.length<1 || sealed.length>4096) throw new Error(invalid);
  try {
    const plaintext = open(sealed);
    if (typeof plaintext !== "string" || Buffer.byteLength(plaintext,"utf8") > 1024) throw new Error(invalid);
    return JSON.parse(plaintext);
  } catch { throw new Error(invalid); }
}

/** Validate both local normalized data and peer-sealed transport. No user
 * acceptance may refer to an account outside the source snapshot or a service
 * account. Envelope contents are bound to the source location and policy. */
export function normalizeCoreConfidentiality(value: unknown, sourceDepartmentId: string, accounts: readonly Row[],
  open?: (envelope:string)=>string): CoreConfidentialitySnapshot {
  if (typeof sourceDepartmentId !== "string" || !uuid.test(sourceDepartmentId)) throw new Error(invalid);
  const row = object(value,["policy","acceptances"]);
  let configuration: Policy;
  if (open) {
    const payload = object(opened(row.policy,open),["sourceDepartmentId","policy"]);
    if (payload.sourceDepartmentId!==sourceDepartmentId) throw new Error(invalid);
    configuration = policy(payload.policy);
  } else configuration = policy(row.policy);
  if (!Array.isArray(row.acceptances) || row.acceptances.length>Math.min(accounts.length,maxAcceptances)
    || (!configuration.enabled && row.acceptances.length)) throw new Error(invalid);
  const allowedAccounts = new Set(accounts.flatMap(account => typeof account.id==="string" && uuid.test(account.id)
    && account.is_service_user===false ? [account.id] : []));
  const accepted = new Set<string>();
  const acceptances = row.acceptances.map(input => {
    let value = input;
    if (open) {
      const payload = object(opened(input,open),["sourceDepartmentId","revision","digest","acceptance"]);
      if (payload.sourceDepartmentId!==sourceDepartmentId || payload.revision!==configuration.revision
        || payload.digest!==configuration.digest) throw new Error(invalid);
      value = payload.acceptance;
    }
    const entry = object(value,["userId","acceptedAt"]);
    if (typeof entry.userId!=="string" || !allowedAccounts.has(entry.userId) || accepted.has(entry.userId)
      || !acceptedTimestamp(entry.acceptedAt)) throw new Error(invalid);
    accepted.add(entry.userId);
    return { userId:entry.userId, acceptedAt:entry.acceptedAt };
  }).sort((left,right)=>left.userId.localeCompare(right.userId));
  return { policy:configuration,acceptances };
}

export function protectCoreConfidentiality(snapshot: CoreConfidentialitySnapshot, sourceDepartmentId:string,
  seal:(plaintext:string)=>string) {
  try {
    const protectedValue = (plaintext:unknown) => ({ sealed:seal(JSON.stringify(plaintext)) });
    return {
      policy:protectedValue({sourceDepartmentId,policy:snapshot.policy}),
      acceptances:snapshot.acceptances.map(acceptance=>protectedValue({
        sourceDepartmentId,revision:snapshot.policy.revision,digest:snapshot.policy.digest,acceptance,
      })),
    };
  } catch { throw new Error(invalid); }
}

async function readLocalPolicy(db: Db, departmentId: string, lock = false): Promise<LocalPolicy> {
  // The admin settings route locks the same installation row when it appends
  // a new declaration. Keep it locked through restore so the target wording
  // cannot change while acceptance records are being applied.
  const { rows:[installation] } = await db.query<{id:string}>(
    `SELECT installation.id FROM departments department JOIN installations installation ON installation.id=department.installation_id
     WHERE department.id=$1 AND installation.is_current ${lock?"FOR SHARE OF installation":""}`,[departmentId],
  );
  if (!installation) throw new Error("The target location's installation identity is unavailable.");
  const {rows:[row]} = await db.query<{enabled:boolean;revision:number;text:string}>(
    "SELECT enabled,revision,text FROM installation_confidentiality_versions WHERE installation_id=$1 ORDER BY revision DESC LIMIT 1",[installation.id],
  );
  if (!row) throw new Error("The confidentiality declaration configuration is unavailable.");
  const digest = row.enabled ? createHash("sha256").update(row.text,"utf8").digest("hex") : null;
  return { installationId:installation.id, ...policy({enabled:row.enabled,revision:row.revision,digest}) };
}

export async function collectCoreConfidentiality(db:Db, departmentId:string, accounts:readonly Row[]):Promise<CoreConfidentialitySnapshot> {
  const { installationId,...configuration } = await readLocalPolicy(db,departmentId);
  if (!configuration.enabled) return {policy:configuration,acceptances:[]};
  const accountIds = accounts.filter(account=>account.is_service_user===false).map(account=>String(account.id));
  const {rows} = await db.query<Acceptance>(
    `SELECT acceptance.user_id AS "userId",to_char(acceptance.accepted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "acceptedAt"
     FROM installation_confidentiality_acceptances acceptance JOIN app_users account ON account.id=acceptance.user_id
     WHERE acceptance.installation_id=$1 AND acceptance.revision=$2 AND acceptance.user_id=ANY($3::uuid[])
       AND NOT account.is_service_user AND NOT account.is_demo_account ORDER BY acceptance.user_id`,
    [installationId,configuration.revision,accountIds],
  );
  return normalizeCoreConfidentiality({policy:configuration,acceptances:rows},departmentId,accounts);
}

/** Source rules may never be weakened by a restore. Local terms are not
 * installed from a site snapshot, and a disabled source does not remove a
 * stronger target declaration or any independent acceptance history. */
export async function validateCoreConfidentialityTarget(db:Db, departmentId:string, version:number,
  source:CoreConfidentialitySnapshot|undefined, lock=false):Promise<LocalPolicy> {
  const local = await readLocalPolicy(db,departmentId,lock);
  // Earlier snapshots predate declarations; keep the independent target
  // configuration and acceptance history exactly as it is.
  if (version>=coreConfidentialitySnapshotVersion) {
    if (!source) throw new Error(invalid);
    if (source.policy.enabled && (!local.enabled || local.digest!==source.policy.digest)) throw new Error(incompatible);
  }
  return local;
}

async function mappedAcceptances(db:Db, departmentId:string, source:CoreConfidentialitySnapshot, userIdMap:Map<string,string>) {
  const mapped = source.acceptances.map(acceptance=>({ userId:userIdMap.get(acceptance.userId) ?? acceptance.userId, acceptedAt:acceptance.acceptedAt }));
  const ids = mapped.map(acceptance=>acceptance.userId);
  if (new Set(ids).size!==ids.length || ids.some(id=>!uuid.test(id))) throw new Error(mappingError);
  const {rowCount} = await db.query(
    `SELECT account.id FROM app_users account JOIN department_memberships member ON member.user_id=account.id
     WHERE member.department_id=$1 AND account.id=ANY($2::uuid[]) AND NOT account.is_service_user AND NOT account.is_demo_account`,
    [departmentId,ids],
  );
  if (rowCount!==ids.length) throw new Error(mappingError);
  return mapped;
}

export async function restoreCoreConfidentiality(db:Db, departmentId:string, version:number,
  source:CoreConfidentialitySnapshot|undefined, userIdMap:Map<string,string>) {
  const local = await validateCoreConfidentialityTarget(db,departmentId,version,source,true);
  if (!source?.policy.enabled || !source.acceptances.length) return 0;
  if (source.acceptances.some(acceptance=>!userIdMap.has(acceptance.userId))) throw new Error(mappingError);
  const mapped = await mappedAcceptances(db,departmentId,source,userIdMap);
  const inserted = await db.query(
    `INSERT INTO installation_confidentiality_acceptances(installation_id,user_id,revision,accepted_at)
     SELECT $1,input."userId",$2,input."acceptedAt" FROM jsonb_to_recordset($3::jsonb) input("userId" uuid,"acceptedAt" timestamptz)
     ON CONFLICT(installation_id,user_id,revision) DO NOTHING`,[local.installationId,local.revision,JSON.stringify(mapped)],
  );
  return inserted.rowCount ?? 0;
}

export async function verifyCoreConfidentiality(db:Db, departmentId:string, version:number,
  source:CoreConfidentialitySnapshot|undefined, userIdMap:Map<string,string>) {
  const local = await validateCoreConfidentialityTarget(db,departmentId,version,source);
  if (!source?.policy.enabled || !source.acceptances.length) return true;
  const mapped = await mappedAcceptances(db,departmentId,source,userIdMap);
  const {rowCount} = await db.query(
    `SELECT user_id FROM installation_confidentiality_acceptances WHERE installation_id=$1 AND revision=$2 AND user_id=ANY($3::uuid[])`,
    [local.installationId,local.revision,mapped.map(acceptance=>acceptance.userId)],
  );
  // An independently accepted matching local revision is equally valid and
  // must retain its original timestamp rather than be overwritten on restore.
  return rowCount===mapped.length;
}

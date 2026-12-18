import type { PoolClient } from "pg";

export const peopleMfaPolicyPayloadVersion = 9;
export const peopleMfaPolicyAdapterVersion = "17";
export type PersonMfaPolicy = { contact_id: string; required: boolean; revision: number };
type Db = Pick<PoolClient, "query">;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const invalid = "The People Records person MFA policies are invalid.";

export function readPersonMfaPolicies(value: unknown): PersonMfaPolicy[] {
  if (!Array.isArray(value)) throw new Error(invalid);
  const contactIds = new Set<string>();
  for (const row of value) {
    if (!row || typeof row !== "object" || Array.isArray(row)
      || Object.keys(row).length !== 3 || typeof row.contact_id !== "string" || row.contact_id.length !== 36 || !uuidPattern.test(row.contact_id)
      || contactIds.has(row.contact_id) || typeof row.required !== "boolean"
      || !Number.isInteger(row.revision) || row.revision < 1 || row.revision > 2147483647) throw new Error(invalid);
    contactIds.add(row.contact_id);
  }
  return value;
}

export function scopedPersonMfaContactIds(sourceDepartmentId: string, contacts: unknown): Set<string> {
  return new Set((Array.isArray(contacts) ? contacts : [])
    .filter(row => row && typeof row === "object" && row.department_id === sourceDepartmentId && typeof row.id === "string")
    .map(row => row.id));
}

export function assertPersonMfaDependencies(rows: PersonMfaPolicy[], sourceDepartmentId: string, contacts: unknown) {
  const available = scopedPersonMfaContactIds(sourceDepartmentId, contacts);
  if (rows.some(row => !available.has(row.contact_id))) throw new Error("A person MFA policy refers to a missing or foreign location contact.");
}

export async function loadPersonMfaPolicies(client: Db, departmentId: string) {
  return (await client.query<PersonMfaPolicy>(
    "SELECT contact_id, required, revision FROM person_mfa_policies WHERE department_id=$1 ORDER BY contact_id", [departmentId],
  )).rows;
}

export async function protectExistingPersonMfaPolicies(client: Db, departmentId: string, incoming?: PersonMfaPolicy[], incomingContacts?: ReadonlySet<string>) {
  const existing = await loadPersonMfaPolicies(client, departmentId);
  if (incoming === undefined) {
    if (existing.length) throw new Error("The incoming standby snapshot omits existing People Records MFA policy history.");
    return;
  }
  const byId = new Map(incoming.map(row => [row.contact_id, row]));
  for (const local of existing) {
    const remote = byId.get(local.contact_id);
    if (!remote && (!incomingContacts || incomingContacts.has(local.contact_id))) {
      throw new Error("The incoming standby snapshot omits existing People Records MFA policy history for a retained contact.");
    }
    if (remote && (remote.revision < local.revision || (remote.revision === local.revision && remote.required !== local.required))) {
      throw new Error("The incoming standby snapshot conflicts with local person MFA policy history.");
    }
  }
  if (incoming.length && (await client.query(
    "SELECT 1 FROM contacts WHERE id=ANY($2::uuid[]) AND department_id<>$1 LIMIT 1",
    [departmentId, incoming.map(row => row.contact_id)],
  )).rowCount) throw new Error("A person MFA policy refers to a foreign location contact.");
}

export async function clearPersonMfaPolicies(client: Db, departmentId: string) {
  await client.query("DELETE FROM person_mfa_policies WHERE department_id=$1", [departmentId]);
}

export async function restorePersonMfaPolicies(client: Db, departmentId: string, rows: PersonMfaPolicy[]) {
  if (!rows.length) return;
  const result = await client.query(
    `INSERT INTO person_mfa_policies(department_id,contact_id,required,revision)
     SELECT $1,input.contact_id,input.required,input.revision
     FROM jsonb_to_recordset($2::jsonb) input(contact_id uuid,required boolean,revision integer)
     JOIN contacts c ON c.id=input.contact_id AND c.department_id=$1`, [departmentId, JSON.stringify(rows)],
  );
  if (result.rowCount !== rows.length) throw new Error("A person MFA policy refers to a missing or foreign location contact.");
}

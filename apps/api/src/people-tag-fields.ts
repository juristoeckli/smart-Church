import type { PoolClient } from "pg";

export const eligiblePeopleTagFields = "tag.department_id=$1 AND tag.active AND tag.field_type='boolean' AND NOT tag.required AND tag.field_key ~ '^tag_[a-z0-9_]+$' AND tag.visibility='private_people'";

export async function peopleTagStorageReady(database: Pick<PoolClient, "query">, departmentId: string) {
  const { rows: [source] } = await database.query<{ present: boolean }>(
    "SELECT to_regclass('public.people_record_fields') IS NOT NULL AND to_regclass('public.people_record_values') IS NOT NULL AND EXISTS(SELECT 1 FROM departments WHERE id=$1 AND 'people-records'=ANY(enabled_modules)) AS present",
    [departmentId],
  );
  return source?.present === true;
}

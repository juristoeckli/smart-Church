import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

export async function loadCalendarSignupAvailability(db: Pick<PoolClient, "query">) {
  // Groups data is built in. It has schema dependencies instead of an installable client module flag.
  const { rows: [schema] } = await db.query<{ groups: boolean; schedules: boolean }>(
    `SELECT (to_regclass('public.group_join_requests') IS NOT NULL AND (SELECT count(*)=6 FROM pg_attribute
                WHERE attrelid=to_regclass('public.church_groups') AND NOT attisdropped
                  AND attname IN ('status','starts_on','ends_on','public_signup_enabled','public_signup_token','source_system'))) AS groups,
            (to_regclass('public.church_calendar_signup_deactivations') IS NOT NULL
              AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.group_signup_forms')
                            AND attname='closes_at' AND NOT attisdropped)
              AND (SELECT count(*)=2 FROM pg_attribute WHERE attrelid=to_regclass('public.church_calendar_signup_schedules')
                     AND attname IN ('auto_publish','deactivate_after_days') AND NOT attisdropped)) AS schedules`,
  );
  const signupGroupsAvailable = Boolean(schema?.groups);
  return { signupGroupsAvailable, signupSchedulesAvailable: signupGroupsAvailable && Boolean(schema?.schedules) };
}

async function registrationTemplateStorage(db: Pick<PoolClient, "query">) {
  const { rows: [schema] } = await db.query<{ ready: boolean; hasForms: boolean }>(
    `SELECT to_regclass('public.group_signup_forms') IS NOT NULL AS "hasForms",
            (EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.church_groups')
                     AND attname='group_type' AND NOT attisdropped)
               AND (SELECT count(*)=2 FROM pg_attribute WHERE attrelid=to_regclass('public.group_members')
                       AND attname IN ('role','status') AND NOT attisdropped)) AS ready`,
  );
  return schema;
}

const templateMemberships = `FROM group_members member
  JOIN contacts person ON person.id=member.contact_id AND person.department_id=$1 AND person.archived_at IS NULL
 WHERE member.status IN ('active','paused')`;

export async function loadRegistrationTemplates(db: Pick<PoolClient, "query">, departmentId: string) {
  const storage = await registrationTemplateStorage(db);
  if (!storage?.ready) return [];
  const formPriority = storage.hasForms
    ? `EXISTS (SELECT 1 FROM group_signup_forms form WHERE form.group_id=source.id AND form.department_id=$1) DESC,` : "";
  const { rows } = await db.query<{ id: string; name: string; memberCount: number }>(
    `SELECT template.id,template.name,
            (SELECT count(*)::int ${templateMemberships} AND member.group_id=template.id) AS "memberCount"
       FROM (SELECT id,name FROM church_groups source
              WHERE department_id=$1 AND status IN ('active','draft') AND source_system IS NULL
              ORDER BY ${formPriority} lower(name),id LIMIT 500) template
      ORDER BY lower(template.name),template.id`,
    [departmentId],
  );
  return rows;
}

export async function registrationTemplateProblem(db: Pick<PoolClient, "query">, departmentId: string, templateGroupId: string, lock = false) {
  if (!(await registrationTemplateStorage(db))?.ready) {
    return { status: 409, error: "Registration group templates are unavailable at this site." } as const;
  }
  const template = await db.query(
    `SELECT id FROM church_groups WHERE id=$1 AND department_id=$2
      AND status IN ('active','draft') AND source_system IS NULL${lock ? " FOR SHARE" : ""}`,
    [templateGroupId, departmentId],
  );
  return template.rowCount ? null : { status: 404, error: "Registration group template not found in this location." } as const;
}

export function lockRegistrationTemplate(client: PoolClient, departmentId: string, templateGroupId: string) {
  return registrationTemplateProblem(client, departmentId, templateGroupId, true);
}

export async function copyRegistrationTemplate(client: PoolClient, departmentId: string, templateGroupId: string, groupIds: string[]) {
  const values = [departmentId, templateGroupId, groupIds];
  const generatedGroups = `SELECT id FROM church_groups
      WHERE department_id=$1 AND id=ANY($3::uuid[]) AND id<>$2 AND status='draft' AND source_system IS NULL`;
  await client.query(
    `UPDATE church_groups target SET description=template.description,group_type=template.group_type
       FROM church_groups template
      WHERE template.id=$2 AND template.department_id=$1 AND target.id IN (${generatedGroups})`,
    values,
  );
  // Copy current members with fresh membership records. Signup attempts belong to the source group.
  await client.query(
    `WITH source_members AS (
       SELECT member.contact_id,member.role,member.status ${templateMemberships}
         AND member.group_id=$2 ORDER BY member.contact_id FOR SHARE OF member,person
     )
     INSERT INTO group_members(group_id,contact_id,role,status)
     SELECT generated.id,source.contact_id,source.role,source.status
       FROM (${generatedGroups}) generated CROSS JOIN source_members source`,
    values,
  );
  const { rows: [form] } = await client.query<{ ready: boolean; connectedAdmission: boolean }>(
    `SELECT count(*) FILTER (WHERE attname IN ('active_seat_limit','waitlist_limit','counted_roles'))=3 AS ready,
            count(*) FILTER (WHERE attname='connected_admission')=1 AS "connectedAdmission"
       FROM pg_attribute WHERE attrelid=to_regclass('public.group_signup_forms') AND NOT attisdropped`,
  );
  if (!form?.ready) return;
  const connectedColumn = form.connectedAdmission ? ",connected_admission" : "";
  const connectedValue = form.connectedAdmission ? ",template.connected_admission" : "";
  await client.query(
    `INSERT INTO group_signup_forms(group_id,department_id,revision,questions,default_role,heading,
                                     active_seat_limit,waitlist_limit,counted_roles${connectedColumn})
     SELECT generated.id,template.department_id,gen_random_uuid(),template.questions,template.default_role,template.heading,
            template.active_seat_limit,template.waitlist_limit,template.counted_roles${connectedValue}
       FROM group_signup_forms template CROSS JOIN (${generatedGroups}) generated
      WHERE template.group_id=$2 AND template.department_id=$1`,
    values,
  );
}

export async function createDraftRegistrationGroup(client: PoolClient, departmentId: string, appointmentId: string, title: string | null, start: string, original = start) {
  const groupId = randomUUID();
  const date = title === null ? null : start.slice(0, 10);
  const time = original.slice(11, 19).replace(/:/g, "");
  // A personal appointment passes no title. Its group has an independent public identity.
  const name = title === null ? `Registration ${groupId.replaceAll("-", "").slice(0, 12)}`
    : `Reg ${original.slice(0, 10)}-${time} ${title.slice(0, 70)} ${appointmentId.slice(0, 8)}`;
  await client.query(
    `INSERT INTO church_groups(id,department_id,name,description,status,starts_on,ends_on,public_signup_enabled)
     VALUES($1,$2,$3,'Registration group for a Calendar appointment.','draft',$4,$4,false)`,
    [groupId, departmentId, name, date],
  );
  return groupId;
}

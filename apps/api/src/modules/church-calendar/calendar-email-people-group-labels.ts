import type { LocationPermission } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import { canReadPrivateContactDetails, hasLocationPermission } from "../../location-grants.js";
import { isServerModuleEnabled } from "../module-sdk.js";

type CalendarEmailPeopleGroupInput = {
  departmentId: string;
  userId: string;
  peopleIds: readonly string[];
  groupIds: readonly string[];
};

type LabelRow = { id: string; label: string };
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function validIds(ids: readonly string[]) {
  return [...new Set(ids.filter(id => id.length === 36 && uuidPattern.test(id)).map(id => id.toLowerCase()))];
}

export async function loadCalendarEmailPeopleGroupLabels(client: PoolClient, {
  departmentId, userId, peopleIds, groupIds,
}: CalendarEmailPeopleGroupInput): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const people = isServerModuleEnabled("people-records") ? validIds(peopleIds) : [];
  // Groups data is built in and does not use the client module activation list.
  const groups = validIds(groupIds);
  if (!people.length && !groups.length) return labels;

  const { rows: [viewer] } = await client.query<{
    role: "site_admin" | "member";
    permissions: LocationPermission[];
    contact_id: string | null;
    enabled_modules: string[];
    groups_ready: boolean;
  }>(
    `SELECT membership.role,membership.permissions,membership.contact_id,site.enabled_modules,
            EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.church_groups')
                     AND attname='status' AND NOT attisdropped) AS groups_ready
       FROM department_memberships membership
       JOIN departments site ON site.id=membership.department_id
       JOIN app_users account ON account.id=membership.user_id
      WHERE site.id=$1 AND account.id=$2 AND account.is_enabled AND NOT account.is_service_user
        AND NOT (account.must_change_password AND account.can_change_password)
      FOR SHARE OF site,membership,account`,
    [departmentId, userId],
  );
  if (!viewer) return labels;

  if (people.length && viewer.enabled_modules.includes("people-records") && canReadPrivateContactDetails(viewer.role, viewer.permissions)) {
    const { rows } = await client.query<LabelRow>(
      `SELECT id,btrim(concat_ws(' ',first_name,last_name)) AS label FROM contacts
        WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL
        ORDER BY id FOR SHARE`,
      [departmentId, people],
    );
    for (const { id, label } of rows) if (label) labels.set(`person:${id}`, label);
  }

  if (groups.length && viewer.groups_ready) {
    const { rows } = await client.query<LabelRow>(
      `SELECT group_row.id,group_row.name AS label FROM church_groups group_row
        WHERE group_row.department_id=$1 AND group_row.id=ANY($2::uuid[])
          AND smart_church_group_visible(group_row.id,group_row.department_id,$5)
          AND (group_row.status='active' OR (group_row.status IN ('draft','ended') AND ($3::boolean OR EXISTS (
            SELECT 1 FROM group_members member
              JOIN contacts contact ON contact.id=member.contact_id AND contact.department_id=$1 AND contact.archived_at IS NULL
             WHERE member.group_id=group_row.id AND member.contact_id=$4::uuid AND member.status='active'
             FOR SHARE OF contact,member
          ))))
        ORDER BY group_row.id FOR SHARE OF group_row`,
      [departmentId, groups, hasLocationPermission(viewer.role, viewer.permissions, "groups_manage"), viewer.contact_id, userId],
    );
    for (const { id, label } of rows) labels.set(`group:${id}`, label);
  }

  return labels;
}

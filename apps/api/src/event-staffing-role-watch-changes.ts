import type { PoolClient } from "pg";
import { staffingCategoryKey } from "./event-staffing-categories.js";
import { isSourceManagedServicePosition, type StoredServicePosition } from "./event-multi-event-staffing.js";

type DutyResponse = "pending" | "accepted" | "declined";
type ResponseAtIndex = { contactId: string; status: DutyResponse };
export type StaffingRoleWatchScope = { staffing_role_id: string; category_key: string; source_service_ref?: string };
type ChangeScope = Omit<StaffingRoleWatchScope, "source_service_ref">;
type DutyRoster = {
  positions: readonly StoredServicePosition[];
  responses?: ReadonlyMap<number, ResponseAtIndex>;
};
const roleId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function rosterByRoleAndCategory(roster: DutyRoster) {
  const result = new Map<string, { scope: ChangeScope; assignments: string[] }>();
  roster.positions.forEach((position, index) => {
    const id = position.staffingRoleId?.toLowerCase();
    if (!id || !roleId.test(id) || isSourceManagedServicePosition(position)) return;
    const category = staffingCategoryKey(position.category);
    if (category.length > 80) return;
    const key = id + ":" + category;
    const scope = { staffing_role_id: id, category_key: category };
    const entry = result.get(key) ?? { scope, assignments: [] };
    const assignedContact = position.contactId?.toLowerCase() ?? "";
    const response = roster.responses?.get(index);
    const status = assignedContact && response?.contactId.toLowerCase() === assignedContact ? response.status : "pending";
    entry.assignments.push(JSON.stringify([assignedContact, position.guestAssigneeName?.trim() ?? "", status]));
    result.set(key, entry);
  });
  return result;
}

export function staffingRoleWatchChanges(before: DutyRoster, after: DutyRoster): ChangeScope[] {
  const previous = rosterByRoleAndCategory(before);
  const next = rosterByRoleAndCategory(after);
  const changed: ChangeScope[] = [];
  for (const key of new Set([...previous.keys(), ...next.keys()])) {
    const left = previous.get(key);
    const right = next.get(key);
    const priorSlots = left?.assignments.sort() ?? [];
    const nextSlots = right?.assignments.sort() ?? [];
    if (priorSlots.length !== nextSlots.length || !priorSlots.every((assignment, index) => assignment === nextSlots[index])) {
      const scope = right?.scope ?? left?.scope;
      if (scope) changed.push(scope);
    }
  }
  return changed;
}

export async function queueStaffingRoleWatchChanges(
  client: Pick<PoolClient, "query">,
  departmentId: string,
  eventId: string,
  before: DutyRoster,
  after: DutyRoster,
) {
  await enqueueStaffingRoleWatchScopes(client, departmentId, eventId, staffingRoleWatchChanges(before, after));
}

export async function enqueueStaffingRoleWatchScopes(
  client: Pick<PoolClient, "query">,
  departmentId: string,
  eventId: string,
  changes: readonly StaffingRoleWatchScope[],
) {
  if (!changes.length) return;
  await client.query(
    `INSERT INTO service_staffing_role_watch_jobs(department_id,user_id,staffing_role_id,event_id,category_key,source_service_ref,mode,due_at)
     SELECT event.department_id,subscription.user_id,role.id,event.id,change.category_key,change.source_service_ref,subscription.mode,
            CASE WHEN subscription.mode='instant' THEN now()
                 ELSE date_bin(INTERVAL '3 hours',now(),TIMESTAMPTZ '2000-01-01 00:00:00Z')+INTERVAL '3 hours' END
       FROM jsonb_to_recordset($3::jsonb) change(staffing_role_id uuid,category_key text,source_service_ref text)
       JOIN service_staffing_roles role ON role.department_id=$1 AND role.id=change.staffing_role_id
       JOIN service_staffing_role_subscriptions subscription ON subscription.department_id=$1 AND subscription.staffing_role_id=role.id
       JOIN department_memberships member ON member.department_id=$1 AND member.user_id=subscription.user_id
       JOIN app_users account ON account.id=member.user_id
       JOIN service_events event ON event.department_id=$1 AND event.id=$2
       JOIN departments site ON site.id=$1
       LEFT JOIN pg_timezone_names zone ON zone.name=site.time_zone
       LEFT JOIN service_staffing_categories role_category ON role_category.department_id=$1 AND role_category.category_key=lower(btrim(role.category))
       LEFT JOIN service_staffing_categories event_category ON event_category.department_id=$1 AND event_category.category_key=change.category_key
      WHERE role.archived_at IS NULL AND event.cancelled_at IS NULL
        AND (event.source_system IS NULL OR (change.source_service_ref IS NOT NULL AND event.source_system='churchtools'))
        AND account.is_enabled AND NOT account.is_service_user AND NOT (account.must_change_password AND account.can_change_password)
        AND (member.role='site_admin' OR 'events_manage'=ANY(member.permissions) OR
          (role_category.member_visible IS DISTINCT FROM FALSE AND event_category.member_visible IS DISTINCT FROM FALSE))
        AND ((event.is_all_day AND event.event_date>=(now() AT TIME ZONE COALESCE(zone.name,'UTC'))::date)
          OR (NOT event.is_all_day AND (event.event_date+event.start_time) AT TIME ZONE COALESCE(zone.name,'UTC')>now()))`,
    [departmentId, eventId, JSON.stringify(changes)],
  );
}

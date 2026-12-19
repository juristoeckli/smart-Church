import type { PoolClient } from "pg";
import { staffingCategoryKey } from "./event-staffing-categories.js";
import { enqueueStaffingRoleWatchScopes, type StaffingRoleWatchScope } from "./event-staffing-role-watch-changes.js";
import { concealedChurchToolsAssigneeLabel } from "./modules/churchtools-sync/event-assignee.js";

type Db = Pick<PoolClient, "query">;
export type ChurchToolsStaffingWatchPosition = {
  churchToolsStaffingRef?: string;
  churchToolsStaffingServiceRef?: string;
  churchToolsStaffingConcealed?: boolean;
  category?: string;
  contactId?: string;
  sourceAssigneeName?: string;
  sourcePastorName?: string;
  sourceResponseStatus?: string;
};

const digest = /^[a-f0-9]{64}$/;
function canonicalDigest(value: unknown): value is string {
  return typeof value === "string" && value.length === 64 && digest.test(value);
}

type WatchMapping = { source_service_ref: string; staffing_role_id: string; category: string };
export async function readChurchToolsStaffingWatchMappings(db: Db, departmentId: string, lock = false) {
  const { rows: [storage] } = await db.query<{ ready: boolean }>(
    "SELECT to_regclass('public.churchtools_event_staffing_role_mappings') IS NOT NULL AS ready",
  );
  if (!storage?.ready) return new Map<string, WatchMapping>();
  const { rows } = await db.query<WatchMapping>(
    `SELECT mapping.source_service_ref,mapping.staffing_role_id,role.category
         FROM churchtools_event_staffing_role_mappings mapping
         JOIN churchtools_sync_settings settings ON settings.department_id=mapping.department_id
           AND settings.instance_url=mapping.instance_url AND settings.enabled
         JOIN service_staffing_roles role ON role.department_id=mapping.department_id AND role.id=mapping.staffing_role_id
           AND role.archived_at IS NULL
        WHERE mapping.department_id=$1
        ORDER BY mapping.source_service_ref ${lock ? "FOR SHARE OF settings,role,mapping" : ""}`,
    [departmentId],
  );
  return new Map(rows.map(row => [row.source_service_ref, row]));
}

export function churchToolsWatchSourceRef(position?: ChurchToolsStaffingWatchPosition) {
  if (!position || position.churchToolsStaffingConcealed
      || (position.sourceAssigneeName ?? position.sourcePastorName) === concealedChurchToolsAssigneeLabel
      || !canonicalDigest(position.churchToolsStaffingRef)
      || !canonicalDigest(position.churchToolsStaffingServiceRef)) return undefined;
  return position.churchToolsStaffingServiceRef;
}

function visibleAssignments(positions: readonly ChurchToolsStaffingWatchPosition[]) {
  const found = new Map<string, ChurchToolsStaffingWatchPosition>();
  const seen = new Set<string>();
  for (const position of positions) {
    const assignment = position.churchToolsStaffingRef;
    if (!canonicalDigest(assignment)) continue;
    if (seen.has(assignment)) found.delete(assignment);
    else if (churchToolsWatchSourceRef(position)) found.set(assignment, position);
    seen.add(assignment);
  }
  return found;
}

function staffingChanged(before: ChurchToolsStaffingWatchPosition, after: ChurchToolsStaffingWatchPosition) {
  const previousName = (before.sourceAssigneeName ?? before.sourcePastorName)?.normalize("NFC").trim() ?? "";
  const nextName = (after.sourceAssigneeName ?? after.sourcePastorName)?.normalize("NFC").trim() ?? "";
  if (previousName && nextName) {
    if (previousName !== nextName) return true;
  } else if ((previousName || before.contactId) !== (nextName || after.contactId)
      && !(before.contactId && before.contactId === after.contactId)) return true;
  return Boolean(before.sourceResponseStatus && after.sourceResponseStatus
    && before.sourceResponseStatus !== after.sourceResponseStatus);
}

export function churchToolsMappedStaffingWatchChanges(
  previous: readonly ChurchToolsStaffingWatchPosition[], next: readonly ChurchToolsStaffingWatchPosition[],
  mapped: ReadonlyMap<string, Pick<WatchMapping, "staffing_role_id">>,
) {
  const original = visibleAssignments(previous);
  const updated = visibleAssignments(next);
  const changes = new Map<string, StaffingRoleWatchScope>();
  for (const [assignment, after] of updated) {
    const before = original.get(assignment);
    const source = churchToolsWatchSourceRef(after);
    const mapping = source ? mapped.get(source) : undefined;
    if (!before || !source || !mapping || churchToolsWatchSourceRef(before) !== source || !staffingChanged(before, after)) continue;
    const category = staffingCategoryKey(after.category);
    if (category !== staffingCategoryKey(before.category) || category.length > 80) continue;
    changes.set(source + ":" + category, {
      staffing_role_id: mapping.staffing_role_id, category_key: category, source_service_ref: source,
    });
  }
  return [...changes.values()];
}

export async function queueChurchToolsMappedStaffingWatchChanges(db: Db, scope: {
  departmentId: string;
  eventId: string;
  previous: readonly ChurchToolsStaffingWatchPosition[];
  next: readonly ChurchToolsStaffingWatchPosition[];
}) {
  if (!scope.previous.some(churchToolsWatchSourceRef) || !scope.next.some(churchToolsWatchSourceRef)) return;
  const mappings = await readChurchToolsStaffingWatchMappings(db, scope.departmentId, true);
  if (!mappings.size) return;
  await enqueueStaffingRoleWatchScopes(db, scope.departmentId, scope.eventId,
    churchToolsMappedStaffingWatchChanges(scope.previous, scope.next, mappings));
}

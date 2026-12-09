import { applyServiceRoleSlotCounts, serviceRoleSlotLimit, type CalendarTemplateCreationSettings, type ServicePosition,
  type StaffingRoleSlotDefinition } from "@smart-church/contracts";
import type { FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { serviceStaffingRolesBelongToDepartment } from "../../event-staffing-roles.js";
import { hasResourceSchedulerCapacityGuard, isResourceBookingManager, resourceManagerRequired } from "../../resource-booking-policy.js";
import { normalizeEventTemplateDefaults } from "../../service-event-template-defaults.js";
import { isServerModuleEnabled } from "../module-sdk.js";
import { loadCalendarSignupAvailability, registrationTemplateProblem } from "./registration-groups.js";

type Database = Pick<PoolClient, "query">;
type TemplateScope = {
  departmentId: string;
  calendarId: string;
  calendarScope: "community" | "group" | "personal";
  internalOnly: boolean;
};
type Problem = { status: number; body: { error: string } };
type Signup = NonNullable<CalendarTemplateCreationSettings["signup"]>;
type Event = NonNullable<CalendarTemplateCreationSettings["event"]>;
type ResourceSelection = NonNullable<CalendarTemplateCreationSettings["resources"]>[number];
type ResourcePolicy = { id: string; intakeOnly: boolean; managerOnly: boolean; totalUnits: number };
type ResourcePolicies = { error: Problem } | { manager: boolean; byId: Map<string, ResourcePolicy> };

function problem(status: number, error: string): Problem {
  return { status, body: { error } };
}

function canManage(request: FastifyRequest, permission: "groups_manage" | "events_manage") {
  return request.activeDepartmentRole === "site_admin" || Boolean(request.activeDepartmentPermissions?.includes(permission));
}

async function signupProblem(db: Database, scope: TemplateScope, signup: Signup, lock: boolean): Promise<Problem | null> {
  if (scope.calendarScope === "personal" || scope.internalOnly) {
    return problem(400, "Registration group defaults require a community or group calendar appointment with registration visibility.");
  }
  const scheduled = signup.leadDays !== undefined;
  if (scheduled && scope.calendarScope !== "community") {
    return problem(400, "Scheduled registration group defaults require a community calendar.");
  }
  const availability = await loadCalendarSignupAvailability(db);
  if (scheduled ? !availability.signupSchedulesAvailable : !availability.signupGroupsAvailable) {
    return problem(409, "Calendar registration group creation is unavailable on this installation.");
  }
  if (scope.calendarScope === "group") {
    const group = await db.query(`SELECT 1 FROM church_calendar_calendars calendar
       JOIN church_groups owner ON owner.id=calendar.group_id AND owner.department_id=calendar.department_id AND owner.status='active'
      WHERE calendar.department_id=$1 AND calendar.id=$2 AND calendar.archived_at IS NULL${lock ? " FOR SHARE OF owner" : ""}`,
    [scope.departmentId, scope.calendarId]);
    if (!group.rowCount) return problem(409, "Registration group defaults require an active group calendar.");
  }
  if (signup.templateGroupId) {
    const failure = await registrationTemplateProblem(db, scope.departmentId, signup.templateGroupId, lock);
    if (failure) return problem(failure.status, failure.error);
  }
  return null;
}

function validPositions(positions: unknown): positions is ServicePosition[] {
  return Array.isArray(positions) && positions.length <= serviceRoleSlotLimit && positions.every(position =>
    position && typeof position === "object" && typeof position.name === "string" && Boolean(position.name.trim())
    && (position.staffingRoleId === undefined || typeof position.staffingRoleId === "string")
    && (position.qualificationIds === undefined || Array.isArray(position.qualificationIds)));
}

async function eventProblem(db: Database, scope: TemplateScope, event: Event, lock: boolean): Promise<Problem | null> {
  if (scope.calendarScope !== "community" || scope.internalOnly) {
    return problem(400, "Linked service event defaults require a community calendar appointment with event visibility.");
  }
  const { rows: [template] } = await db.query<{ positions: unknown; items: unknown; event_defaults: unknown }>(
    `SELECT positions,items,event_defaults FROM service_plan_templates
      WHERE id=$1 AND department_id=$2 AND active AND (calendar_id IS NULL OR calendar_id=$3)${lock ? " FOR SHARE" : ""}`,
    [event.templateId, scope.departmentId, scope.calendarId]);
  if (!template) return problem(404, "Active service-plan template not found for this calendar.");
  if (!validPositions(template.positions) || !Array.isArray(template.items) || template.items.length > 100
    || normalizeEventTemplateDefaults(template.event_defaults) === undefined) {
    return problem(409, "The selected service-plan template has invalid or unsupported content.");
  }
  if (!await serviceStaffingRolesBelongToDepartment(db, scope.departmentId, template.positions)) {
    return problem(409, "The selected service-plan template contains a staffing role outside this location.");
  }
  const counts = event.roleSlotCounts ?? [];
  if (counts.length) {
    const { rows: roles } = await db.query<StaffingRoleSlotDefinition>(`SELECT id,name,NULLIF(category,'') AS category
      FROM service_staffing_roles WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL
      ORDER BY id${lock ? " FOR SHARE" : ""}`, [scope.departmentId, counts.map(({ staffingRoleId }) => staffingRoleId)]);
    if (!applyServiceRoleSlotCounts(template.positions, roles, counts)) {
      return problem(409, "Choose active staffing roles once and use at most 40 event slots.");
    }
  }
  return null;
}

async function resourcePolicies(
  db: Database, request: FastifyRequest, scope: TemplateScope, selections: readonly ResourceSelection[], lock: boolean,
): Promise<ResourcePolicies> {
  const userId = request.authenticatedUser?.id;
  if (!userId || scope.calendarScope === "personal") {
    return { error: problem(403, "Shared calendar management is required to book resources with an appointment.") };
  }
  const unavailable = problem(409, "Resource Scheduler is unavailable at this location.");
  if (!isServerModuleEnabled("resource-scheduler")) return { error: unavailable };
  const { rows: [site] } = await db.query<{ ready: boolean }>(`SELECT ('resource-scheduler'=ANY(enabled_modules)
      AND to_regclass('public.resource_booking_series') IS NOT NULL
      AND to_regclass('public.resource_scheduler_settings') IS NOT NULL
      AND to_regclass('public.resource_bookings') IS NOT NULL) AS ready
      FROM departments WHERE id=$1${lock ? " FOR SHARE" : ""}`, [scope.departmentId]);
  if (!site?.ready || !await hasResourceSchedulerCapacityGuard(db)) return { error: unavailable };

  const manager = isResourceBookingManager(request);
  const { rows } = await db.query<ResourcePolicy>(`SELECT resource.id,resource.intake_only AS "intakeOnly",
          resource.manager_booking_only AS "managerOnly",COALESCE(setting.total_units,1) AS "totalUnits"
       FROM bookable_resources resource
       JOIN department_memberships membership ON membership.department_id=resource.department_id AND membership.user_id=$3
       JOIN app_users account ON account.id=membership.user_id AND account.is_enabled
       LEFT JOIN resource_scheduler_settings setting ON setting.department_id=resource.department_id AND setting.resource_id=resource.id
      WHERE resource.department_id=$1 AND resource.id=ANY($2::uuid[]) AND resource.active
        AND can_view_bookable_resource(resource.department_id,resource.visibility_group_id,$3,$4)
      ORDER BY resource.id${lock ? " FOR SHARE OF resource,membership,account" : ""}`,
    [scope.departmentId, selections.map(({ resourceId }) => resourceId), userId, manager]);
  return { manager, byId: new Map(rows.map(row => [row.id, row])) };
}

function resourceProblem(selection: ResourceSelection, policy: ResourcePolicy | undefined, manager: boolean): Problem | null {
  if (!policy) return problem(404, "A selected resource is no longer available at this location.");
  if (policy.intakeOnly) return problem(400, "Request intake resources from Resource Scheduler.");
  if (policy.managerOnly && !manager) return problem(403, resourceManagerRequired);
  if (selection.quantity > policy.totalUnits) return problem(400, "Quantity exceeds this resource's available units.");
  return null;
}

export async function validateTemplateCreationSettings(
  client: PoolClient, request: FastifyRequest, scope: TemplateScope, settings: CalendarTemplateCreationSettings,
): Promise<Problem | null> {
  if (settings.signup !== undefined && !canManage(request, "groups_manage")) {
    return problem(403, "Calendar and group management access is required to set registration defaults.");
  }
  if (settings.event !== undefined && !canManage(request, "events_manage")) {
    return problem(403, "Calendar and event management access is required to set linked event defaults.");
  }
  if (settings.resources !== undefined && !request.authenticatedUser?.id) {
    return problem(403, "Calendar management access is required to set resource defaults.");
  }
  const signup = settings.signup && await signupProblem(client, scope, settings.signup, true);
  if (signup) return signup;
  const event = settings.event && await eventProblem(client, scope, settings.event, true);
  if (event) return event;
  if (settings.resources?.length) {
    const policies = await resourcePolicies(client, request, scope, settings.resources, true);
    if ("error" in policies) return policies.error;
    for (const selection of settings.resources) {
      const failure = resourceProblem(selection, policies.byId.get(selection.resourceId), policies.manager);
      if (failure) return failure;
    }
  }
  return null;
}

export async function filterTemplateCreationSettings(
  db: Database, request: FastifyRequest, scope: TemplateScope, settings: CalendarTemplateCreationSettings,
): Promise<CalendarTemplateCreationSettings> {
  const visible: CalendarTemplateCreationSettings = {};
  if (settings.signup !== undefined && canManage(request, "groups_manage")
    && (settings.signup === null || !await signupProblem(db, scope, settings.signup, false))) {
    visible.signup = settings.signup;
  }
  if (settings.event !== undefined && canManage(request, "events_manage")
    && (settings.event === null || !await eventProblem(db, scope, settings.event, false))) {
    visible.event = settings.event;
  }
  if (settings.resources?.length) {
    const policies = await resourcePolicies(db, request, scope, settings.resources, false);
    if (!("error" in policies)) {
      const selections = settings.resources.filter(selection => !resourceProblem(selection, policies.byId.get(selection.resourceId), policies.manager));
      if (selections.length) visible.resources = selections;
    }
  } else if (settings.resources && request.authenticatedUser?.id) {
    visible.resources = [];
  }
  return visible;
}

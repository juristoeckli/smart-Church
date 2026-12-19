import { registerGroupVisibilitySettings } from "./group-visibility-settings.js";
import { registerPublicGroup } from "./public-group.js";
import { registerPublicWebsiteGroups } from "./website-groups-public.js";
import { registerWebsiteGroupsPreviews } from "./website-groups-previews.js";
import { registerWebsiteGroupsManual } from "./website-groups-manual.js";
import { registerWebsiteGroupsSettings, runDueWebsiteGroupsImports } from "./website-groups.js";
import { registerGroupMeetingPlaces } from "./group-meeting-places.js";
import { registerGroupMeetingPins } from "./group-meeting-pins.js";
import { canReadPrivateContactDetails, hasLocationPermission } from "../../location-grants.js";
import { registerBulkGroupLifecycle } from "./group-bulk-lifecycle.js";
import { recordPendingResourceBookingRequest, recordResourceBookingDecision } from "../../resource-booking-notices.js";
import { canViewResource, hasResourceSchedulerCapacityGuard, isResourceBookingManager, lockResourceBookingKey, lockResourceBookingPolicy, resourceCalendarRequired, resourceManagerRequired } from "../../resource-booking-policy.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { BookableResource, ChurchGroup, GroupLifecycleStatus, LocationPermission, ResourceBooking } from "@smart-church/contracts";
import { isServerModuleEnabled, type ModuleServerContext } from "../module-sdk.js";
import { completionFeedbackSchema, groupFeedbackEnabled, readGroupLeaderFeedback, saveGroupLeaderFeedback, type CompletionFeedback } from "../../group-leader-feedback.js";
import { attendanceReportQuery, sendGroupAttendanceReport, type AttendanceReportQuery } from "./attendance-report.js";
import { groupMemberDraftSchema, groupMembershipState, groupWaitlist, type GroupMembershipDraft } from "./group-waitlist.js";
import { setGroupPublicSignup, captureSignupAnswers, prepareSignupQuestions, readSignupForm, signupAnswerFields, signupSettingsSchema, type SignupSettings } from "./signup-form.js";
import { previewGroupWaitlistPromotion, promotionBatchSize } from "./group-waitlist-promotion.js";
import { checkGroupAdmissionCapacity } from "./signup-capacity.js";
import { defaultSignupPolicy, editableSignupPolicy, normalizeSignupPolicy, signupState } from "./signup-policy.js";
import { sendPublicSignupQr } from "../../public-signup-qr.js";
import { capturePublicConsent, consentCivilDate, normalizePrivacyConsentEvidence, PrivacyConsentError, publicConsentInputProperties, publicConsentTerms,
  readPrivacyConsentPolicy, recordPrivacyConsent } from "../../privacy-consent.js";
import { enqueuePrivacyNotice } from "../email-worker/privacy-notices.js";
import { creationConsentProperties, type CreationConsentInput, prepareCreationConsent, writeCreationConsent, validatePersonCreationMutation } from "../../person-creation-consent.js";

import { registerGroupDuplication } from "./group-duplication.js";
import { createGroupWithdrawalReceipt, registerPublicGroupWithdrawal } from "./group-withdrawal.js";
import { normalizeGroupTagIds, registerGroupTags } from "./group-tags.js";
import { ageGroupIdsSchema, registerGroupAudiences, targetGroupIdSchema } from "./group-audiences.js";
import { registerGroupCategories } from "./group-categories.js";
import { registerGroupFavorites } from "./group-favorites.js";
import { registerGroupTypes, readActiveGroupType } from "./group-types.js";
import { isRequiredGroupLeaderError, requiredGroupLeaderMessage } from "./group-type-leadership.js";
import { readAssignableGroupTypeRole, readAssignableGroupTypeRoles, readGroupMemberTypeRoles, registerGroupTypeRoles, replaceGroupMemberTypeRoles } from "./group-type-roles.js";
import { lockGroupDirectoryCatalog } from "./group-directory-catalog.js";
import { registerGroupInfoFields } from "./group-info.js";
import { registerGroupDirectoryViews } from "./group-directory-views.js";
import { registerCommunityReplication } from "./replication.js";

const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

type BookableResourceRow = {
  id: string; name: string; category: BookableResource["category"]; description: string; location: string;
  capacity: number | null; requires_approval: boolean; calendar_required: boolean; manager_booking_only: boolean; intake_only?: boolean; active: boolean; source_system?: string | null;
};

type BookingRow = {
  id: string; resource_id: string; resource_name: string; requested_by: string | null; requester_name: string;
  purpose: string; starts_at: Date | string; ends_at: Date | string; status: ResourceBooking["status"]; is_intake_request?: boolean; created_at: Date | string;
};

function mapGroup(row: { id: string; name: string; description: string; group_type?: string | null; group_type_id?: string | null; group_type_name?: string | null; tag_ids?: string[]; category_id?: string | null; target_group_id?: string | null; age_group_ids?: string[]; status?: GroupLifecycleStatus; starts_on?: string | Date | null; ends_on?: string | Date | null; member_count: number; member_ids: string[]; member_details?: ChurchGroup["memberDetails"]; created_at: Date | string; source_system?: string | null; public_signup_enabled?: boolean; public_signup_token?: string | null }): ChurchGroup {
  const memberDetails = (row.member_details ?? []).map((member) => ({
    contactId: member.contactId, role: member.role, status: member.status,
    ...(member.joinedOn ? { joinedOn: String(member.joinedOn).slice(0, 10) } : {}),
    ...(member.groupTypeRoleId ? {
      groupTypeRoleId: member.groupTypeRoleId, groupTypeRoleName: member.groupTypeRoleName,
      groupTypeRoleArchived: member.groupTypeRoleArchived,
    } : {}),
  }));
  return { id: row.id, name: row.name, description: row.description, ...(row.group_type?.trim() ? { groupType: row.group_type.trim() } : {}), ...(row.group_type_id ? { groupTypeId: row.group_type_id, groupTypeName: row.group_type_name ?? undefined } : {}), ...(row.tag_ids ? { tagIds: row.tag_ids } : {}), ...(row.category_id !== undefined ? { categoryId: row.category_id } : {}), ...(row.target_group_id !== undefined ? { targetGroupId: row.target_group_id } : {}), ...(row.age_group_ids ? { ageGroupIds: row.age_group_ids } : {}), status: row.status ?? "active", startsOn: row.starts_on ? String(row.starts_on).slice(0, 10) : null, endsOn: row.ends_on ? String(row.ends_on).slice(0, 10) : null, memberCount: Number(row.member_count), memberIds: row.member_ids ?? [], memberDetails, createdAt: new Date(row.created_at).toISOString(), publicSignupEnabled: row.public_signup_enabled ?? false, ...(row.public_signup_token ? { publicSignupToken: row.public_signup_token } : {}), ...(row.source_system === "churchtools" || row.source_system === "elvanto" ? { importedFrom: row.source_system } : {}) };
}

async function archivedGroupType(client: PoolClient, departmentId: string, label: string | null) {
  return Boolean(label && (await client.query(
    "SELECT 1 FROM group_type_definitions WHERE department_id=$1 AND legacy_label=$2 AND archived_at IS NOT NULL",
    [departmentId, label],
  )).rowCount);
}

function mapBookableResource(row: BookableResourceRow): BookableResource & { calendarRequired: boolean; managerBookingOnly: boolean } {
  return { id: row.id, name: row.name, category: row.category, description: row.description, location: row.location, ...(row.capacity ? { capacity: row.capacity } : {}), requiresApproval: row.requires_approval, calendarRequired: row.calendar_required, managerBookingOnly: row.manager_booking_only, active: row.active, ...(row.source_system === "churchtools" ? { importedFrom: "churchtools" as const } : {}) };
}

function mapBooking(row: BookingRow): ResourceBooking {
  return { id: row.id, resourceId: row.resource_id, resourceName: row.resource_name, requestedBy: row.requested_by, requesterName: row.requester_name, purpose: row.purpose, startsAt: new Date(row.starts_at).toISOString(), endsAt: new Date(row.ends_at).toISOString(), status: row.status, isIntakeRequest: row.is_intake_request === true, createdAt: new Date(row.created_at).toISOString() };
}

function startWebsiteGroupsWorker(app: FastifyInstance, context: ModuleServerContext) {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  app.addHook("onReady", async () => {
    const onError = (error: unknown, departmentId?: string) =>
      app.log.error({ err: error, departmentId }, "Could not refresh Website Groups imports.");
    timer = setInterval(() => {
      if (running) return;
      running = runDueWebsiteGroupsImports(context, onError).catch(onError).finally(() => { running = undefined; });
    }, 60_000);
    timer.unref();
  });
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await running;
  });
}

export function registerModuleRoutes(app: FastifyInstance, dependencies: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation, realtime } = dependencies;
  registerCommunityReplication(dependencies);
  registerWebsiteGroupsSettings(app, dependencies);
  registerPublicWebsiteGroups(app, dependencies);
  registerWebsiteGroupsPreviews(app, dependencies);
  registerWebsiteGroupsManual(app, dependencies);
  startWebsiteGroupsWorker(app, dependencies);
  app.register(async (routes) => {
    async function department(request: FastifyRequest, reply: FastifyReply, permission?: LocationPermission) {
      if (!isDatabaseReady() || !pool) {
        reply.code(503).send({ error: "The community database is unavailable." });
        return null;
      }
      return resolveDepartmentId(request, reply, false, false, permission);
    }

    registerGroupTags(routes, dependencies, department);
    registerGroupCategories(routes, dependencies, department);
    registerGroupAudiences(routes, dependencies, department);
    registerGroupFavorites(routes, dependencies, department);
    registerGroupInfoFields(routes, dependencies, department);
    registerGroupTypes(routes, dependencies, department);
    registerGroupTypeRoles(routes, dependencies, department);
    routes.get("/api/groups", async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const canManageGroups = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("groups_manage");
      const result = await pool!.query(
        `SELECT g.id, g.name, g.description, g.group_type, group_type.id AS group_type_id, group_type.name AS group_type_name, g.status, g.starts_on, g.ends_on, g.created_at, g.source_system, g.public_signup_enabled, g.public_signup_token, signup.opens_at AS signup_opens_at, signup.closes_at AS signup_closes_at,
                pin.latitude, pin.longitude, meeting.place AS meeting_place,
                (g.public_signup_enabled AND g.status='active'
                AND meeting.public_approval_hash=encode(sha256(convert_to(g.public_signup_token::text || ':' || meeting.place::text,'UTF8')),'hex')) AS place_public,
                EXISTS (SELECT 1 FROM department_memberships membership
                  JOIN contacts own_contact ON own_contact.id=membership.contact_id AND own_contact.department_id=membership.department_id
                  JOIN group_members own_member ON own_member.contact_id=own_contact.id AND own_member.group_id=g.id
                 WHERE meeting.place->>'visibility'='members' AND membership.department_id=g.department_id AND membership.user_id=$2
                   AND own_contact.archived_at IS NULL AND own_member.status='active') AS can_read_meeting_place,
                EXISTS (SELECT 1 FROM department_memberships membership
                  JOIN group_members own_member ON own_member.contact_id=membership.contact_id AND own_member.group_id=g.id
                 WHERE membership.department_id=g.department_id AND membership.user_id=$2 AND own_member.status='active') AS is_my_group,
                ARRAY(SELECT tag.tag_id FROM group_tag_assignments tag WHERE tag.department_id=g.department_id AND tag.group_id=g.id ORDER BY tag.tag_id) AS tag_ids,
                (SELECT category.category_id FROM group_category_assignments category WHERE category.department_id=g.department_id AND category.group_id=g.id) AS category_id,
                (SELECT definition_id FROM group_audience_assignments WHERE department_id=g.department_id AND group_id=g.id AND kind='target') AS target_group_id,
                ARRAY(SELECT definition_id FROM group_audience_assignments WHERE department_id=g.department_id AND group_id=g.id AND kind='age' ORDER BY definition_id) AS age_group_ids,
                count(gm.contact_id)::int AS member_count,
                COALESCE(array_agg(gm.contact_id) FILTER (WHERE gm.contact_id IS NOT NULL), ARRAY[]::uuid[]) AS member_ids,
                COALESCE(json_agg(json_build_object('contactId',gm.contact_id,'role',gm.role,'status',gm.status,'joinedOn',gm.joined_on,
                  'groupTypeRoleId',CASE WHEN $3 OR NOT type_role.hidden THEN type_role.id END,
                  'groupTypeRoleName',CASE WHEN $3 OR NOT type_role.hidden THEN type_role.name END,
                  'groupTypeRoleArchived',CASE WHEN $3 OR NOT type_role.hidden THEN
                    type_role.archived_at IS NOT NULL OR group_type.archived_at IS NOT NULL OR type_role.group_type_id IS DISTINCT FROM group_type.id END)
                  ORDER BY lower(c.last_name),lower(c.first_name)) FILTER (WHERE gm.contact_id IS NOT NULL), '[]'::json) AS member_details
           FROM church_groups g LEFT JOIN group_meeting_pins pin ON pin.group_id=g.id AND pin.department_id=g.department_id
           LEFT JOIN group_meeting_places meeting ON meeting.group_id=g.id AND meeting.department_id=g.department_id
           LEFT JOIN group_type_definitions group_type ON group_type.department_id=g.department_id AND g.source_system IS NULL AND group_type.legacy_label=g.group_type
           LEFT JOIN group_signup_forms signup ON signup.group_id=g.id AND signup.department_id=g.department_id
           LEFT JOIN group_members gm ON gm.group_id = g.id LEFT JOIN contacts c ON c.id=gm.contact_id
           LEFT JOIN group_member_type_roles type_assignment ON type_assignment.department_id=g.department_id AND type_assignment.group_id=g.id
             AND type_assignment.contact_id=gm.contact_id AND g.source_system IS NULL
           LEFT JOIN group_type_role_definitions type_role ON type_role.department_id=type_assignment.department_id AND type_role.id=type_assignment.group_type_role_id
          WHERE g.department_id = $1 AND smart_church_group_visible(g.id, g.department_id, $2)
          GROUP BY g.id,group_type.id,group_type.name,pin.latitude,pin.longitude,meeting.place,meeting.public_approval_hash,signup.opens_at,signup.closes_at
          ORDER BY lower(g.name),g.created_at`,
        [departmentId, request.authenticatedUser!.id, canManageGroups],
      );
      reply.header('cache-control', 'private, no-store');
      const now = Date.now();
      let signupRefreshAt = Infinity;
      const groups = result.rows.map((row) => {
        const publicSignupState = row.public_signup_enabled && row.public_signup_token && row.status === "active" && row.source_system === null
          ? signupState(row.signup_opens_at, row.signup_closes_at, now) : "disabled";
        const nextSignupBoundary = publicSignupState === "scheduled" ? row.signup_opens_at
          : publicSignupState === "open" ? row.signup_closes_at : null;
        if (nextSignupBoundary) signupRefreshAt = Math.min(signupRefreshAt, new Date(nextSignupBoundary).getTime());
        const pinVisible = row.status === "active" || (canManageGroups && row.status !== "archived");
        const placeVisible = row.status !== "archived" && (canManageGroups || (row.status === "active" && row.can_read_meeting_place));
        const group = { ...mapGroup(row), publicSignupState, isMyGroup: row.is_my_group === true,
          ...(placeVisible && row.meeting_place ? { meetingPlace: row.meeting_place } : {}),
          ...(canManageGroups && row.meeting_place ? { publicMeetingPlace: row.place_public === true } : {}),
          ...(pinVisible && typeof row.latitude === "number" && typeof row.longitude === "number"
            ? { meetingPin: { latitude: row.latitude, longitude: row.longitude } } : {}) };
        return canManageGroups ? group : (({ publicSignupToken: _token, ...safeGroup }) => safeGroup)(group);
      });
      if (Number.isFinite(signupRefreshAt)) reply.header("x-group-signup-refresh-in-ms", Math.max(0, signupRefreshAt - Date.now()));
      return groups;
    });

    registerGroupMeetingPins(routes, dependencies, (request, reply) => department(request, reply, "groups_manage"));
    registerGroupMeetingPlaces(routes, dependencies, (request, reply) => department(request, reply, "groups_manage"));
    registerGroupVisibilitySettings(routes, dependencies, (request, reply) => department(request, reply, "groups_manage"));
    registerPublicGroup(routes, dependencies);

    registerGroupDirectoryViews(routes, dependencies, department);
    registerGroupDuplication(routes, dependencies, (request, reply) => department(request, reply, "groups_manage"));

    routes.post<{ Body: { name: string; description?: string; groupType?: string; groupTypeId?: string | null; categoryId?: string | null; targetGroupId?: string | null; ageGroupIds?: string[]; status?: GroupLifecycleStatus; startsOn?: string | null; endsOn?: string | null; initialLeaderContactId?: string } }>("/api/groups", { schema: {
      body: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 120 }, description: { type: "string", maxLength: 1000 }, groupType: { type: "string", maxLength: 80 }, groupTypeId: { type: ["string", "null"], format: "uuid" }, categoryId: { type: ["string", "null"], format: "uuid" }, targetGroupId: targetGroupIdSchema, ageGroupIds: ageGroupIdsSchema, initialLeaderContactId: { type: "string", format: "uuid" }, status: { type: "string", enum: ["active", "draft", "ended", "archived"] }, startsOn: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] }, endsOn: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const { categoryId = null, targetGroupId = null, initialLeaderContactId } = request.body;
      const ageGroupIds = normalizeGroupTagIds(request.body.ageGroupIds ?? []);
      if (!ageGroupIds) return reply.code(400).send({ error: "Choose distinct age groups." });
      if ((categoryId || targetGroupId || ageGroupIds.length || initialLeaderContactId || request.body.groupTypeId !== undefined) && !validateMutation(request, reply)) return reply;
      const name = request.body.name.trim();
      const description = request.body.description?.trim() ?? "";
      const groupType = request.body.groupTypeId === null ? "" : request.body.groupType?.trim() ?? "";
      const status = request.body.status ?? "active";
      const startsOn = request.body.startsOn ?? null;
      const endsOn = request.body.endsOn ?? null;
      if (!name) return reply.code(400).send({ error: "Enter a group name." });
      if (startsOn && endsOn && startsOn > endsOn) return reply.code(400).send({ error: "The group end date must be on or after its start date." });
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await dependencies.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        await lockGroupDirectoryCatalog(client, departmentId);
        const managedType = request.body.groupTypeId ? await readActiveGroupType(client, departmentId, request.body.groupTypeId) : null;
        if (request.body.groupTypeId && !managedType) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose an active group type from this location." });
        }
        if (!managedType && await archivedGroupType(client, departmentId, groupType)) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose an active group type from this location." });
        }
        const result = await client.query(
          `WITH category AS (
             SELECT id FROM group_category_definitions WHERE department_id=$2 AND id=$9::uuid FOR KEY SHARE
           ), target AS (
             SELECT id,kind FROM group_audience_definitions WHERE department_id=$2 AND kind='target' AND id=$10::uuid FOR KEY SHARE
           ), ages AS (
             SELECT id,kind FROM group_audience_definitions WHERE department_id=$2 AND kind='age' AND id=ANY($11::uuid[])
              ORDER BY id FOR KEY SHARE
           ), created AS (
             INSERT INTO church_groups (id,department_id,name,description,group_type,status,starts_on,ends_on)
             SELECT $1,$2,$3,$4,$5,$6,$7,$8
              WHERE ($9::uuid IS NULL OR EXISTS(SELECT 1 FROM category))
                AND ($10::uuid IS NULL OR EXISTS(SELECT 1 FROM target))
                AND (SELECT count(*) FROM ages)=cardinality($11::uuid[])
             RETURNING id,name,description,group_type,status,starts_on,ends_on,created_at
           ), assigned AS (
             INSERT INTO group_category_assignments (department_id,group_id,category_id)
             SELECT $2,created.id,category.id FROM created CROSS JOIN category
             RETURNING group_id,category_id
           ), audiences AS (
             INSERT INTO group_audience_assignments (department_id,group_id,definition_id,kind)
             SELECT $2,created.id,selected.id,selected.kind
               FROM created CROSS JOIN (SELECT id,kind FROM target UNION ALL SELECT id,kind FROM ages) selected
           )
           SELECT created.*,assigned.category_id,(SELECT id FROM target) AS target_group_id,
                  ARRAY(SELECT id FROM ages ORDER BY id) AS age_group_ids
             FROM created LEFT JOIN assigned ON assigned.group_id=created.id`,
          [randomUUID(), departmentId, name, description, managedType?.legacyLabel ?? groupType, status, startsOn, endsOn, categoryId, targetGroupId, ageGroupIds],
        );
        if (!result.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose a category, target group and age groups from this location." });
        }
        let memberDetails: NonNullable<ChurchGroup["memberDetails"]> = [];
        if (initialLeaderContactId) {
          const { rows: [person] } = await client.query<{ id: string }>(
            "SELECT id FROM contacts WHERE id=$1 AND department_id=$2 AND archived_at IS NULL FOR SHARE",
            [initialLeaderContactId, departmentId],
          );
          if (!person) {
            await client.query("ROLLBACK");
            return reply.code(400).send({ error: "Choose an active leader from this location." });
          }
          const { rows } = await client.query<NonNullable<ChurchGroup["memberDetails"]>[number]>(
            `INSERT INTO group_members(group_id,contact_id,role,status,joined_on)
             VALUES($1,$2,'Leader','active',CURRENT_DATE)
             RETURNING contact_id AS "contactId",role,status,joined_on::text AS "joinedOn"`,
            [result.rows[0].id, person.id],
          );
          memberDetails = rows;
        }
        const { rows: [type] } = await client.query(
          "SELECT id AS group_type_id,name AS group_type_name FROM group_type_definitions WHERE department_id=$1 AND legacy_label=$2",
          [departmentId, result.rows[0].group_type],
        );
        await client.query("COMMIT");
        return reply.code(201).send(mapGroup({
          ...result.rows[0], ...type, member_count: memberDetails.length,
          member_ids: memberDetails.map(member => member.contactId), member_details: memberDetails,
        }));
      } catch (error) {
        await client.query("ROLLBACK");
        if (isRequiredGroupLeaderError(error)) return reply.code(409).send({ error: requiredGroupLeaderMessage });
        if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "A group with that name already exists." });
        throw error;
      } finally { client.release(); }
    });

    routes.put<{ Params: { id: string }; Body: { name: string; description?: string; groupType?: string; groupTypeId?: string | null; status?: GroupLifecycleStatus; startsOn?: string | null; endsOn?: string | null } }>("/api/groups/:id", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 120 }, description: { type: "string", maxLength: 1000 }, groupType: { type: "string", maxLength: 80 }, groupTypeId: { type: ["string", "null"], format: "uuid" }, status: { type: "string", enum: ["active", "draft", "ended", "archived"] }, startsOn: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] }, endsOn: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      if (request.body.groupTypeId !== undefined && !validateMutation(request, reply)) return reply;
      const client = await pool!.connect();
      let committed = false;
      try {
        await client.query("BEGIN");
        if (!await dependencies.lockDepartmentForWrite(client, departmentId)) {
          return reply.code(423).send({ error: "This location is read-only." });
        }
        await lockGroupDirectoryCatalog(client, departmentId);
        const managedType = request.body.groupTypeId ? await readActiveGroupType(client, departmentId, request.body.groupTypeId) : null;
        if (request.body.groupTypeId && !managedType) return reply.code(400).send({ error: "Choose an active group type from this location." });
        const existing = await client.query<{ source_system: string | null; group_type: string; status: GroupLifecycleStatus; starts_on: string | null; ends_on: string | null }>("SELECT source_system,group_type,status,starts_on::text,ends_on::text FROM church_groups WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.id, departmentId]);
        if (!existing.rowCount) return reply.code(404).send({ error: "Group not found." });
        if (existing.rows[0].source_system === "churchtools" || existing.rows[0].source_system === "elvanto") return reply.code(403).send({ error: "This group is managed by an external sync. Edit it in the source system and sync again." });
        const name = request.body.name.trim();
        if (!name) return reply.code(400).send({ error: "Enter a group name." });
        const status = request.body.status ?? existing.rows[0].status;
        const groupType = managedType?.legacyLabel ?? (request.body.groupTypeId === null ? "" : request.body.groupType?.trim() ?? existing.rows[0].group_type);
        if (groupType !== existing.rows[0].group_type && !managedType && await archivedGroupType(client, departmentId, groupType)) {
          return reply.code(400).send({ error: "Choose an active group type from this location." });
        }
        const startsOn = request.body.startsOn === undefined ? existing.rows[0].starts_on : request.body.startsOn;
        const endsOn = request.body.endsOn === undefined ? existing.rows[0].ends_on : request.body.endsOn;
        if (startsOn && endsOn && startsOn > endsOn) return reply.code(400).send({ error: "The group end date must be on or after its start date." });
        const result = await client.query(
          `UPDATE church_groups SET name=$3,description=$4,group_type=$5,status=$6,starts_on=$7,ends_on=$8,
               public_signup_enabled=CASE WHEN $6='active' THEN public_signup_enabled ELSE false END,
               public_signup_token=CASE WHEN $6='active' THEN public_signup_token ELSE NULL END,updated_at=now()
            WHERE id = $1 AND department_id = $2 RETURNING id,name,description,group_type,status,starts_on,ends_on,created_at,source_system,public_signup_enabled,public_signup_token,
              (SELECT count(*)::int FROM group_members WHERE group_id = church_groups.id) AS member_count,
              (SELECT COALESCE(array_agg(contact_id), ARRAY[]::uuid[]) FROM group_members WHERE group_id = church_groups.id) AS member_ids,
              (SELECT COALESCE(json_agg(json_build_object('contactId',gm.contact_id,'role',gm.role,'status',gm.status,'joinedOn',gm.joined_on)), '[]'::json) FROM group_members gm WHERE gm.group_id=church_groups.id) AS member_details`,
          [request.params.id, departmentId, name, request.body.description?.trim() ?? "", groupType, status, startsOn, endsOn],
        );
        if (!result.rowCount) return reply.code(404).send({ error: "Group not found." });
        const { rows: [type] } = await client.query(
          "SELECT id AS group_type_id,name AS group_type_name FROM group_type_definitions WHERE department_id=$1 AND legacy_label=$2",
          [departmentId, result.rows[0].group_type],
        );
        const assignments = await readGroupMemberTypeRoles(client, departmentId, request.params.id);
        const memberDetails = (result.rows[0].member_details as ChurchGroup["memberDetails"] ?? [])
          .map(member => ({ ...member, ...assignments.get(member.contactId) }));
        await client.query("COMMIT");
        committed = true;
        if (status !== existing.rows[0].status) realtime.publish("core:groups:changed", departmentId, { action: "lifecycle-updated" });
        return mapGroup({ ...result.rows[0], ...type, member_details: memberDetails });
      } catch (error) {
        if (isRequiredGroupLeaderError(error)) return reply.code(409).send({ error: requiredGroupLeaderMessage });
        if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "A group with that name already exists." });
        throw error;
      } finally {
        if (!committed) await client.query("ROLLBACK");
        client.release();
      }
    });

    routes.get<{ Params: { id: string } }>("/api/groups/:id/type-history", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const group = await pool!.query("SELECT id FROM church_groups WHERE department_id=$1 AND id=$2", [departmentId, request.params.id]);
      if (!group.rowCount) return reply.code(404).send({ error: "Group not found." });
      const result = await pool!.query(
        `SELECT history.id, history.previous_type AS "previousType", history.new_type AS "newType",
                history.created_at AS "createdAt", actor.display_name AS "actorName"
           FROM group_directory_type_history history
           LEFT JOIN app_users actor ON actor.id=history.actor_user_id
          WHERE history.department_id=$1 AND history.group_id=$2
          ORDER BY history.created_at DESC, history.id DESC
          LIMIT 100`,
        [departmentId, request.params.id],
      );
      return reply.header("Cache-Control", "private, no-store").send(result.rows);
    });

    registerBulkGroupLifecycle(routes, dependencies, (request, reply) => department(request, reply, "groups_manage"));

    routes.patch<{ Body: { groupIds: string[]; groupType?: string; groupTypeId?: string | null } }>("/api/groups/bulk-type", { schema: {
      body: { type: "object", additionalProperties: false, required: ["groupIds"], anyOf: [{ required: ["groupType"] }, { required: ["groupTypeId"] }], properties: {
        groupIds: { type: "array", minItems: 1, maxItems: 100, uniqueItems: true, items: { type: "string", format: "uuid" } },
        groupType: { type: "string", maxLength: 80 }, groupTypeId: { type: ["string", "null"], format: "uuid" },
      } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      if (!validateMutation(request, reply)) return reply;
      const client = await pool!.connect();
      let updated = 0;
      try {
        await client.query("BEGIN");
        if (!await dependencies.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        await lockGroupDirectoryCatalog(client, departmentId);
        const managedType = request.body.groupTypeId ? await readActiveGroupType(client, departmentId, request.body.groupTypeId) : null;
        if (request.body.groupTypeId && !managedType) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose an active group type from this location." });
        }
        const groupType = managedType?.legacyLabel ?? (request.body.groupTypeId === null ? "" : request.body.groupType?.trim() ?? "");
        const selected = await client.query<{ id: string; source_system: string | null; group_type: string | null }>(
          "SELECT id, source_system, group_type FROM church_groups WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE",
          [departmentId, request.body.groupIds],
        );
        if (selected.rows.length !== request.body.groupIds.length || selected.rows.some((group) => group.source_system)) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Only existing local groups in this location can be updated together." });
        }
        if (!managedType && selected.rows.some(group => (group.group_type ?? "") !== groupType)
          && await archivedGroupType(client, departmentId, groupType)) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose an active group type from this location." });
        }
        for (const group of selected.rows) {
          if ((group.group_type ?? "") === groupType) continue;
          await client.query("UPDATE church_groups SET group_type=$3, updated_at=now() WHERE id=$1 AND department_id=$2", [group.id, departmentId, groupType]);
          await client.query(
            "INSERT INTO group_directory_type_history (id, department_id, group_id, actor_user_id, previous_type, new_type) VALUES ($1,$2,$3,$4,$5,$6)",
            [randomUUID(), departmentId, group.id, request.authenticatedUser!.id, group.group_type, groupType],
          );
          updated++;
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        if (isRequiredGroupLeaderError(error)) return reply.code(409).send({ error: requiredGroupLeaderMessage });
        throw error;
      } finally {
        client.release();
      }
      if (updated) realtime.publish("core:groups:changed", departmentId, { action: "types-updated" });
      return { updated };
    });

    routes.put<{ Params: { id: string }; Body: { members: GroupMembershipDraft[]; expectedMembers?: GroupMembershipDraft[] } }>("/api/groups/:id/members", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["members"], properties: {
        members: { type: "array", maxItems: 2000, items: groupMemberDraftSchema },
        expectedMembers: { type: "array", maxItems: 2000, items: groupMemberDraftSchema },
      } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const { members: requested, expectedMembers } = request.body;
      const explicitRoles = requested.some(member => member.groupTypeRoleId !== undefined)
        || expectedMembers?.some(member => member.groupTypeRoleId !== undefined);
      if (explicitRoles && !validateMutation(request, reply)) return reply;
      const groupId = request.params.id;
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await dependencies.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK"); return reply.code(423).send({ error: "This location is read-only." });
        }
        const group = await client.query("SELECT id,source_system FROM church_groups WHERE id = $1 AND department_id = $2 FOR UPDATE", [groupId, departmentId]);
        if (!group.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group not found." }); }
        if (group.rows[0].source_system === "churchtools" || group.rows[0].source_system === "elvanto") { await client.query("ROLLBACK"); return reply.code(403).send({ error: "This group is managed by an external sync." }); }
        const contactIds = requested.map((member) => member.contactId);
        if (new Set(contactIds).size !== contactIds.length) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "Each person can only appear once." }); }
        if (contactIds.length) {
          const people = await client.query("SELECT id FROM contacts WHERE department_id = $1 AND id = ANY($2::uuid[])", [departmentId, contactIds]);
          if (people.rowCount !== contactIds.length) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "One or more selected people do not belong to this site." }); }
        }
        const { rows: before } = await client.query<GroupMembershipDraft>(
          `SELECT member.contact_id AS "contactId",member.role,member.status,member.joined_on::text AS "joinedOn",
                  assignment.group_type_role_id AS "groupTypeRoleId"
             FROM group_members member LEFT JOIN group_member_type_roles assignment ON assignment.department_id=$2
               AND assignment.group_id=member.group_id AND assignment.contact_id=member.contact_id
            WHERE member.group_id=$1 FOR UPDATE OF member`, [groupId, departmentId],
        );
        if (expectedMembers && groupMembershipState(before, explicitRoles) !== groupMembershipState(expectedMembers, explicitRoles)) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Group membership changed. Refresh the group before saving your changes." });
        }
        const previousByContact = new Map(before.map(member => [member.contactId, member]));
        const changes = requested.map((member) => ({
          ...member, role: member.role.trim(),
          ...(member.groupTypeRoleId ? { groupTypeRoleId: member.groupTypeRoleId.toLowerCase() } : {}),
        }));
        if (changes.some((member) => !member.role)) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Enter a role for every group member." });
        }
        const newRoleIds = [...new Set(changes.flatMap(({ contactId, groupTypeRoleId }) =>
          groupTypeRoleId && groupTypeRoleId !== previousByContact.get(contactId)?.groupTypeRoleId ? [groupTypeRoleId] : [],
        ))];
        const allowed = newRoleIds.length ? await readAssignableGroupTypeRoles(client, departmentId, groupId, newRoleIds) : [];
        if (allowed.length !== newRoleIds.length) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose an active role from this group's current type." });
        }
        const defaultRole = changes.some(member => !previousByContact.has(member.contactId) && member.groupTypeRoleId === undefined && member.role.toLowerCase() === "member")
          ? await readAssignableGroupTypeRole(client, departmentId, groupId) : null;
        const allowedById = new Map(allowed.map(role => [role.id, role]));
        const members = changes.map(({ groupTypeRoleId, ...member }) => {
          const previous = previousByContact.get(member.contactId);
          if (groupTypeRoleId === null) return { ...member, groupTypeRoleId };
          if (groupTypeRoleId && groupTypeRoleId === previous?.groupTypeRoleId) return { ...member, role: previous.role, groupTypeRoleId };
          const selected = groupTypeRoleId ? allowedById.get(groupTypeRoleId)
            : !previous && member.role.toLowerCase() === "member" ? defaultRole : null;
          if (selected) return { ...member, role: selected.role, groupTypeRoleId: selected.id };
          return { ...member, groupTypeRoleId: previous?.role.toLowerCase() === member.role.toLowerCase() ? previous.groupTypeRoleId ?? null : null };
        });
        await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [request.authenticatedUser?.id ?? ""]);
        await client.query("DELETE FROM group_members WHERE group_id=$1 AND NOT (contact_id=ANY($2::uuid[]))", [request.params.id, contactIds]);
        if (members.length) await client.query(
          `INSERT INTO group_members AS member(group_id,contact_id,role,status,joined_on,waitlisted_at)
           SELECT $1,src."contactId",src.role,src.status,src."joinedOn",CASE WHEN src.status='waitlist' THEN statement_timestamp() END
             FROM jsonb_to_recordset($2::jsonb) AS src("contactId" uuid,role text,status text,"joinedOn" date)
           ON CONFLICT (group_id,contact_id) DO UPDATE SET role=EXCLUDED.role,status=EXCLUDED.status,joined_on=EXCLUDED.joined_on
           WHERE (member.role,member.status,member.joined_on) IS DISTINCT FROM (EXCLUDED.role,EXCLUDED.status,EXCLUDED.joined_on)`,
          [request.params.id, JSON.stringify(members)],
        );
        await replaceGroupMemberTypeRoles(client, departmentId, groupId, members.filter(
          ({ contactId, groupTypeRoleId }) => (previousByContact.get(contactId)?.groupTypeRoleId ?? null) !== groupTypeRoleId,
        ));
        const assignments = await readGroupMemberTypeRoles(client, departmentId, groupId);
        await client.query("COMMIT");
        realtime.publish("core:groups:changed", departmentId, { action: "members-updated" });
        return { memberIds: contactIds, memberDetails: members.map(({ groupTypeRoleId: _id, ...member }) => ({ ...member, ...assignments.get(member.contactId) })) };
      } catch (error) {
        await client.query("ROLLBACK");
        if (isRequiredGroupLeaderError(error)) return reply.code(409).send({ error: requiredGroupLeaderMessage });
        throw error;
      } finally { client.release(); }
    });

    const waitlistParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
    const waitlistOrder = { type: "array", maxItems: 2000, uniqueItems: true, items: { type: "string", format: "uuid" } } as const;
    routes.get<{ Params: { id: string } }>("/api/groups/:id/waitlist", { schema: { params: waitlistParams } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const group = (await pool!.query<{ source_system: string | null }>(
        "SELECT source_system FROM church_groups WHERE id=$1 AND department_id=$2", [request.params.id, departmentId],
      )).rows[0];
      if (!group) return reply.code(404).send({ error: "Group not found." });
      if (group.source_system === "churchtools" || group.source_system === "elvanto") return reply.code(403).send({ error: "This group's waitlist is managed in the source system." });
      reply.header("cache-control", "private, no-store");
      return groupWaitlist(pool!, departmentId, request.params.id);
    });

    routes.get<{ Params: { id: string } }>("/api/groups/:id/waitlist/promotion-preview", { schema: { params: waitlistParams } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const groupId = request.params.id;
      const group = (await pool!.query<{ source_system: string | null; status: string }>(
        "SELECT source_system,status FROM church_groups WHERE id=$1 AND department_id=$2", [groupId, departmentId],
      )).rows[0];
      if (!group) return reply.code(404).send({ error: "Group not found." });
      if (group.source_system === "churchtools" || group.source_system === "elvanto") return reply.code(403).send({ error: "This group's waitlist is managed in the source system." });
      if (group.status !== "active") return reply.code(409).send({ error: "Batch promotion is available for active groups." });
      reply.header("cache-control", "private, no-store");
      return previewGroupWaitlistPromotion(pool!, departmentId, groupId, await groupWaitlist(pool!, departmentId, groupId));
    });


    type QueueChange = { expectedOrder: string[] } & ({ order: string[] } | { promoteContactId: string } | { promoteNext: string[] });
    routes.put<{ Params: { id: string }; Body: QueueChange }>("/api/groups/:id/waitlist", { schema: {
      params: waitlistParams,
      body: {
        type: "object", additionalProperties: false, required: ["expectedOrder"],
        oneOf: [{ required: ["order"] }, { required: ["promoteContactId"] }, { required: ["promoteNext"] }],
        properties: { expectedOrder: waitlistOrder, order: waitlistOrder, promoteContactId: { type: "string", format: "uuid" },
          promoteNext: { ...waitlistOrder, minItems: 1, maxItems: promotionBatchSize },
        },
      },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      if (!validateMutation(request, reply)) return reply;
      const groupId = request.params.id;
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        const group = (await client.query<{ source_system: string | null; status: string }>(
          "SELECT source_system,status FROM church_groups WHERE id=$1 AND department_id=$2 FOR UPDATE", [groupId, departmentId],
        )).rows[0];
        if (!group) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group not found." }); }
        if (group.source_system === "churchtools" || group.source_system === "elvanto") {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "This group's waitlist is managed in the source system." });
        }
        const queue = await groupWaitlist(client, departmentId, groupId, true);
        const currentOrder = queue.map(({ contactId }) => contactId);
        if (JSON.stringify(currentOrder) !== JSON.stringify(request.body.expectedOrder)) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "The waitlist changed. Refresh it before continuing." });
        }
        const promoteContactId = "promoteContactId" in request.body ? request.body.promoteContactId : null;
        const order = "order" in request.body ? request.body.order : null;
        const batch = "promoteNext" in request.body ? request.body.promoteNext : null;
        if ((promoteContactId && !currentOrder.includes(promoteContactId)) ||
            (order && (currentOrder.length !== order.length || order.some((contactId) => !currentOrder.includes(contactId))))) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose people from the current waitlist." });
        }
        await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [request.authenticatedUser?.id ?? ""]);
        if (batch) {
          if (group.status !== "active") { await client.query("ROLLBACK"); return reply.code(409).send({ error: "Batch promotion is available for active groups." }); }
          const preview = await previewGroupWaitlistPromotion(client, departmentId, groupId, queue);
          if (JSON.stringify(preview.candidates.map(({ contactId }) => contactId)) !== JSON.stringify(batch)) {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: "Waitlist eligibility or available seats changed. Preview the promotion again." });
          }
        } else if (promoteContactId) {
          const role = queue.find(({ contactId }) => contactId === promoteContactId)!.role;
          const { policy } = await readSignupForm(client, departmentId, groupId);
          const capacityError = await checkGroupAdmissionCapacity(client, departmentId, groupId, "active", role, policy);
          if (capacityError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: capacityError }); }
        }
        const promoted = batch ?? (promoteContactId ? [promoteContactId] : []);
        if (promoted.length) {
          const updated = await client.query(
            `UPDATE group_members member SET status='active', joined_on=COALESCE(member.joined_on,
                (current_timestamp AT TIME ZONE COALESCE(zone.name,'UTC'))::date)
                FROM departments site LEFT JOIN pg_timezone_names zone ON zone.name=site.time_zone
                JOIN contacts person ON person.department_id=site.id
               WHERE site.id=$1 AND member.group_id=$2 AND member.contact_id=ANY($3::uuid[]) AND person.id=member.contact_id
                 AND member.status='waitlist' AND (NOT $4 OR (lower(trim(member.role))='member' AND person.archived_at IS NULL))
               RETURNING member.contact_id`,
            [departmentId, groupId, promoted, Boolean(batch)],
          );
          if (updated.rowCount !== promoted.length) {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: "The waitlist changed. Refresh it before continuing." });
          }
        } else if (order && JSON.stringify(order) !== JSON.stringify(currentOrder)) {
          await client.query(
            `UPDATE group_members member SET waitlist_priority=ranking.position::int
               FROM unnest($2::uuid[]) WITH ORDINALITY ranking(contact_id, position)
              WHERE member.group_id=$1 AND member.contact_id=ranking.contact_id AND member.status='waitlist'
                AND member.waitlist_priority IS DISTINCT FROM ranking.position::int`,
            [groupId, order],
          );
        }
        const next = await groupWaitlist(client, departmentId, groupId);
        await client.query("COMMIT");
        realtime.publish("core:groups:changed", departmentId, { action: batch ? "waitlist-batch-promoted" : promoteContactId ? "waitlist-member-promoted" : "waitlist-reordered" });
        return next;
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    });


    routes.delete<{ Params: { id: string } }>("/api/groups/:id", { schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const existing = await pool!.query("SELECT source_system FROM church_groups WHERE id=$1 AND department_id=$2", [request.params.id, departmentId]);
      if (!existing.rowCount) return reply.code(404).send({ error: "Group not found." });
      if (existing.rows[0].source_system === "churchtools" || existing.rows[0].source_system === "elvanto") return reply.code(403).send({ error: "This group is managed by an external sync. Remove it in the source system and sync again." });
      const result = await pool!.query("DELETE FROM church_groups WHERE id = $1 AND department_id = $2 RETURNING id", [request.params.id, departmentId]);
      if (!result.rowCount) return reply.code(404).send({ error: "Group not found." });
      realtime.publish("core:groups:changed", departmentId, { action: "group-deleted" });
      return { deleted: true };
    });

    routes.put<{ Params: { id: string }; Body: { enabled: boolean } }>("/api/groups/:id/public-signup", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["enabled"], properties: { enabled: { type: "boolean" } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      if (!validateMutation(request, reply)) return reply;
      const existing = await pool!.query<{ source_system: string | null; status: GroupLifecycleStatus }>("SELECT source_system,status FROM church_groups WHERE id=$1 AND department_id=$2", [request.params.id, departmentId]);
      if (!existing.rowCount) return reply.code(404).send({ error: "Group not found." });
      if (existing.rows[0].source_system === "churchtools" || existing.rows[0].source_system === "elvanto") return reply.code(403).send({ error: "This group is managed by an external sync." });
      if (request.body.enabled && existing.rows[0].status !== "active") return reply.code(400).send({ error: "Public signup can only be enabled for active groups." });
      const result = await setGroupPublicSignup(pool!, departmentId, request.params.id, request.body.enabled);
      if (!result) return reply.code(409).send({ error: "Group signup changed. Reload the group and try again." });
      realtime.publish("core:groups:changed", departmentId, { action: "group-signup-updated" });
      return { enabled: result.public_signup_enabled, ...(result.public_signup_token ? { token: result.public_signup_token } : {}) };
    });

    const signupFormParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
    routes.get<{ Params: { id: string } }>("/api/groups/:id/signup-qr", { schema: { params: signupFormParams } }, async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const { rows: [group] } = await pool!.query<{ public_signup_token: string }>(
        `SELECT public_signup_token FROM church_groups
          WHERE department_id=$1 AND id=$2 AND source_system IS NULL AND status='active'
            AND public_signup_enabled AND public_signup_token IS NOT NULL`,
        [departmentId, request.params.id],
      );
      if (!group) return reply.code(404).send({ error: "Public signup is unavailable for this group." });
      return sendPublicSignupQr(reply, "group", group.public_signup_token);
    });

    function getSignupGroup(db: typeof pool | PoolClient, departmentId: string, groupId: string, lock = false) {
      return db!.query<{ source_system: string | null; time_zone: string }>(
        `SELECT church_group.source_system,site.time_zone FROM church_groups church_group
           JOIN departments site ON site.id=church_group.department_id
          WHERE church_group.department_id=$1 AND church_group.id=$2` + (lock ? " FOR UPDATE OF church_group" : ""), [departmentId, groupId],
      );
    }

    routes.get<{ Params: { id: string } }>("/api/groups/:id/signup-form", { schema: { params: signupFormParams } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const group = (await getSignupGroup(pool, departmentId, request.params.id)).rows[0];
      if (!group) return reply.code(404).send({ error: "Group not found." });
      if (group.source_system === "churchtools" || group.source_system === "elvanto") return reply.code(403).send({ error: "This signup form is managed in the source system." });
      reply.header("cache-control", "private, no-store");
      const form = await readSignupForm(pool!, departmentId, request.params.id);
      return { ...form, policy: editableSignupPolicy(form.policy, group.time_zone) };
    });

    routes.put<{ Params: { id: string }; Body: SignupSettings }>("/api/groups/:id/signup-form", {
      schema: { params: signupFormParams, body: signupSettingsSchema },
    }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      if (!validateMutation(request, reply)) return reply;
      const questions = prepareSignupQuestions(request.body.questions);
      if (typeof questions === "string") return reply.code(400).send({ error: questions });
      const groupId = request.params.id;
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        const group = (await getSignupGroup(client, departmentId, groupId, true)).rows[0];
        if (!group) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group not found." }); }
        if (group.source_system === "churchtools" || group.source_system === "elvanto") {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "This signup form is managed in the source system." });
        }
        const previous = await readSignupForm(client, departmentId, groupId);
        if (previous.revision !== request.body.expectedRevision) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "The signup form changed. Reload it before saving." });
        }
        const policyDraft = request.body.policy;
        const policy = policyDraft ? normalizeSignupPolicy({
          ...policyDraft,
          activeSeatLimit: policyDraft.activeSeatLimit === undefined ? previous.policy.activeSeatLimit : policyDraft.activeSeatLimit,
          waitlistLimit: policyDraft.waitlistLimit === undefined ? previous.policy.waitlistLimit : policyDraft.waitlistLimit,
          countedRoles: policyDraft.countedRoles ?? previous.policy.countedRoles,
          connectedAdmission: policyDraft.connectedAdmission ?? previous.policy.connectedAdmission,
        }, group.time_zone) : previous.policy;
        if (typeof policy === "string") { await client.query("ROLLBACK"); return reply.code(400).send({ error: policy }); }
        const hasPolicy = policy.opensAt || policy.closesAt || policy.heading || policy.defaultRole !== defaultSignupPolicy.defaultRole || policy.activeSeatLimit != null
          || policy.waitlistLimit != null || Boolean(policy.countedRoles?.length) || policy.connectedAdmission;
        const revision = questions.length || hasPolicy ? randomUUID() : null;
        if (revision) {
          await client.query(
            `INSERT INTO group_signup_forms (department_id,group_id,revision,questions,opens_at,closes_at,default_role,heading,active_seat_limit,waitlist_limit,counted_roles,connected_admission)
             VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12)
             ON CONFLICT(group_id) DO UPDATE SET revision=EXCLUDED.revision,questions=EXCLUDED.questions,opens_at=EXCLUDED.opens_at,
               closes_at=EXCLUDED.closes_at,default_role=EXCLUDED.default_role,heading=EXCLUDED.heading,
               active_seat_limit=EXCLUDED.active_seat_limit,waitlist_limit=EXCLUDED.waitlist_limit,counted_roles=EXCLUDED.counted_roles,connected_admission=EXCLUDED.connected_admission
             WHERE group_signup_forms.department_id=EXCLUDED.department_id`,
            [departmentId, groupId, revision, JSON.stringify(questions), policy.opensAt, policy.closesAt, policy.defaultRole, policy.heading, policy.activeSeatLimit, policy.waitlistLimit, policy.countedRoles, policy.connectedAdmission],
          );
        } else await client.query("DELETE FROM group_signup_forms WHERE department_id=$1 AND group_id=$2", [departmentId, groupId]);
        await client.query("COMMIT");
        realtime.publish("core:groups:changed", departmentId, { action: "group-signup-form-updated" });
        return { revision, questions, policy: editableSignupPolicy(policy, group.time_zone) };
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    });


    routes.get<{ Params: { id: string } }>("/api/groups/:id/join-requests", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const result = await pool!.query(
        `SELECT signup.id,signup.group_id AS "groupId",signup.first_name AS "firstName",signup.last_name AS "lastName",signup.email,
                  signup.status,signup.answer_snapshot AS "answers",signup.consent_evidence AS "consentEvidence",signup.created_at AS "createdAt",
                  COALESCE(type_role.name,form.default_role,'Member') AS "defaultRole"
           FROM group_join_requests signup
           JOIN church_groups grp ON grp.id=signup.group_id AND grp.department_id=signup.department_id
           LEFT JOIN group_signup_forms form ON form.group_id=grp.id AND form.department_id=grp.department_id
           LEFT JOIN group_type_definitions group_type ON group_type.department_id=grp.department_id AND group_type.legacy_label=grp.group_type
             AND grp.source_system IS NULL AND group_type.archived_at IS NULL AND lower(trim(COALESCE(form.default_role,'Member')))='member'
           LEFT JOIN group_type_role_definitions type_role ON type_role.department_id=group_type.department_id AND type_role.group_type_id=group_type.id
             AND type_role.is_default
          WHERE signup.group_id=$1 AND signup.department_id=$2 AND signup.status='pending'
          ORDER BY signup.created_at,signup.id`,
        [request.params.id, departmentId],
      );
      reply.header("cache-control", "private, no-store");
      return result.rows;
    });

    routes.put<{ Params: { id: string; requestId: string }; Body: { decision: "approved" | "declined" | "waitlisted"; contactId?: string } }>("/api/groups/:id/join-requests/:requestId", { schema: {
      params: { type: "object", required: ["id", "requestId"], properties: { id: { type: "string", format: "uuid" }, requestId: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["decision"], properties: { decision: { type: "string", enum: ["approved", "declined", "waitlisted"] }, contactId: { type: "string", format: "uuid" } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      if (!validateMutation(request, reply)) return reply;
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        const group = await client.query<{ id: string; source_system: string | null }>("SELECT id,source_system FROM church_groups WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.id, departmentId]);
        if (!group.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group not found." }); }
        if (group.rows[0].source_system === "churchtools" || group.rows[0].source_system === "elvanto") { await client.query("ROLLBACK"); return reply.code(403).send({ error: "This group is managed by an external sync." }); }
        const joinRequest = await client.query<{ id: string; first_name: string; last_name: string; email: string; consent_evidence: unknown }>(
          "SELECT id,first_name,last_name,email,consent_evidence FROM group_join_requests WHERE id=$1 AND group_id=$2 AND department_id=$3 AND status='pending' FOR UPDATE",
          [request.params.requestId, request.params.id, departmentId],
        );
        if (!joinRequest.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This join request is no longer pending." }); }
        let contactId: string | null = null;
        const { decision } = request.body;
        const evidence = joinRequest.rows[0].consent_evidence == null ? null : normalizePrivacyConsentEvidence(joinRequest.rows[0].consent_evidence);
        if (decision !== "declined") {
          const destination = decision === "waitlisted" ? "waitlist" : "active";
          const form = await readSignupForm(client, departmentId, request.params.id);
          const findMembership = async (personId: string) => (await client.query<{ status: string }>(
            "SELECT status FROM group_members WHERE group_id=$1 AND contact_id=$2 FOR UPDATE", [request.params.id, personId],
          )).rows[0];
          if (request.body.contactId) {
            const selected = await client.query<{ id: string }>("SELECT id FROM contacts WHERE id=$1 AND department_id=$2 AND lower(email)=lower($3)", [request.body.contactId, departmentId, joinRequest.rows[0].email]);
            if (!selected.rowCount) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "Choose a directory person with the same email address, or leave this blank to create a visitor record." }); }
            contactId = selected.rows[0].id;
          } else {
            const matching = await client.query<{ id: string }>("SELECT id FROM contacts WHERE department_id=$1 AND lower(email)=lower($2) ORDER BY id LIMIT 2", [departmentId, joinRequest.rows[0].email]);
            if (matching.rows.length > 1) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "More than one person uses this email. Select the matching person explicitly before reviewing this application." }); }
            contactId = matching.rows[0]?.id ?? null;
          }
          const membership = contactId ? await findMembership(contactId) : undefined;
          if (membership && membership.status !== destination) {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: "This person already has a different membership status. Review their membership before resolving the application." });
          }
          if (!membership) {
            const defaultTypeRole = form.policy.defaultRole.toLowerCase() === "member"
              ? await readAssignableGroupTypeRole(client, departmentId, request.params.id) : null;
            const capacityError = await checkGroupAdmissionCapacity(client, departmentId, request.params.id, destination,
              form.policy.defaultRole, form.policy);
            if (capacityError) { await client.query("ROLLBACK"); return reply.code(409).send({ error: capacityError }); }
            await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [request.authenticatedUser!.id]);
            if (!contactId) {
              const created = await client.query<{ id: string }>(
                `INSERT INTO contacts (id,department_id,first_name,last_name,email,status) VALUES ($1,$2,$3,$4,$5,'visitor') RETURNING id`,
                [randomUUID(), departmentId, joinRequest.rows[0].first_name, joinRequest.rows[0].last_name, joinRequest.rows[0].email],
              );
              contactId = created.rows[0].id;
              await enqueuePrivacyNotice(client,{departmentId,contactId,email:joinRequest.rows[0].email});
              if (evidence) {
                await recordPrivacyConsent(client,{departmentId,contactId,source:"group-signup",actorUserId:request.authenticatedUser!.id,evidence});
                const { rows: [peopleDates] } = await client.query<{ available: boolean }>(
                  "SELECT to_regclass('public.people_record_person_dates') IS NOT NULL AND 'people-records'=ANY(enabled_modules) AS available FROM departments WHERE id=$1",[departmentId],
                );
                if (evidence.birthDate && peopleDates?.available) {
                  await client.query(
                    "INSERT INTO people_record_person_dates(department_id,contact_id,date_kind,date_value,updated_by) VALUES($1,$2,'birth_date',$3::date,$4) ON CONFLICT(department_id,contact_id,date_kind) DO NOTHING",
                    [departmentId,contactId,evidence.birthDate,request.authenticatedUser!.id],
                  );
                }
              }
              if (await findMembership(contactId)) {
                await client.query("ROLLBACK");
                return reply.code(409).send({ error: "An automatic membership rule conflicts with this application. Review the group's membership rules before retrying." });
              }
            }
            const inserted = await client.query(
              `INSERT INTO group_members (group_id,contact_id,role,status,joined_on,waitlisted_at)
               VALUES($1,$2,$4,$3,CASE WHEN $3='active' THEN CURRENT_DATE END,CASE WHEN $3='waitlist' THEN statement_timestamp() END)
               ON CONFLICT (group_id,contact_id) DO NOTHING RETURNING contact_id`,
              [request.params.id, contactId, destination, form.policy.defaultRole],
            );
            if (inserted.rowCount && defaultTypeRole) await replaceGroupMemberTypeRoles(client, departmentId, request.params.id,
              [{ contactId, groupTypeRoleId: defaultTypeRole.id }]);
            if (!inserted.rowCount && (await findMembership(contactId))?.status !== destination) {
              await client.query("ROLLBACK");
              return reply.code(409).send({ error: "This person's group membership changed. Review it before retrying." });
            }
          }
        }
        await client.query(
          "UPDATE group_join_requests SET status=$3,contact_id=$4,reviewed_at=now(),reviewed_by=$5 WHERE id=$1 AND department_id=$2",
          [request.params.requestId, departmentId, request.body.decision, contactId, request.authenticatedUser!.id],
        );
        await client.query("COMMIT");
        realtime.publish("core:groups:changed", departmentId, { action: request.body.decision });
        return { status: request.body.decision, ...(contactId ? { contactId } : {}) };
      } catch (error) { await client.query("ROLLBACK"); if (error instanceof PrivacyConsentError) return reply.code(error.status).send({error:error.message}); throw error; }
      finally { client.release(); }
    });

    registerPublicGroupWithdrawal(routes, dependencies);

    type SignupConsentInput = { consentRevision?: number; consentAccepted?: boolean; birthDate?: string };
    routes.get<{ Params: { token: string } }>("/api/public/group-signups/:token", { schema: {
      params: { type: "object", required: ["token"], properties: { token: { type: "string", format: "uuid" } } },
    } }, async (request, reply) => {
      if (!isDatabaseReady() || !pool) { reply.code(503).send({ error: "Group registration is temporarily unavailable." }); return reply; }
      const result = await pool!.query<{ department_id: string; name: string; description: string; revision: string | null; questions: unknown[]; heading: string; opensAt: Date | null; closesAt: Date | null; timeZone: string; connectedAdmission: boolean; meetingPlace: Omit<NonNullable<ChurchGroup["meetingPlace"]>, "visibility"> | null }>(
        `SELECT church_group.department_id,church_group.name,church_group.description,
                CASE WHEN jsonb_array_length(form.questions)>0 THEN form.revision ELSE NULL END AS revision,
                COALESCE(form.questions,'[]'::jsonb) AS questions, COALESCE(form.heading,'') AS heading,
                form.opens_at AS "opensAt",form.closes_at AS "closesAt",site.time_zone AS "timeZone",COALESCE(form.connected_admission,false) AS "connectedAdmission",
                  CASE WHEN meeting.group_id IS NOT NULL THEN jsonb_build_object(
                    'name',meeting.place->>'name','street',meeting.place->>'street','postalCode',meeting.place->>'postalCode',
                    'locality',meeting.place->>'locality','country',meeting.place->>'country') ELSE NULL END AS "meetingPlace"
           FROM church_groups church_group JOIN departments site ON site.id=church_group.department_id
           LEFT JOIN group_signup_forms form ON form.group_id=church_group.id AND form.department_id=church_group.department_id
           LEFT JOIN group_meeting_places meeting ON meeting.group_id=church_group.id AND meeting.department_id=church_group.department_id
            AND meeting.public_approval_hash=encode(sha256(convert_to(church_group.public_signup_token::text || ':' || meeting.place::text,'UTF8')),'hex')
          WHERE church_group.public_signup_token=$1 AND church_group.public_signup_enabled=true
            AND church_group.status='active' AND church_group.source_system IS NULL`,
        [request.params.token],
      );
      if (!result.rowCount) return reply.code(404).send({ error: "This group registration link is unavailable." });
      const form = result.rows[0];
      reply.header("cache-control", "private, no-store");
      const { meetingPlace, department_id, ...publicForm } = form;
      const consent = publicConsentTerms(await readPrivacyConsentPolicy(pool,department_id));
      return { ...publicForm, consent, ...(meetingPlace ? { meetingPlace } : {}), timeZone: editableSignupPolicy(defaultSignupPolicy, form.timeZone).timeZone, signupState: signupState(form.opensAt, form.closesAt) };
    });

    routes.post<{ Params: { token: string }; Body: { firstName: string; lastName: string; email: string; formRevision?: string; answers?: Record<string, string> } & SignupConsentInput }>("/api/public/group-signups/:token", { schema: {
      params: { type: "object", required: ["token"], properties: { token: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["firstName", "lastName", "email"], properties: { firstName: { type: "string", minLength: 1, maxLength: 80 }, lastName: { type: "string", minLength: 1, maxLength: 80 }, email: { type: "string", minLength: 3, maxLength: 254, format: "email" }, ...signupAnswerFields, ...publicConsentInputProperties } },
    } }, async (request, reply) => {
      if (!isDatabaseReady() || !pool) { reply.code(503).send({ error: "Group registration is temporarily unavailable." }); return reply; }
      const firstName = request.body.firstName.trim();
      const lastName = request.body.lastName.trim();
      const email = request.body.email.trim().toLocaleLowerCase();
      if (!firstName || !lastName || !email) return reply.code(400).send({ error: "Enter your name and email address." });
      const receipt = createGroupWithdrawalReceipt();
      const client = await pool!.connect();
      let groupId = "";
      let groupDepartmentId = "";
      try {
        await client.query("BEGIN");
        const group = await client.query<{ id: string; department_id: string }>("SELECT id,department_id FROM church_groups WHERE public_signup_token=$1 AND public_signup_enabled=true AND status='active' AND source_system IS NULL FOR SHARE", [request.params.token]);
        if (!group.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Registration is closed for this group." }); }
        groupId = group.rows[0].id;
        groupDepartmentId = group.rows[0].department_id;
        if (!await dependencies.lockDepartmentForWrite(client, groupDepartmentId)) { await client.query("ROLLBACK"); return reply.code(423).send({ error: "This group's location is read-only while it is a redundancy standby or fenced site." }); }
        const policy = await readPrivacyConsentPolicy(client,groupDepartmentId,true);
        const evidence = capturePublicConsent(policy,request.body,await consentCivilDate(client,groupDepartmentId),"group-form");
        const form = await readSignupForm(client, groupDepartmentId, groupId);
        const state = signupState(form.policy.opensAt, form.policy.closesAt);
        if (state !== "open") {
          await client.query("ROLLBACK");
          return reply.code(409).send({ code: "group_signup_window_closed", error: "This group is not accepting applications right now." });
        }
        const captured = captureSignupAnswers(form, request.body.formRevision, request.body.answers);
        if ("error" in captured) {
          await client.query("ROLLBACK");
          return reply.code(captured.status).send({ error: captured.error });
        }
        const existing = await client.query("SELECT 1 FROM group_join_requests WHERE group_id=$1 AND lower(email)=lower($2) AND status='pending'", [groupId, email]);
        if (existing.rowCount) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "A request from this email is already waiting for review." }); }
        const member = await client.query(
          `SELECT 1 FROM group_members membership JOIN contacts person ON person.id=membership.contact_id
            WHERE membership.group_id=$1 AND person.department_id=$3 AND lower(person.email)=lower($2) AND membership.status IN ('active','waitlist')`,
          [groupId, email, groupDepartmentId],
        );
        if (member.rowCount) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "A registration for this email is already on file." }); }
        await client.query(
          "INSERT INTO group_join_requests (id,department_id,group_id,first_name,last_name,email,answer_snapshot,withdrawal_hash,consent_evidence) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb)",
          [randomUUID(), groupDepartmentId, groupId, firstName, lastName, email, JSON.stringify(captured.saved), receipt.hash,evidence ? JSON.stringify(evidence) : null],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        if (error instanceof PrivacyConsentError) return reply.code(error.status).send({error:error.message});
        if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "A request from this email is already waiting for review." });
        throw error;
      } finally { client.release(); }
      realtime.publish("core:groups:changed", groupDepartmentId, { action: "join-requested" });
      return reply.header("Cache-Control", "private, no-store").code(201).send({ status: "pending" as const, withdrawalToken: receipt.secret });
    });

    routes.post<{ Params: { token: string }; Body: { formRevision?: string; answers?: Record<string, string> } & SignupConsentInput }>("/api/public/group-signups/:token/connected", { schema: {
      params: { type: "object", required: ["token"], properties: { token: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, properties: { ...signupAnswerFields,...publicConsentInputProperties } },
    } }, async (request, reply) => {
      if (!isDatabaseReady() || !pool || !dependencies.authenticate) return reply.code(503).send({ error: "Group registration is temporarily unavailable." });
      if (request.headers.authorization) return reply.code(403).send({ error: "Use a personal browser session to join this group." });
      if (!await dependencies.authenticate(request, reply) || !validateMutation(request, reply)) return reply;
      const actor = request.authenticatedUser;
      if (!actor || actor.isServiceUser || !actor.email) return reply.code(403).send({ error: "Use your personal, linked account to join this group." });
      reply.header("cache-control", "private, no-store");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const group = (await client.query<{ id: string; department_id: string }>(
          `SELECT id,department_id FROM church_groups WHERE public_signup_token=$1 AND public_signup_enabled=true
            AND status='active' AND source_system IS NULL FOR UPDATE`, [request.params.token],
        )).rows[0];
        if (!group) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Registration is closed for this group." }); }
        if (!await dependencies.lockDepartmentForWrite(client, group.department_id)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This group's location is read-only while it is a redundancy standby or fenced site." });
        }
        const policy = await readPrivacyConsentPolicy(client,group.department_id,true);
        const form = await readSignupForm(client, group.department_id, group.id);
        if (!form.policy.connectedAdmission || form.policy.defaultRole.trim().toLowerCase() !== "member") {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This group uses reviewed applications. Submit a regular request to join." });
        }
        if (signupState(form.policy.opensAt, form.policy.closesAt) !== "open") {
          await client.query("ROLLBACK");
          return reply.code(409).send({ code: "group_signup_window_closed", error: "This group is not accepting applications right now." });
        }
        const captured = captureSignupAnswers(form, request.body.formRevision, request.body.answers);
        if ("error" in captured) {
          await client.query("ROLLBACK");
          return reply.code(captured.status).send({ error: captured.error });
        }
        const person = (await client.query<{ id: string; first_name: string; last_name: string; email: string }>(
          `SELECT person.id,person.first_name,person.last_name,lower(trim(person.email)) AS email
             FROM department_memberships membership
             JOIN contacts person ON person.id=membership.contact_id AND person.department_id=membership.department_id
            WHERE membership.department_id=$1 AND membership.user_id=$2 AND person.archived_at IS NULL
              AND lower(trim(person.email))=lower(trim($3::text))
            FOR SHARE OF membership,person`,
          [group.department_id, actor.id, actor.email],
        )).rows[0];
        if (!person) {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "Your account is not linked to an eligible person in this location. Submit a regular request instead." });
        }
        const member = (await client.query<{ status: string }>(
          "SELECT status FROM group_members WHERE group_id=$1 AND contact_id=$2 FOR UPDATE", [group.id, person.id],
        )).rows[0];
        if (member?.status === "active") {
          await client.query("COMMIT");
          return { status: "approved" };
        }
        if (member) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "You already have a membership or waitlist place. Ask a group manager before changing it." });
        }
        let birthDate: string | undefined;
        if (policy.publicRequired) {
          const { rows: [accountDate] } = await client.query<{ birthDate: string | null }>(
            "SELECT birthday::text AS \"birthDate\" FROM app_users WHERE id=$1 AND is_enabled AND NOT is_service_user FOR SHARE",[actor.id],
          );
          const { rows: [storage] } = await client.query<{ available: boolean }>(
            "SELECT to_regclass('public.people_record_person_dates') IS NOT NULL AS available",
          );
          const personDate = storage?.available ? (await client.query<{ birthDate: string }>(
            "SELECT date_value::text AS \"birthDate\" FROM people_record_person_dates WHERE department_id=$1 AND contact_id=$2 AND date_kind='birth_date' FOR SHARE",
            [group.department_id,person.id],
          )).rows[0]?.birthDate : undefined;
          if (accountDate?.birthDate && personDate && accountDate.birthDate!==personDate) {
            await client.query("ROLLBACK");
            return reply.code(409).send({error:"Your account and linked person have different birth dates. Submit a regular request for review."});
          }
          birthDate = personDate ?? accountDate?.birthDate ?? undefined;
          if (!birthDate) {
            await client.query("ROLLBACK");
            return reply.code(409).send({error:"Your linked account has no birth date. Submit a regular request for review."});
          }
        }
        const evidence = capturePublicConsent(policy,{consentRevision:request.body.consentRevision,consentAccepted:request.body.consentAccepted,birthDate},
          await consentCivilDate(client,group.department_id),"group-form");
        const waiting = await client.query(
          `SELECT 1 FROM group_members member JOIN contacts person ON person.id=member.contact_id AND person.department_id=$2
            WHERE member.group_id=$1 AND member.status='waitlist' LIMIT 1`, [group.id, group.department_id],
        );
        const defaultTypeRole = await readAssignableGroupTypeRole(client, group.department_id, group.id);
        const capacityError = await checkGroupAdmissionCapacity(client, group.department_id, group.id, "active", "Member", form.policy);
        if (waiting.rowCount || capacityError) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Immediate admission is unavailable. Submit a regular request for review." });
        }
        const pending = await client.query(
          "SELECT 1 FROM group_join_requests WHERE group_id=$1 AND department_id=$2 AND lower(email)=$3 AND status='pending'",
          [group.id, group.department_id, person.email],
        );
        if (pending.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "An application from this email is already awaiting review." });
        }
        await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [actor.id]);
        const inserted = await client.query(
          `INSERT INTO group_members(group_id,contact_id,role,status,joined_on)
           VALUES($1,$2,'Member','active',CURRENT_DATE) ON CONFLICT(group_id,contact_id) DO NOTHING RETURNING contact_id`,
          [group.id, person.id],
        );
        if (!inserted.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Your membership changed. Reload the signup form." });
        }
        if (defaultTypeRole) await replaceGroupMemberTypeRoles(client, group.department_id, group.id,
          [{ contactId: person.id, groupTypeRoleId: defaultTypeRole.id }]);
        await client.query(
          `INSERT INTO group_join_requests(id,department_id,group_id,first_name,last_name,email,status,contact_id,answer_snapshot,reviewed_at,consent_evidence)
           VALUES($1,$2,$3,$4,$5,$6,'approved',$7,$8::jsonb,now(),$9::jsonb)`,
          [randomUUID(), group.department_id, group.id, person.first_name, person.last_name, person.email, person.id, JSON.stringify(captured.saved),evidence ? JSON.stringify(evidence) : null],
        );
        if (evidence) await recordPrivacyConsent(client,{departmentId:group.department_id,contactId:person.id,source:"group-signup",actorUserId:actor.id,evidence});
        await client.query("COMMIT");
        realtime.publish("core:groups:changed", group.department_id, { action: "connected-member-admitted" });
        return reply.code(201).send({ status: "approved" });
      } catch (error) { await client.query("ROLLBACK"); if (error instanceof PrivacyConsentError) return reply.code(error.status).send({error:error.message}); throw error; }
      finally { client.release(); }
    });


    routes.get<{ Params: { id: string } }>("/api/groups/:id/meetings", { schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } } }, async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const result = await pool!.query(
        `SELECT m.id, m.meeting_date::text AS meeting_date, m.title, m.created_at, m.attendance_completed_at,
                count(a.contact_id)::int AS attendee_count,
                count(a.contact_id) FILTER (WHERE a.status='present')::int AS present_count
           FROM group_meetings m LEFT JOIN group_meeting_attendance a ON a.meeting_id=m.id
           JOIN church_groups g ON g.id=m.group_id
          WHERE m.group_id=$1 AND m.department_id=$2 AND g.department_id=$2
            AND smart_church_group_visible(g.id, g.department_id, $3)
          GROUP BY m.id ORDER BY m.meeting_date DESC, m.created_at DESC`,
        [request.params.id, departmentId, request.authenticatedUser!.id],
      );
      reply.header("Cache-Control", "private, no-store");
      return result.rows.map((row) => ({ id: row.id, date: String(row.meeting_date).slice(0, 10), title: row.title, attendeeCount: Number(row.attendee_count), presentCount: Number(row.present_count), completedAt: row.attendance_completed_at }));
    });

    routes.post<{ Params: { id: string }; Body: { date: string; title?: string } }>("/api/groups/:id/meetings", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["date"], properties: { date: { type: "string", format: "date" }, title: { type: "string", maxLength: 160 } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        const group = await client.query("SELECT id,source_system FROM church_groups WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.id, departmentId]);
        if (!group.rowCount) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group not found." }); }
        if (group.rows[0].source_system === "churchtools" || group.rows[0].source_system === "elvanto") { await client.query("ROLLBACK"); return reply.code(403).send({ error: "Imported group attendance is managed in the source system." }); }
        const inserted = await client.query(
          `INSERT INTO group_meetings (id, department_id, group_id, meeting_date, title)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT (group_id,meeting_date,title) WHERE calendar_appointment_id IS NULL DO NOTHING
           RETURNING id,meeting_date::text AS meeting_date,title`,
          [randomUUID(), departmentId, request.params.id, request.body.date, request.body.title?.trim() ?? ""],
        );
        let meeting = inserted.rows[0];
        if (!meeting) {
          meeting = (await client.query("SELECT id,meeting_date::text AS meeting_date,title FROM group_meetings WHERE group_id=$1 AND meeting_date=$2 AND title=$3 AND calendar_appointment_id IS NULL", [request.params.id, request.body.date, request.body.title?.trim() ?? ""])).rows[0];
        } else {
          await client.query(
            `INSERT INTO group_meeting_attendance (meeting_id,contact_id)
             SELECT $1,gm.contact_id FROM group_members gm JOIN contacts c ON c.id=gm.contact_id AND c.department_id=$2 WHERE gm.group_id=$3 AND gm.status='active'
             ON CONFLICT (meeting_id,contact_id) DO NOTHING`,
            [meeting.id, departmentId, request.params.id],
          );
        }
        await client.query("COMMIT");
        return reply.code(inserted.rowCount ? 201 : 200).send({ id: meeting.id, date: String(meeting.meeting_date).slice(0, 10), title: meeting.title });
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    });

    routes.get<{ Params: { id: string }; Querystring: AttendanceReportQuery }>("/api/groups/:id/attendance-report", {
      schema: {
        params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
        querystring: attendanceReportQuery,
      },
    }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      return sendGroupAttendanceReport(pool!, reply, departmentId, request.params.id, request.authenticatedUser!.id, request.query);
    });

    const meetingParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
    const canAddMeetingAttendees = (request: FastifyRequest) =>
      hasLocationPermission(request.activeDepartmentRole ?? null, request.activeDepartmentPermissions ?? null, "groups_manage")
      && canReadPrivateContactDetails(request.activeDepartmentRole ?? null, request.activeDepartmentPermissions ?? null);
    const canCreateMeetingPerson = (request: FastifyRequest) =>
      hasLocationPermission(request.activeDepartmentRole ?? null, request.activeDepartmentPermissions ?? null, "people_manage");
    routes.get<{ Params: { id: string }; Querystring: { withCompletion?: boolean } }>("/api/group-meetings/:id/attendance", { schema: {
      params: meetingParams,
      querystring: { type: "object", properties: { withCompletion: { type: "boolean" } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const result = await pool!.query(
        `SELECT m.attendance_completed_at, g.source_system, g.status AS group_status, a.contact_id, c.first_name, c.last_name, a.status, member.role
           FROM group_meetings m
           JOIN church_groups g ON g.id=m.group_id AND g.department_id=m.department_id
           LEFT JOIN (group_meeting_attendance a JOIN contacts c ON c.id=a.contact_id AND c.department_id=$2)
             ON a.meeting_id=m.id
           LEFT JOIN group_members member ON member.group_id=m.group_id AND member.contact_id=a.contact_id
          WHERE m.id=$1 AND m.department_id=$2 AND smart_church_group_visible(g.id, g.department_id, $3)
          ORDER BY lower(c.last_name),lower(c.first_name)`,
        [request.params.id, departmentId, request.authenticatedUser!.id],
      );
      reply.header("Cache-Control", "private, no-store");
      const attendance = result.rows.filter((row) => row.contact_id).map((row) => ({
        contactId: row.contact_id, firstName: row.first_name, lastName: row.last_name, status: row.status,
        ...(request.query.withCompletion ? { role: row.role } : {}),
      }));
      if (!request.query.withCompletion) return attendance;
      if (!result.rows.length) return reply.code(404).send({ error: "Group meeting not found." });
      const meeting = result.rows[0];
      const canAddAttendees = canAddMeetingAttendees(request) && !meeting.attendance_completed_at
        && !meeting.source_system && meeting.group_status === "active";
      return { attendance, completedAt: meeting.attendance_completed_at, canAddAttendees,
        canCreateAttendees: canAddAttendees && canCreateMeetingPerson(request) };
    });

    function lockGroupMeeting(client: PoolClient, meetingId: string, departmentId: string) {
      return client.query<{ source_system: string | null; group_id: string; attendance_completed_at: Date | string | null }>(
        `SELECT g.source_system, m.group_id, m.attendance_completed_at FROM group_meetings m JOIN church_groups g ON g.id=m.group_id
          WHERE m.id=$1 AND m.department_id=$2 AND g.department_id=$2 FOR UPDATE OF m`,
        [meetingId, departmentId],
      );
    }

    const meetingPeoplePath = "/api/group-meetings/:id/attendance/people";
    async function meetingPeopleDepartment(request: FastifyRequest, reply: FastifyReply) {
      reply.header("Cache-Control", "private, no-store");
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return null;
      if (!canAddMeetingAttendees(request)) {
        reply.code(403).send({ error: "Group management and private People access are required to add attendees." });
        return null;
      }
      return departmentId;
    }

    routes.get<{ Params: { id: string }; Querystring: { search: string } }>(meetingPeoplePath, { schema: {
      params: meetingParams, querystring: { type: "object", additionalProperties: false, required: ["search"],
        properties: { search: { type: "string", minLength: 2, maxLength: 80 } } },
    } }, async (request, reply) => {
      const departmentId = await meetingPeopleDepartment(request, reply);
      if (!departmentId) return reply;
      const search = request.query.search.trim();
      if (search.length < 2) return { people: [] };
      const meeting = (await pool!.query(
        `SELECT m.attendance_completed_at,g.status,g.source_system FROM group_meetings m
          JOIN church_groups g ON g.id=m.group_id AND g.department_id=m.department_id
          WHERE m.department_id=$1 AND m.id=$2`, [departmentId, request.params.id],
      )).rows[0];
      if (!meeting) return reply.code(404).send({ error: "Group meeting not found." });
      if (meeting.source_system || meeting.status !== "active" || meeting.attendance_completed_at) {
        return reply.code(409).send({ error: "Attendees can be added only to an open meeting in an active local group." });
      }
      const people = await pool!.query(
        `SELECT c.id,c.first_name AS "firstName",c.last_name AS "lastName"
          FROM contacts c WHERE c.department_id=$1 AND c.archived_at IS NULL AND c.status IN ('member','visitor')
            AND (strpos(lower(concat_ws(' ',c.first_name,c.last_name)),lower($3))>0
              OR strpos(lower(concat_ws(' ',c.last_name,c.first_name)),lower($3))>0)
            AND NOT EXISTS(SELECT 1 FROM group_meeting_attendance a WHERE a.meeting_id=$2 AND a.contact_id=c.id)
          ORDER BY lower(c.last_name),lower(c.first_name),c.id LIMIT 20`, [departmentId, request.params.id, search],
      );
      return { people: people.rows };
    });

    type MeetingAttendeeInput = { contactId?: string; joinGroup: boolean; newVisitor?: { firstName: string; lastName: string; email?: string } & CreationConsentInput };
    routes.post<{ Params: { id: string }; Body: MeetingAttendeeInput }>(meetingPeoplePath, { schema: {
      params: meetingParams, body: { type: "object", additionalProperties: false, required: ["joinGroup"],
        oneOf: [{ required: ["contactId"] }, { required: ["newVisitor"] }],
        properties: {
          contactId: { type: "string", format: "uuid" }, joinGroup: { type: "boolean" },
          newVisitor: { type: "object", additionalProperties: false, required: ["firstName", "lastName"], properties: {
            firstName: { type: "string", minLength: 1, maxLength: 80 }, lastName: { type: "string", minLength: 1, maxLength: 80 },
            email: { type: "string", maxLength: 254, pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" }, ...creationConsentProperties,
          } },
        } },
    } }, async (request, reply) => {
      const departmentId = await meetingPeopleDepartment(request, reply);
      if (!departmentId || !(request.body.newVisitor ? validatePersonCreationMutation(dependencies,request,reply) : validateMutation(request,reply))) return reply;
      const { id } = request.params;
      let { contactId } = request.body;
      const { joinGroup, newVisitor } = request.body;
      if (newVisitor && !canCreateMeetingPerson(request)) {
        return reply.code(403).send({ error: "People management access is required to create a visitor." });
      }
      const firstName = newVisitor?.firstName.trim();
      const lastName = newVisitor?.lastName.trim();
      const email = newVisitor?.email?.trim() || null;
      if (newVisitor && (!firstName || !lastName || /[\u0000-\u001f\u007f]/.test(firstName + lastName))) {
        return reply.code(400).send({ error: "Enter the visitor’s first and last names as single lines of text." });
      }
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        if (!await dependencies.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        if (newVisitor) {
          // Serialize this workflow's duplicate check across desks in one location.
          await client.query("SELECT pg_advisory_xact_lock(hashtext('check-in-visitor'),hashtext($1::uuid::text))", [departmentId]);
        }
        // Group first, matching membership and Calendar meeting creation lock order.
        const { rows: [group] } = await client.query<{ id: string; status: string; source_system: string | null }>(
          `SELECT g.id,g.status,g.source_system FROM group_meetings m
            JOIN church_groups g ON g.id=m.group_id AND g.department_id=m.department_id
            WHERE m.department_id=$1 AND m.id=$2 FOR UPDATE OF g`, [departmentId, id],
        );
        const meeting = (await lockGroupMeeting(client, id, departmentId)).rows[0];
        if (!group || !meeting || meeting.group_id !== group.id) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Group meeting not found." });
        }
        if (group.source_system || group.status !== "active" || meeting.attendance_completed_at) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Attendees can be added only to an open meeting in an active local group." });
        }
        if (newVisitor) {
          const { rows: collisions } = await client.query<{ id: string; firstName: string; lastName: string; eligible: boolean }>(
            `SELECT c.id,c.first_name AS "firstName",c.last_name AS "lastName",
                (c.archived_at IS NULL AND c.status IN ('member','visitor') AND NOT EXISTS
                  (SELECT 1 FROM group_meeting_attendance a WHERE a.meeting_id=$5 AND a.contact_id=c.id)) AS eligible
              FROM contacts c WHERE c.department_id=$1 AND
                ((lower(btrim(c.first_name))=lower($2) AND lower(btrim(c.last_name))=lower($3))
                  OR ($4::text IS NOT NULL AND lower(btrim(c.email))=lower($4)))
              ORDER BY eligible DESC,c.id LIMIT 20`, [departmentId, firstName, lastName, email, id],
          );
          if (collisions.length) {
            await client.query("ROLLBACK");
            const people = collisions.filter((candidate) => candidate.eligible).map(({ id, firstName, lastName }) => ({ id, firstName, lastName }));
            return reply.code(409).send({ people, error: people.length
              ? "A matching person exists. Select their profile to mark attendance."
              : "A matching profile is already listed or unavailable. Review the meeting roster or People before creating another profile." });
          }
          const preparedConsent = await prepareCreationConsent(client,request,departmentId,newVisitor);
          contactId = randomUUID();
          await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [request.authenticatedUser!.id]);
          await client.query("INSERT INTO contacts(id,department_id,first_name,last_name,email,status) VALUES($1,$2,$3,$4,$5,'visitor')",
            [contactId, departmentId, firstName, lastName, email]);
          await writeCreationConsent(client,departmentId,contactId,request,preparedConsent);
          await enqueuePrivacyNotice(client,{departmentId,contactId,email});
        } else {
          const person = await client.query("SELECT id FROM contacts WHERE department_id=$1 AND id=$2 AND archived_at IS NULL AND status IN ('member','visitor') FOR SHARE",
            [departmentId, contactId]);
          if (!person.rowCount) {
            await client.query("ROLLBACK");
            return reply.code(404).send({ error: "Eligible person not found at this location." });
          }
        }
        const added = await client.query(`INSERT INTO group_meeting_attendance(meeting_id,contact_id,status)
          VALUES($1,$2,'present') ON CONFLICT(meeting_id,contact_id) DO NOTHING RETURNING contact_id`, [id, contactId]);
        if (!added.rowCount) {
          await client.query("COMMIT");
          return { added: false, joinedGroup: false };
        }
        let joinedGroup = false;
        if (joinGroup || newVisitor) {
          const { rows: [member] } = await client.query<{ status: string; role: string }>(
            "SELECT status,role FROM group_members WHERE group_id=$1 AND contact_id=$2 FOR UPDATE", [group.id, contactId],
          );
          if (newVisitor && member && !joinGroup) {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: "An automatic rule would add this visitor to the group. Choose group membership explicitly or review the rule in Groups." });
          }
          if (member && member.status !== "active") {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: "This person already has a different membership status. Choose meeting attendance only or review their membership in Groups." });
          }
          if (joinGroup && (!member || newVisitor)) {
            const form = await readSignupForm(client, departmentId, group.id);
            const defaultTypeRole = !member && form.policy.defaultRole.toLowerCase() === "member"
              ? await readAssignableGroupTypeRole(client, departmentId, group.id) : null;
            const capacity = await checkGroupAdmissionCapacity(client, departmentId, group.id, "active",
              member?.role ?? form.policy.defaultRole, form.policy, member ? contactId : undefined);
            if (capacity) {
              await client.query("ROLLBACK");
              return reply.code(409).send({ error: capacity });
            }
            if (!member) {
              await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [request.authenticatedUser!.id]);
              const inserted = await client.query<{ contact_id: string }>(`INSERT INTO group_members(group_id,contact_id,role,status,joined_on)
                VALUES($1,$2,$3,'active',CURRENT_DATE) ON CONFLICT(group_id,contact_id) DO NOTHING RETURNING contact_id`,
                [group.id, contactId, form.policy.defaultRole]);
              if (!inserted.rowCount) {
                await client.query("ROLLBACK");
                return reply.code(409).send({ error: "This person’s group membership changed. Reload the roster and try again." });
              }
              if (defaultTypeRole) await replaceGroupMemberTypeRoles(client, departmentId, group.id,
                [{ contactId: inserted.rows[0].contact_id, groupTypeRoleId: defaultTypeRole.id }]);
            }
            joinedGroup = true;
          }
        }
        await client.query("COMMIT");
        if (newVisitor) realtime.publish("core:contacts:changed", departmentId, { contactId, action: "meeting-visitor-created" });
        realtime.publish("core:groups:changed", departmentId, { action: "meeting-attendee-added" });
        return reply.code(201).send({ added: true, joinedGroup });
      } catch (error) { await client.query("ROLLBACK"); if (error instanceof PrivacyConsentError) return reply.code(error.status).send({error:error.message}); throw error; }
      finally { client.release(); }
    });

    routes.get<{ Params: { id: string } }>("/api/group-meetings/:id/attendance/completion-feedback", { schema: { params: meetingParams } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const meeting = (await pool!.query<{ source_system: string | null; group_id: string }>(
        `SELECT g.source_system,m.group_id FROM group_meetings m JOIN church_groups g ON g.id=m.group_id AND g.department_id=m.department_id
          WHERE m.id=$1 AND m.department_id=$2`,
        [request.params.id, departmentId],
      )).rows[0];
      if (!meeting) return reply.code(404).send({ error: "Group meeting not found." });
      if (meeting.source_system === "churchtools" || meeting.source_system === "elvanto") return reply.code(403).send({ error: "Imported group attendance is managed in the source system." });
      reply.header("cache-control", "private, no-store");
      if (!isServerModuleEnabled("group-operations") || !await groupFeedbackEnabled(pool!, departmentId)) return { feedback: null };
      return { feedback: await readGroupLeaderFeedback(pool!, { meetingId: request.params.id, groupId: meeting.group_id, departmentId }) };
    });

    routes.put<{ Params: { id: string }; Body: { completed: boolean; expectedCompletedAt: string | null; feedback?: CompletionFeedback } }>("/api/group-meetings/:id/attendance/completion", { schema: {
      params: meetingParams,
      body: { type: "object", additionalProperties: false, required: ["completed", "expectedCompletedAt"], properties: {
        completed: { type: "boolean" }, expectedCompletedAt: { type: ["string", "null"], format: "date-time" }, feedback: completionFeedbackSchema,
      } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      if (!validateMutation(request, reply)) return reply;
      const { feedback } = request.body;
      if (feedback && !request.body.completed) return reply.code(400).send({ error: "Submit leader feedback when completing a meeting." });
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        const meeting = (await lockGroupMeeting(client, request.params.id, departmentId)).rows[0];
        if (!meeting) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group meeting not found." }); }
        if (meeting.source_system === "churchtools" || meeting.source_system === "elvanto") {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "Imported group attendance is managed in the source system." });
        }
        const completedAt = meeting.attendance_completed_at ? new Date(meeting.attendance_completed_at).toISOString() : null;
        const expected = request.body.expectedCompletedAt ? new Date(request.body.expectedCompletedAt).toISOString() : null;
        if (Boolean(completedAt) === request.body.completed) {
          if (feedback) {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: "This meeting was already completed. Reload attendance before continuing." });
          }
          await client.query("COMMIT");
          return { completedAt };
        }
        if (completedAt !== expected) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Group meeting completion changed. Reload attendance and try again." });
        }
        if (feedback) {
          if (!isServerModuleEnabled("group-operations") || !await groupFeedbackEnabled(client, departmentId)) {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: "Leader feedback is unavailable for this location." });
          }
          const failure = await saveGroupLeaderFeedback(client, { meetingId: request.params.id, groupId: meeting.group_id, departmentId }, feedback,
            request.authenticatedUser?.id ?? null, feedback);
          if (failure) {
            await client.query("ROLLBACK");
            return reply.code(failure.status).send({ error: failure.error });
          }
        }
        const updated = await client.query(
          `UPDATE group_meetings SET attendance_completed_at=CASE WHEN $2 THEN date_trunc('milliseconds', clock_timestamp()) ELSE NULL END
            WHERE id=$1 RETURNING attendance_completed_at`,
          [request.params.id, request.body.completed],
        );
        await client.query("COMMIT");
        realtime.publish("core:groups:changed", departmentId, {
          action: request.body.completed ? "meeting-completed" : "meeting-reopened",
        });
        if (feedback) realtime.publish("module:group-operations:changed", departmentId, {
          action: "meeting_feedback_saved",
        });
        return { completedAt: updated.rows[0].attendance_completed_at };
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    });


    const groupAttendanceStatuses = ["present", "absent", "excused"] as const;
    type GroupAttendanceStatus = typeof groupAttendanceStatuses[number];
    routes.put<{ Params: { id: string }; Body: { attendance: { contactId: string; status: GroupAttendanceStatus; expectedStatus?: GroupAttendanceStatus }[] } }>("/api/group-meetings/:id/attendance", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["attendance"], properties: { attendance: { type: "array", maxItems: 2000, items: { type: "object", additionalProperties: false, required: ["contactId", "status"], properties: { contactId: { type: "string", format: "uuid" }, status: { type: "string", enum: groupAttendanceStatuses }, expectedStatus: { type: "string", enum: groupAttendanceStatuses } } } } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "groups_manage");
      if (!departmentId) return reply;
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        const meeting = (await lockGroupMeeting(client, request.params.id, departmentId)).rows[0];
        if (!meeting) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Group meeting not found." }); }
        if (meeting.source_system === "churchtools" || meeting.source_system === "elvanto") {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "Imported group attendance is managed in the source system." });
        }
        if (meeting.attendance_completed_at) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "This group meeting is completed. Reload attendance and reopen it to make changes." });
        }
        const contactIds = request.body.attendance.map((item) => item.contactId);
        if (new Set(contactIds).size !== contactIds.length) { await client.query("ROLLBACK"); return reply.code(400).send({ error: "Each person can only appear once." }); }
        for (const item of request.body.attendance) {
          const saved = await client.query(
            `UPDATE group_meeting_attendance a SET status=$3,updated_at=now()
               FROM contacts c
              WHERE a.meeting_id=$1 AND a.contact_id=$2 AND c.id=a.contact_id AND c.department_id=$5
                AND ($4::text IS NULL OR a.status=$4)
              RETURNING a.contact_id`,
            [request.params.id, item.contactId, item.status, item.expectedStatus ?? null, departmentId],
          );
          if (!saved.rowCount) {
            await client.query("ROLLBACK");
            if (item.expectedStatus) return reply.code(409).send({ error: "Attendance changed while you were editing. Reload attendance and try again." });
            return reply.code(400).send({ error: "Attendance includes someone who was not on this meeting's group roster." });
          }
        }
        await client.query("COMMIT");
        if (contactIds.length) realtime.publish("core:groups:changed", departmentId, { action: "meeting-attendance-updated" });
        return { saved: true };
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    });

    const bookableResourceBodySchema = { type: "object", additionalProperties: false, required: ["name", "category", "requiresApproval", "active"], properties: {
      name: { type: "string", minLength: 1, maxLength: 120 }, category: { type: "string", enum: ["room", "vehicle", "equipment", "other"] },
      description: { type: "string", maxLength: 1000 }, location: { type: "string", maxLength: 160 }, capacity: { type: "integer", minimum: 1, maximum: 10000 },
      requiresApproval: { type: "boolean" }, active: { type: "boolean" },
    } };

    routes.get("/api/resources", async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const canManageBookings = isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler"));
      const result = await pool!.query<BookableResourceRow>(
        `SELECT id, name, category, description, location, capacity, requires_approval, calendar_required, manager_booking_only, intake_only, active, source_system
           FROM bookable_resources WHERE department_id=$1 AND (active OR $3)
             AND can_view_bookable_resource(department_id,visibility_group_id,$2,$3)
           ORDER BY active DESC, category, lower(name)`,
        [departmentId, request.authenticatedUser!.id, canManageBookings],
      );
      return result.rows.map((row) => ({
        ...mapBookableResource(row), canRequestBooking: !row.intake_only && (!row.manager_booking_only || canManageBookings),
      }));
    });

    routes.post<{ Body: { name: string; category: BookableResource["category"]; description?: string; location?: string; capacity?: number; requiresApproval: boolean; active: boolean } }>("/api/resources", { schema: { body: bookableResourceBodySchema } }, async (request, reply) => {
      const departmentId = await department(request, reply, "resources_manage");
      if (!departmentId) return reply;
      const name = request.body.name.trim();
      if (!name) return reply.code(400).send({ error: "Enter a resource name." });
      try {
        const result = await pool!.query<BookableResourceRow>(
          `INSERT INTO bookable_resources (id, department_id, name, category, description, location, capacity, requires_approval, active)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           RETURNING id, name, category, description, location, capacity, requires_approval, calendar_required, manager_booking_only, active`,
          [randomUUID(), departmentId, name, request.body.category, request.body.description?.trim() ?? "", request.body.location?.trim() ?? "", request.body.capacity ?? null, request.body.requiresApproval, request.body.active],
        );
        return reply.code(201).send(mapBookableResource(result.rows[0]));
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "A resource with that name already exists." });
        throw error;
      }
    });

    routes.put<{ Params: { id: string }; Body: { name: string; category: BookableResource["category"]; description?: string; location?: string; capacity?: number; requiresApproval: boolean; active: boolean } }>("/api/resources/:id", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } }, body: bookableResourceBodySchema,
    } }, async (request, reply) => {
      const departmentId = await department(request, reply, "resources_manage");
      if (!departmentId) return reply;
      const existing = await pool!.query("SELECT source_system FROM bookable_resources WHERE id=$1 AND department_id=$2", [request.params.id, departmentId]);
      if (!existing.rowCount) return reply.code(404).send({ error: "Resource not found." });
      if (existing.rows[0].source_system === "churchtools") return reply.code(403).send({ error: "This resource is managed by ChurchTools. Edit it there and sync again." });
      const name = request.body.name.trim();
      if (!name) return reply.code(400).send({ error: "Enter a resource name." });
      try {
        const result = await pool!.query<BookableResourceRow>(
          `UPDATE bookable_resources SET name=$3, category=$4, description=$5, location=$6, capacity=$7, requires_approval=$8, active=$9, updated_at=now()
            WHERE id=$1 AND department_id=$2 RETURNING id, name, category, description, location, capacity, requires_approval, calendar_required, manager_booking_only, active, source_system`,
          [request.params.id, departmentId, name, request.body.category, request.body.description?.trim() ?? "", request.body.location?.trim() ?? "", request.body.capacity ?? null, request.body.requiresApproval, request.body.active],
        );
        if (!result.rowCount) return reply.code(404).send({ error: "Resource not found." });
        return mapBookableResource(result.rows[0]);
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "23505") return reply.code(409).send({ error: "A resource with that name already exists." });
        throw error;
      }
    });

    routes.delete<{ Params: { id: string } }>("/api/resources/:id", { schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } } }, async (request, reply) => {
      const departmentId = await department(request, reply, "resources_manage");
      if (!departmentId) return reply;
      const existing = await pool!.query("SELECT source_system FROM bookable_resources WHERE id=$1 AND department_id=$2", [request.params.id, departmentId]);
      if (!existing.rowCount) return reply.code(404).send({ error: "Resource not found." });
      if (existing.rows[0].source_system === "churchtools") return reply.code(403).send({ error: "This resource is managed by ChurchTools. Remove it there and sync again." });
      const result = await pool!.query("UPDATE bookable_resources SET active=false, updated_at=now() WHERE id=$1 AND department_id=$2 AND active=true RETURNING id", [request.params.id, departmentId]);
      if (!result.rowCount) return reply.code(404).send({ error: "Resource not found." });
      return { archived: true };
    });

    routes.get("/api/resource-bookings", async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const result = await pool!.query<BookingRow>(
        `SELECT b.id, b.resource_id, r.name AS resource_name, b.requested_by, COALESCE(u.display_name,b.requester_actor_name,'Unknown requester') AS requester_name,
                b.purpose, b.starts_at, b.ends_at, b.status, b.is_intake_request, b.created_at
           FROM resource_bookings b JOIN bookable_resources r ON r.id=b.resource_id LEFT JOIN app_users u ON u.id=b.requested_by
          WHERE b.department_id=$1 AND b.ends_at > now() - interval '30 days' AND b.starts_at < now() + interval '6 months'
            AND (b.requested_by=$2 OR can_view_bookable_resource(r.department_id,r.visibility_group_id,$2,$3))
          ORDER BY b.starts_at, r.name`, [departmentId, request.authenticatedUser!.id, isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler"))]);
      return result.rows.map(mapBooking);
    });

    routes.post<{ Body: { resourceId: string; purpose: string; startsAt: string; endsAt: string } }>("/api/resource-bookings", { schema: { body: {
      type: "object", additionalProperties: false, required: ["resourceId", "purpose", "startsAt", "endsAt"], properties: {
        resourceId: { type: "string", format: "uuid" }, purpose: { type: "string", minLength: 1, maxLength: 240 },
        startsAt: { type: "string", format: "date-time" }, endsAt: { type: "string", format: "date-time" },
      },
    } } }, async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const startsAt = new Date(request.body.startsAt);
      const endsAt = new Date(request.body.endsAt);
      if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt <= new Date() || endsAt <= startsAt) return reply.code(400).send({ error: "Choose a future start and an end time after it." });
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        const resource = await lockResourceBookingPolicy(client, departmentId, request.body.resourceId);
        if (!resource?.active) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "This resource is not available for booking." }); }
        if (!await canViewResource(client, departmentId, resource.visibility_group_id, request.authenticatedUser!.id,
          isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler")))) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "This resource is not available for booking." });
        }
        if (resource.intake_only) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "Request an intake resource from Resource Scheduler." }); }
        if (resource.calendar_required) { await client.query("ROLLBACK"); return reply.code(409).send({ error: resourceCalendarRequired }); }
        if (resource.manager_booking_only && !isResourceBookingManager(request, isServerModuleEnabled("resource-scheduler"))) {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: resourceManagerRequired });
        }
        const schedulerCapacity = await hasResourceSchedulerCapacityGuard(client);
        if (!schedulerCapacity) {
          const conflicts = await client.query(
            `SELECT id FROM resource_bookings WHERE department_id=$1 AND resource_id=$2 AND status IN ('requested','approved')
               AND starts_at < $4 AND ends_at > $3 LIMIT 1`,
            [departmentId, request.body.resourceId, startsAt.toISOString(), endsAt.toISOString()],
          );
          if (conflicts.rowCount) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This resource is already requested or booked during that time." }); }
        }
        const schedulerColumns = schedulerCapacity ? ", lead_in_minutes, cleanup_minutes" : "";
        const schedulerValues = schedulerCapacity
          ? `, COALESCE((SELECT default_lead_in_minutes FROM resource_scheduler_settings WHERE department_id=$2 AND resource_id=$3),0)
             , COALESCE((SELECT default_cleanup_minutes FROM resource_scheduler_settings WHERE department_id=$2 AND resource_id=$3),0)`
          : "";
        const result = await client.query<BookingRow>(
          `INSERT INTO resource_bookings (id, department_id, resource_id, requested_by, purpose, starts_at, ends_at, status${schedulerColumns})
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8${schedulerValues})
           RETURNING id, resource_id, $9::text AS resource_name, requested_by, $10::text AS requester_name, purpose, starts_at, ends_at, status, created_at`,
          [randomUUID(), departmentId, request.body.resourceId, request.authenticatedUser!.id, request.body.purpose.trim(), startsAt.toISOString(), endsAt.toISOString(), resource.requires_approval ? "requested" : "approved", resource.name, request.authenticatedUser!.displayName],
        );
        if (result.rows[0].status === "requested") {
          await recordPendingResourceBookingRequest(client, departmentId, request.authenticatedUser!.id, [result.rows[0].id]);
        }
        await client.query("COMMIT");
        return reply.code(201).send(mapBooking(result.rows[0]));
      } catch (error) {
        await client.query("ROLLBACK");
        if (error && typeof error === "object" && "code" in error && error.code === "23P01") {
          return reply.code(409).send({ error: "This resource booking conflicts with other reservations or exceeds available units." });
        }
        throw error;
      } finally { client.release(); }
    });

    routes.put<{ Params: { id: string }; Body: { status: "approved" | "declined" | "cancelled" } }>("/api/resource-bookings/:id/status", { schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { type: "object", additionalProperties: false, required: ["status"], properties: { status: { type: "string", enum: ["approved", "declined", "cancelled"] } } },
    } }, async (request, reply) => {
      const departmentId = await department(request, reply);
      if (!departmentId) return reply;
      const isAdmin = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("resources_manage");
      const client = await pool!.connect();
      try {
        await client.query("BEGIN");
        const existing = await client.query("SELECT resource_id, requested_by, status, is_intake_request FROM resource_bookings WHERE id=$1 AND department_id=$2 FOR UPDATE", [request.params.id, departmentId]);
        const booking = existing.rows[0];
        if (!booking) { await client.query("ROLLBACK"); return reply.code(404).send({ error: "Booking not found." }); }
        if (request.body.status === "cancelled") {
          if (!isAdmin && booking.requested_by !== request.authenticatedUser!.id) { await client.query("ROLLBACK"); return reply.code(403).send({ error: "You can only cancel your own booking." }); }
          if (booking.status === "cancelled" || booking.status === "declined") { await client.query("ROLLBACK"); return reply.code(409).send({ error: "This booking is already closed." }); }
        } else if (!isAdmin || booking.status !== "requested") {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "Resource management permission is required to approve or decline a pending request." });
        }
        if (request.body.status === "approved" && booking.is_intake_request) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Assign a specific resource before approving this request." });
        }
        if (request.body.status === "approved" && !await hasResourceSchedulerCapacityGuard(client)) {
          await lockResourceBookingKey(client, departmentId, booking.resource_id);
          const conflict = await client.query(
            `SELECT id FROM resource_bookings WHERE department_id=$1 AND resource_id=$2 AND id<>$3 AND status='approved'
               AND starts_at < (SELECT ends_at FROM resource_bookings WHERE id=$3) AND ends_at > (SELECT starts_at FROM resource_bookings WHERE id=$3) LIMIT 1`,
            [departmentId, booking.resource_id, request.params.id],
          );
          if (conflict.rowCount) { await client.query("ROLLBACK"); return reply.code(409).send({ error: "Another booking has already been approved for this time." }); }
        }
        await client.query("UPDATE resource_bookings SET status=$3, updated_at=now() WHERE id=$1 AND department_id=$2", [request.params.id, departmentId, request.body.status]);
        await recordResourceBookingDecision(client, departmentId, request.params.id, request.authenticatedUser!.id, request.body.status);
        await client.query("COMMIT");
        return { updated: true, status: request.body.status };
      } catch (error) {
        await client.query("ROLLBACK");
        if (error && typeof error === "object" && "code" in error && error.code === "23P01") {
          return reply.code(409).send({ error: "This resource booking conflicts with other reservations or exceeds available units." });
        }
        throw error;
      } finally { client.release(); }
    });


  });
}

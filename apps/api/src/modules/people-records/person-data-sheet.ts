import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { accessiblePeopleGroups, visibleProfileHistory } from "./profile-history.js";

type Db = Pick<PoolClient,"query">;
type Grant = { role: string; permissions: string[]; module_permissions: Record<string,string[]>;
  modules: string[]; user_language: string };
type ReportValue = string | number | boolean | null | string[] | Record<string, unknown>;
type ReportRow = Record<string, ReportValue>;
type Section = { id: string; status: "available" | "restricted" | "unavailable"; rows: ReportRow[];
  truncated: boolean; notice?: string };
type Query = { id: string; sql: string; values: unknown[]; allowed?: boolean; module?: string; tables?: string[]; notice?: string };
const rowLimit = 250;
const byteLimit = 256_000;
const uuid = { type: "string", format: "uuid" } as const;
const date = { type: "string", format: "date" } as const;

async function readGrant(db: Db, request: FastifyRequest, departmentId: string): Promise<Grant | null> {
  const actor = request.authenticatedUser;
  if (!actor || actor.isServiceUser || (actor.role !== "server_admin" && !actor.serverPermissions.includes("server_manage"))) return null;
  const { rows: [grant] } = await db.query<Grant>(
    `SELECT membership.role,membership.permissions,membership.module_permissions,account.language AS user_language,
       ARRAY(SELECT installed.module_id FROM installation_modules installed
          WHERE installed.installation_id=location.installation_id
            AND (installed.required OR NOT installed.client_managed
              OR (installed.enabled AND installed.module_id=ANY(location.enabled_modules)))) AS modules
       FROM app_users account JOIN department_memberships membership ON membership.user_id=account.id
       JOIN departments location ON location.id=membership.department_id
       WHERE account.id=$1 AND location.id=$2 AND account.is_enabled AND NOT account.is_demo_account AND NOT account.is_service_user
         AND NOT (account.must_change_password AND account.can_change_password)
         AND (account.role='server_admin' OR 'server_manage'=ANY(account.server_permissions))
         AND (membership.role='site_admin' OR 'people_view_private'=ANY(membership.permissions) OR 'people_manage'=ANY(membership.permissions))`,
    [actor.id,departmentId],
  );
  return grant ?? null;
}

export async function canAccessPersonDataSheet(db: Db, request: FastifyRequest, departmentId: string) {
  return Boolean(await readGrant(db,request,departmentId));
}

function permission(grant: Grant, name: string) {
  return grant.role==="site_admin" || grant.permissions.includes(name);
}

async function readSection(db: Db, grant: Grant, definition: Query): Promise<Section> {
  const { id, sql, values, allowed=true, module, tables=[], notice } = definition;
  const unavailable = (status: Section["status"]): Section => ({ id,status,rows:[],truncated:false,notice });
  if (!allowed) return unavailable("restricted");
  if (module && !grant.modules.includes(module)) return unavailable("unavailable");
  if (tables.length) {
    const { rows:[storage] } = await db.query<{ present:boolean }>(
      "SELECT bool_and(to_regclass('public.'||table_name) IS NOT NULL) AS present FROM unnest($1::text[]) table_name", [tables],
    );
    if (!storage?.present) return unavailable("unavailable");
  }
  const { rows } = await db.query<ReportRow>(`SELECT * FROM (${sql}) AS report_rows LIMIT ${rowLimit+1}`,values);
  let bytes=0;
  const result:ReportRow[]=[];
  for (const row of rows.slice(0,rowLimit)) {
    bytes+=Buffer.byteLength(JSON.stringify(row));
    if (bytes>byteLimit) break;
    result.push(row);
  }
  return { id,status:"available",rows:result,truncated:result.length<rows.length,notice };
}

function reportSections(departmentId:string,contactId:string,actorId:string,grant:Grant,from:string|null,through:string|null): Query[] {
  const person=[departmentId,contactId];
  const period=[...person,from,through];
  const manager=permission(grant,"people_manage");
  const eventManager=permission(grant,"events_manage");
  const resourcesManager=permission(grant,"resources_manage");
  const groupManager=permission(grant,"groups_manage") || (grant.module_permissions?.["group-hierarchy"]??[]).includes("manage");
  const groupValues=[...person,groupManager,actorId];
  const groupPeriod=[...groupValues,from,through];
  const groupAccess=accessiblePeopleGroups(3,4);
  const within=(column:string,first=3,last=4)=>`($${first}::date IS NULL OR ${column}>=$${first}::date) AND ($${last}::date IS NULL OR ${column}<$${last}::date+1)`;
  return [
    { id:"profile",values:person,sql:`SELECT c.first_name AS "firstName",c.last_name AS "lastName",c.email,c.phone,c.status,
      c.postal_address->>'street' AS street,c.postal_address->>'additionalLine' AS "additionalLine",
      c.postal_address->>'city' AS city,c.postal_address->>'region' AS region,
      c.postal_address->>'postalCode' AS "postalCode",c.postal_address->>'country' AS country,
      c.map_latitude AS "mapLatitude",c.map_longitude AS "mapLongitude",
      c.created_at AS "createdAt",c.updated_at AS "updatedAt",c.archived_at AS "archivedAt",c.source_system AS "sourceSystem"
      FROM contacts c WHERE c.department_id=$1 AND c.id=$2` },
    { id:"customFields",values:[...person,manager],notice:manager?undefined:"managerFieldsHidden",sql:`SELECT f.label,f.field_type AS type,f.active,v.value,v.updated_at AS "updatedAt"
      FROM people_record_values v JOIN people_record_fields f ON f.id=v.field_id AND f.department_id=v.department_id
      WHERE v.department_id=$1 AND v.contact_id=$2 AND ($3::boolean OR f.visibility='private_people')
      ORDER BY f.position,f.label,f.id` },
    { id:"dates",values:person,sql:`SELECT date_kind AS type,date_value::text AS date,updated_at AS "updatedAt"
      FROM people_record_person_dates WHERE department_id=$1 AND contact_id=$2 ORDER BY date_kind` },
    { id:"consents",values:period,sql:`SELECT purpose,status,source,captured_at AS "capturedAt",expires_at::text AS "expiresAt",notes
      FROM people_record_consents WHERE department_id=$1 AND contact_id=$2 AND ${within("captured_at")}
      ORDER BY captured_at DESC,id` },
    { id:"notes",values:[...period,manager],notice:manager?"reviewText":"managerNotesHidden",sql:`SELECT body AS note,visibility,created_at AS "createdAt",edited_at AS "editedAt",archived_at AS "archivedAt"
      FROM people_record_private_notes WHERE department_id=$1 AND contact_id=$2 AND ($5::boolean OR visibility='private_people')
      AND ${within("created_at")} ORDER BY created_at DESC,id` },
    { id:"relationships",values:[...person,manager],notice:"counterpartsHidden",sql:`SELECT CASE WHEN r.person_id=$2 THEN COALESCE(kind.label,r.relationship) ELSE COALESCE(kind.reverse_label,r.relationship) END AS relationship,
      r.created_at AS "createdAt" FROM people_record_relationships r LEFT JOIN people_record_relationship_types kind
      ON kind.department_id=r.department_id AND kind.id=r.relationship_type_id
      WHERE r.department_id=$1 AND ($2=person_id OR $2=related_person_id)
        AND ($3::boolean OR r.relationship_type_id IS NULL OR kind.visibility='private_people') ORDER BY r.created_at DESC,r.id` },
    { id:"household",values:person,notice:"counterpartsHidden",sql:`SELECT member.added_at AS "createdAt",true AS linked
      FROM people_record_household_members member JOIN people_record_households household
      ON household.id=member.household_id AND household.department_id=member.department_id
      WHERE member.department_id=$1 AND member.contact_id=$2` },
    { id:"attachments",values:[...person,manager],notice:"attachmentMetadata",sql:`SELECT file_name AS "fileName",file_size AS bytes,is_portrait AS portrait,created_at AS "createdAt"
      FROM people_record_attachments WHERE department_id=$1 AND contact_id=$2 AND ($3::boolean OR NOT managers_only)
      ORDER BY created_at DESC,id` },
    { id:"profileHistory",values:[...person,manager,from,through],notice:"historyMetadata",sql:`SELECT h.action,
      CASE WHEN h.action='field_updated' THEN COALESCE(field.label,'Custom field') ELSE h.action END AS subject,
      h.created_at AS "createdAt"
      FROM people_record_history h LEFT JOIN people_record_fields field ON h.action='field_updated' AND field.department_id=h.department_id
        AND h.subject IN(field.id::text,field.field_key,'bulk:'||field.field_key)
      WHERE h.department_id=$1 AND h.contact_id=$2 AND ${visibleProfileHistory}
        AND ${within("h.created_at",4,5)} ORDER BY h.created_at DESC,h.id` },
    { id:"memberships",values:groupValues,notice:"visibleGroupsOnly",sql:`SELECT g.name AS group,m.role,m.status,m.joined_on::text AS "joinedOn",m.added_at AS "createdAt"
      FROM group_members m JOIN (${groupAccess}) g ON g.id=m.group_id WHERE m.contact_id=$2 ORDER BY g.name,g.id` },
    { id:"managedRoles",module:"community",tables:["group_member_type_roles","group_type_role_definitions"],values:groupValues,notice:"visibleGroupsOnly",
      sql:`SELECT g.name AS group,definition.name AS role,definition.kind,definition.archived_at AS "archivedAt"
      FROM group_member_type_roles assignment JOIN (${groupAccess}) g ON g.id=assignment.group_id
      JOIN group_type_role_definitions definition ON definition.id=assignment.group_type_role_id AND definition.department_id=assignment.department_id
      WHERE assignment.department_id=$1 AND assignment.contact_id=$2 AND (NOT definition.hidden OR $3::boolean)
      ORDER BY g.name,g.id,definition.name` },
    { id:"membershipHistory",module:"group-hierarchy",tables:["group_hierarchy_history"],values:groupPeriod,notice:"visibleGroupsOnly",sql:`SELECT g.name AS group,h.action,h.created_at AS "createdAt",
      h.before_data->>'role' AS "previousRole",h.after_data->>'role' AS role,h.before_data->>'status' AS "previousStatus",h.after_data->>'status' AS status
      FROM group_hierarchy_history h JOIN (${groupAccess}) g ON g.id=h.group_id
      WHERE h.department_id=$1 AND h.entity_kind='membership' AND h.entity_id=$2 AND ${within("h.created_at",5,6)}
      ORDER BY h.created_at DESC,h.id` },
    { id:"membershipFields",module:"group-hierarchy",tables:["group_member_field_definitions","group_member_field_answers"],values:groupValues,notice:"visibleGroupsOnly",
      sql:`SELECT g.name AS group,definition.label,definition.field_type AS type,answer.field_values->(definition.id::text) AS value,
      answer.updated_at AS "updatedAt" FROM group_member_field_answers answer JOIN (${groupAccess}) g ON g.id=answer.group_id
      JOIN group_member_field_definitions definition ON definition.department_id=answer.department_id AND definition.group_id=answer.group_id
      WHERE answer.department_id=$1 AND answer.contact_id=$2 AND answer.field_values ? definition.id::text ORDER BY g.name,definition.label,definition.id` },
    { id:"legacyMembershipFields",module:"group-hierarchy",tables:["group_membership_custom_fields"],values:groupValues,notice:"visibleGroupsOnly",
      sql:`SELECT g.name AS group,field.key AS label,field.value,custom.updated_at AS "updatedAt"
      FROM group_membership_custom_fields custom JOIN (${groupAccess}) g ON g.id=custom.group_id
      CROSS JOIN LATERAL jsonb_each(custom.custom_fields) field(key,value)
      WHERE custom.department_id=$1 AND custom.contact_id=$2 AND jsonb_typeof(field.value) IN ('string','number','boolean','null')
      ORDER BY g.name,field.key` },
    { id:"groupAttendance",values:groupPeriod,notice:"visibleGroupsOnly",sql:`SELECT g.name AS group,meeting.title,meeting.meeting_date::text AS date,attendance.status
      FROM group_meeting_attendance attendance JOIN group_meetings meeting ON meeting.id=attendance.meeting_id AND meeting.department_id=$1
      JOIN (${groupAccess}) g ON g.id=meeting.group_id WHERE attendance.contact_id=$2 AND ${within("meeting.meeting_date",5,6)}
      ORDER BY meeting.meeting_date DESC,meeting.id` },
    { id:"eventAttendance",allowed:eventManager,values:period,sql:`SELECT event.title,event.event_date::text AS date,
      attendance.checked_in_at AS "checkedInAt",attendance.first_time_visitor AS "firstTimeVisitor",attendance.follow_up_status AS "followUpStatus"
      FROM event_attendance_checkins attendance JOIN service_events event ON event.id=attendance.event_id AND event.department_id=$1
      WHERE attendance.contact_id=$2 AND ${within("event.event_date")} ORDER BY event.event_date DESC,event.id` },
    { id:"staffing",allowed:eventManager,values:period,sql:`SELECT event.title,event.event_date::text AS date,position.value->>'name' AS role,
      position.value->>'category' AS category,COALESCE(response.status,'pending') AS status,event.cancelled_at AS "cancelledAt"
      FROM service_events event CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
      WITH ORDINALITY position(value,ordinality) LEFT JOIN event_position_responses response
      ON response.event_id=event.id AND response.contact_id=$2 AND response.position_index=position.ordinality-1
      WHERE event.department_id=$1 AND lower(position.value->>'contactId')=$2::uuid::text AND ${within("event.event_date")} ORDER BY event.event_date DESC,event.id,position.ordinality` },
    { id:"staffingHistory",allowed:eventManager,values:period,sql:`SELECT event.title,event.event_date::text AS date,h.position_name AS role,h.status,h.origin,h.recorded_at AS "createdAt"
      FROM event_staffing_request_history h JOIN service_events event ON event.id=h.event_id AND event.department_id=h.department_id
      WHERE h.department_id=$1 AND h.contact_id=$2 AND ${within("h.recorded_at")} ORDER BY h.recorded_at DESC,h.id` },
    { id:"volunteerAbsences",allowed:eventManager,values:period,sql:`SELECT starts_on::text AS "startsOn",ends_on::text AS "endsOn",created_at AS "createdAt"
      FROM event_volunteer_absences WHERE department_id=$1 AND contact_id=$2 AND ($3::date IS NULL OR ends_on>=$3) AND ($4::date IS NULL OR starts_on<=$4)
      ORDER BY starts_on DESC,id` },
    { id:"personalAbsences",module:"event-absences",tables:["event_person_absences"],allowed:eventManager||(grant.module_permissions?.["event-absences"]??[]).includes("manage"),
      values:period,notice:"absenceNotesHidden",sql:`SELECT starts_on::text AS "startsOn",ends_on::text AS "endsOn",reason,status,created_at AS "createdAt",cancelled_at AS "cancelledAt"
      FROM event_person_absences WHERE department_id=$1 AND contact_id=$2 AND ($3::date IS NULL OR ends_on>=$3) AND ($4::date IS NULL OR starts_on<=$4)
      ORDER BY starts_on DESC,id` },
    { id:"resourceBookings",allowed:resourcesManager,values:period,notice:"linkedOnly",sql:`SELECT resource.name AS resource,booking.purpose,booking.status,
      booking.starts_at AS "startsAt",booking.ends_at AS "endsAt",booking.created_at AS "createdAt"
      FROM resource_bookings booking JOIN bookable_resources resource ON resource.id=booking.resource_id AND resource.department_id=booking.department_id
      JOIN department_memberships membership ON membership.user_id=booking.requested_by AND membership.department_id=booking.department_id AND membership.contact_id=$2
      WHERE booking.department_id=$1 AND ${within("booking.starts_at")} ORDER BY booking.starts_at DESC,booking.id` },
    { id:"privacyAcceptance",values:period,tables:["privacy_consent_records"],sql:`SELECT consent.source,consent.status,
      consent.evidence->>'revision' AS "acceptedRevision",consent.evidence->>'acceptedOn' AS date,
      consent.evidence->>'acceptedAt' AS "acceptedAt",consent.evidence->>'kind' AS kind,
      consent.evidence->>'methodCode' AS "methodCode",consent.evidence->>'methodLabel' AS "methodLabel",consent.evidence->>'grantor' AS grantor,
      consent.evidence->>'minimumAge' AS "minimumAge",consent.evidence->>'ageAtAcceptance' AS "ageAtAcceptance",
      consent.evidence->>'birthDate' AS "birthDate",consent.evidence->>'noticeText' AS "noticeText",
      consent.evidence->>'statementText' AS "statementText",consent.recorded_at AS "recordedAt"
      FROM privacy_consent_records consent WHERE consent.department_id=$1 AND
        (consent.contact_id=$2 OR EXISTS(SELECT 1 FROM department_memberships membership
          WHERE membership.department_id=$1 AND membership.contact_id=$2 AND membership.user_id=consent.user_id))
      AND ${within("consent.recorded_at")} ORDER BY consent.recorded_at DESC,consent.id DESC` },
    { id:"confidentialityAcceptance",values:person,tables:["installation_confidentiality_versions","installation_confidentiality_acceptances"],notice:"linkedOnly",
      sql:`SELECT account.username,acceptance.revision AS "acceptedRevision",acceptance.accepted_at AS "acceptedAt",
        latest.revision AS "currentRevision",latest.enabled AS "currentEnabled",
        EXISTS(SELECT 1 FROM installation_confidentiality_acceptances accepted
          WHERE accepted.installation_id=location.installation_id AND accepted.user_id=account.id AND accepted.revision=latest.revision) AS "currentAccepted"
      FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
      JOIN departments location ON location.id=membership.department_id
      LEFT JOIN LATERAL(SELECT revision,enabled FROM installation_confidentiality_versions WHERE installation_id=location.installation_id ORDER BY revision DESC LIMIT 1) latest ON true
      LEFT JOIN installation_confidentiality_acceptances acceptance ON acceptance.installation_id=location.installation_id AND acceptance.user_id=account.id
      WHERE membership.department_id=$1 AND membership.contact_id=$2 AND NOT account.is_service_user
      ORDER BY account.username,account.id,acceptance.revision DESC` },
    { id:"accounts",values:person,notice:"accountsSafe",sql:`SELECT account.username,account.email,account.display_name AS "displayName",account.language,account.role,
      account.is_enabled AS enabled,membership.role AS "locationRole",membership.permissions AS permissions,membership.module_permissions AS "modulePermissions",
      account.server_permissions AS "serverPermissions",
      account.created_at AS "createdAt"
      FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
      WHERE membership.department_id=$1 AND membership.contact_id=$2 AND NOT account.is_service_user ORDER BY account.username,account.id` },
  ];
}

export function registerPersonDataSheet(routes: FastifyInstance, context: ModuleServerContext,
  department:(request:FastifyRequest,reply:FastifyReply)=>Promise<string|null>) {
  routes.get<{ Params:{contactId:string};Querystring:{from?:string;through?:string} }>("/api/people-records/:contactId/data-sheet",{
    schema:{params:{type:"object",required:["contactId"],additionalProperties:false,properties:{contactId:uuid}},
      querystring:{type:"object",additionalProperties:false,properties:{from:date,through:date}}},
  },async(request,reply)=>{
    reply.header("Cache-Control","private, no-store").header("Pragma","no-cache");
    const departmentId=await department(request,reply);
    if (!departmentId) return reply;
    const { contactId }=request.params,{ from,through }=request.query;
    if(from&&through&&through<from)return reply.code(400).send({error:"Choose a valid data sheet date range."});
    const client=await context.pool!.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await client.query("SET LOCAL statement_timeout='10s'");
      const grant=await readGrant(client,request,departmentId);
      if(!grant){await client.query("ROLLBACK");return reply.code(403).send({error:"Server management and private People access are required to create a data sheet."});}
      const { rows:[person] }=await client.query<{ name:string;location:string;language:string|null }>(
        `SELECT concat_ws(' ',c.first_name,c.last_name) AS name,location.name AS location,
          (SELECT CASE WHEN count(DISTINCT account.language)=1 THEN min(account.language) END FROM department_memberships membership
            JOIN app_users account ON account.id=membership.user_id WHERE membership.department_id=c.department_id AND membership.contact_id=c.id
              AND NOT account.is_service_user) AS language
          FROM contacts c JOIN departments location ON location.id=c.department_id WHERE c.department_id=$1 AND c.id=$2`,[departmentId,contactId],
      );
      if(!person){await client.query("ROLLBACK");return reply.code(404).send({error:"Person not found at this location."});}
      const sections:Section[]=[];
      for(const definition of reportSections(departmentId,contactId,request.authenticatedUser!.id,grant,from??null,through??null)){
        sections.push(await readSection(client,grant,definition));
      }
      // Deliberately avoid fuzzy identity matching against registration, finance and imported raw records.
      for(const id of ["eventRegistrations","finance","importedProfiles"]) sections.push({
        id,status:"unavailable",rows:[],truncated:false,notice:"identityReview",
      });
      await client.query("COMMIT");
      return { person:{name:person.name,contactId},location:person.location,generatedAt:new Date().toISOString(),
        language:person.language??grant.user_language,languageFromPerson:person.language!==null,from:from??null,through:through??null,
        rowLimit,sections };
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  });
}

import { createHash } from "node:crypto";
import type { ServicePosition } from "@smart-church/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { staffingAssignmentAvailability } from "./event-staffing-suggestions.js";

export type StoredServicePosition = ServicePosition & { churchToolsAgendaGroup?: unknown; churchToolsStaffingConcealed?: boolean; churchToolsUnresolvedAssignee?: boolean };

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
  validateQualifications: (client: PoolClient, departmentId: string, position: ServicePosition, eventDate: string, lock: boolean) => Promise<string | null>;
  validateCandidateGroup: (client: PoolClient, departmentId: string, position: ServicePosition, lock: boolean) => Promise<string | null>;
  syncResponses: (client: PoolClient, departmentId: string, eventId: string, next: ServicePosition[], previous: ServicePosition[], confirmed?: ReadonlySet<number>) => Promise<void>;
};
type SlotChoice = { eventId: string; positionIndex: number };
type Input = { eventIds: string[]; staffingRoleId: string; contactId: string; occupied: "skip" | "cover" | "replace"; confirm?: boolean; slotChoices?: SlotChoice[] };
type Selection = Required<Input>;
type ApplyInput = Input & { expectedRevision: string };
type MarkedEvent = {
  id: string; title: string; location: string | null; room: string | null; event_date: string; is_all_day: boolean; start_time: string; end_time: string | null;
  cancelled_at: Date | null; source_system: string | null; positions: StoredServicePosition[];
  response_snapshot: Array<[number, string, "pending" | "accepted" | "declined", number]>;
};
type SlotOption = { positionIndex: number; name: string; occupied: boolean; response?: "pending" | "accepted" | "declined"; contactName?: string };
type Status = "ready" | "missing-role" | "choose-slot" | "occupied" | "already-assigned" | "ineligible" | "unavailable";
type Reason = "protected-slot" | "qualification" | "candidate-group" | "absence" | "overlap" | "batch-overlap" | "invalid-choice";
type PreviewRow = { eventId: string; title?: string; eventDate?: string; startTime?: string; endTime?: string; allDay?: boolean; location?: string; room?: string; pendingSwaps?: number; status: Status; positionIndex?: number; positions?: SlotOption[]; overlappingEventIds?: string[]; reasons?: Reason[] };
type Ready = { event: MarkedEvent; positionIndex: number };
type ReplacedPosition = { position_index: number; contact_id: string };
const uuid = { type: "string", format: "uuid" } as const;
const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const maxEvents = 40;
const inputProperties = {
  eventIds: { type: "array", minItems: 1, maxItems: maxEvents, uniqueItems: true, items: uuid },
  staffingRoleId: uuid, contactId: uuid, occupied: { type: "string", enum: ["skip", "cover", "replace"] },
  confirm: { type: "boolean" },
  slotChoices: {
    type: "array", maxItems: maxEvents, items: { type: "object", additionalProperties: false,
      required: ["eventId", "positionIndex"], properties: { eventId: uuid, positionIndex: { type: "integer", minimum: 0, maximum: 39 } } },
  },
} as const;
const previewBody = { type: "object", additionalProperties: false, required: ["eventIds", "staffingRoleId", "contactId", "occupied"],
  properties: inputProperties } as const;
const applyBody = { ...previewBody, required: [...previewBody.required, "expectedRevision"],
  properties: { ...inputProperties, expectedRevision: { type: "string", pattern: "^[0-9a-f]{64}$" } } } as const;

function normalizeSelection(input: Input): Selection | undefined {
  const eventIds = input.eventIds.map(id => id.toLowerCase()).sort();
  if (new Set(eventIds).size !== eventIds.length) return;
  const slotChoices = (input.slotChoices ?? []).map(({ eventId, positionIndex }) => ({ eventId: eventId.toLowerCase(), positionIndex }))
    .sort((a, b) => a.eventId.localeCompare(b.eventId));
  if (new Set(slotChoices.map(choice => choice.eventId)).size !== slotChoices.length
    || slotChoices.some(choice => !eventIds.includes(choice.eventId))) return;
  return { eventIds, staffingRoleId: input.staffingRoleId.toLowerCase(), contactId: input.contactId.toLowerCase(),
    occupied: input.occupied, confirm: input.confirm === true, slotChoices };
}

export function isSourceManagedServicePosition(position?: StoredServicePosition) {
  return Boolean(position && (position.churchToolsManaged || position.churchToolsAgendaGroup
    || position.churchToolsStaffingConcealed || position.churchToolsUnresolvedAssignee
    || position.sourceAssigneeName || position.sourcePastorName || position.sourceResponseStatus));
}

export async function cancelReplacedPositionSwaps(client: PoolClient, eventId: string, replacements: readonly ReplacedPosition[]) {
  if (!replacements.length) return;
  await client.query(`UPDATE event_position_swap_requests swap SET status='cancelled',responded_at=now()
    FROM jsonb_to_recordset($2::jsonb) changed(position_index integer,contact_id uuid)
    WHERE swap.status='pending' AND (
      (swap.event_id=$1 AND swap.from_position_index=changed.position_index AND swap.requester_contact_id=changed.contact_id)
      OR (COALESCE(swap.target_event_id,swap.event_id)=$1 AND swap.to_position_index=changed.position_index AND swap.target_contact_id=changed.contact_id)
    )`, [eventId, JSON.stringify(replacements)]);
}

// Compare site wall times on a common date axis, as in volunteer-availability-sql.
function selectionWindow(event: MarkedEvent) {
  const day = Date.parse(event.event_date + "T00:00:00Z");
  if (event.is_all_day) return [day, day + 86_400_000];
  const start = Date.parse(event.event_date + "T" + event.start_time + "Z");
  const end = event.end_time ? Date.parse(event.event_date + "T" + event.end_time + "Z") : start;
  return [start, end < start ? end + 86_400_000 : end];
}

function overlapsSelection(left: MarkedEvent, right: MarkedEvent) {
  const [a, b] = selectionWindow(left);
  const [c, d] = selectionWindow(right);
  if (a === c) return true;
  return a < d && c < b;
}

async function readPreview(client: PoolClient, deps: Dependencies, departmentId: string, userId: string, selection: Selection, lock: boolean) {
  const { contactId, eventIds, staffingRoleId, occupied, slotChoices } = selection;
  if (lock) {
    await client.query("SELECT id FROM service_events WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE", [departmentId, eventIds]);
  }
  const role = await client.query(
    "SELECT id FROM service_staffing_roles WHERE department_id=$1 AND id=$2 AND archived_at IS NULL" + (lock ? " FOR SHARE" : ""),
    [departmentId, staffingRoleId],
  );
  if (!role.rowCount) return { error: "Choose an active staffing role from this location." } as const;
  const volunteer = await client.query(
    "SELECT id FROM contacts WHERE department_id=$1 AND id=$2 AND archived_at IS NULL" + (lock ? " FOR UPDATE" : ""),
    [departmentId, contactId],
  );
  if (!volunteer.rowCount) return { error: "Choose an active volunteer from this location." } as const;
  const { rows: events } = await client.query<MarkedEvent>(`
    SELECT event.id,event.title,event.location,event.room,event.event_date::text AS event_date,event.is_all_day,event.start_time::text,event.end_time::text,
           event.cancelled_at,event.source_system,COALESCE(event.positions,'[]'::jsonb) AS positions,
           COALESCE((SELECT jsonb_agg(jsonb_build_array(response.position_index,response.contact_id,response.status,
             extract(epoch FROM response.updated_at)) ORDER BY response.position_index)
             FROM event_position_responses response WHERE response.event_id=event.id),'[]'::jsonb) AS response_snapshot
      FROM service_events event WHERE event.department_id=$1 AND event.id=ANY($2::uuid[])
     ORDER BY event.event_date,event.start_time,event.id`, [departmentId, eventIds]);
  if (lock) {
    const qualifications = [...new Set(events.flatMap(event => event.positions.flatMap(position =>
      position.staffingRoleId?.toLowerCase() === staffingRoleId ? position.qualificationIds ?? [] : [])))];
    if (qualifications.length) await client.query(
      `SELECT qualification_id FROM contact_service_qualifications WHERE department_id=$1 AND contact_id=$2
        AND qualification_id=ANY($3::uuid[]) ORDER BY qualification_id FOR SHARE`, [departmentId, contactId, qualifications],
    );
  }
  const operatorChoices = new Map(slotChoices.map(choice => [choice.eventId, choice.positionIndex]));
  const contactIds = [...new Set(events.flatMap(event => event.positions.flatMap(position =>
    position.staffingRoleId?.toLowerCase() === staffingRoleId && position.contactId && uuidPattern.test(position.contactId)
      ? [position.contactId.toLowerCase()] : [])))];
  const contacts = contactIds.length ? await client.query<{ id: string; name: string }>(
    "SELECT id,trim(concat_ws(' ',first_name,last_name)) AS name FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[])",
    [departmentId, contactIds],
  ) : { rows: [] };
  const names = new Map(contacts.rows.map(({ id, name }) => [id, name]));
  const rows: PreviewRow[] = [];
  const ready: Ready[] = [];
  for (const event of events) {
    const row: PreviewRow = { eventId: event.id, title: event.title, eventDate: event.event_date,
      allDay: event.is_all_day, startTime: event.start_time?.slice(0,5), endTime: event.end_time?.slice(0,5),
      location: event.location ?? undefined, room: event.room ?? undefined, status: "unavailable" };
    rows.push(row);
    if (event.source_system || event.cancelled_at) continue;
    const matches = event.positions.flatMap((position, index) => position.staffingRoleId?.toLowerCase() === staffingRoleId ? [index] : []);
    if (!matches.length) {
      row.status = "missing-role";
      continue;
    }
    const responseFor = (index: number) => {
      const position = event.positions[index];
      if (!position.contactId || isSourceManagedServicePosition(position)) return undefined;
      return event.response_snapshot.find(([slot, id]) => slot === index && id === position.contactId!.toLowerCase())?.[2] ?? "pending";
    };
    row.positions = matches.map(positionIndex => {
      const position = event.positions[positionIndex];
      const contactName = isSourceManagedServicePosition(position) ? undefined
        : position.contactId ? names.get(position.contactId.toLowerCase()) : position.guestAssigneeName;
      return { positionIndex, name: position.name, response: responseFor(positionIndex), occupied: Boolean(position.contactId || position.guestAssigneeName || isSourceManagedServicePosition(position)),
        ...(contactName ? { contactName } : {}) };
    });
    const choice = operatorChoices.get(event.id);
    if (choice !== undefined && !matches.includes(choice)) {
      row.status = "choose-slot";
      row.reasons = ["invalid-choice"];
      continue;
    }
    const existing = matches.find(index => !isSourceManagedServicePosition(event.positions[index])
      && event.positions[index].contactId?.toLowerCase() === contactId);
    if (existing !== undefined) {
      row.status = "already-assigned";
      row.positionIndex = existing;
      continue;
    }
    const available = matches.filter(index => {
      const slot = event.positions[index];
      if (isSourceManagedServicePosition(slot) || slot.guestAssigneeName) return false;
      return !slot.contactId || occupied === "replace" || (occupied === "cover" && responseFor(index) === "declined");
    });
    if (choice === undefined && matches.length > 1 && available.length !== 1) {
      row.status = available.length ? "choose-slot" : "occupied";
      continue;
    }
    const positionIndex = choice ?? available[0] ?? matches[0];
    row.positionIndex = positionIndex;
    const position = event.positions[positionIndex];
    if (isSourceManagedServicePosition(position) || position.guestAssigneeName && occupied === "replace") {
      row.status = "ineligible";
      row.reasons = ["protected-slot"];
      continue;
    }
    if (position.guestAssigneeName || (position.contactId && (occupied === "skip"
      || (occupied === "cover" && responseFor(positionIndex) !== "declined")))) {
      row.status = "occupied";
      continue;
    }
    const reasons: Reason[] = [];
    const qualificationIssue = await deps.validateQualifications(client, departmentId, { ...position, contactId }, event.event_date, lock);
    if (qualificationIssue) reasons.push("qualification");
    if (await deps.validateCandidateGroup(client, departmentId, { ...position, contactId }, lock)) reasons.push("candidate-group");
    const availability = await staffingAssignmentAvailability(client, departmentId, event.id, contactId);
    if (availability?.absent) reasons.push("absence");
    if (availability?.overlap) reasons.push("overlap");
    const overlapping = ready.filter(candidate => overlapsSelection(candidate.event, event));
    if (overlapping.length) {
      reasons.push("batch-overlap");
      row.overlappingEventIds = overlapping.map(candidate => candidate.event.id);
    }
    if (reasons.length || !availability) {
      row.status = "ineligible";
      if (reasons.length) row.reasons = reasons;
      continue;
    }
    row.status = "ready";
    ready.push({ event, positionIndex });
  }
  const foundIds = new Set(events.map(event => event.id));
  for (const eventId of eventIds) if (!foundIds.has(eventId)) rows.push({ eventId, status: "unavailable" });
  const replacements = ready.flatMap(({ event, positionIndex }) => {
    const previous = event.positions[positionIndex].contactId;
    return previous ? [{ event_id: event.id, position_index: positionIndex, contact_id: previous }] : [];
  });
  const swaps = replacements.length ? (await client.query<{ id: string; event_id: string }>(`
    SELECT swap.id, changed.event_id
    FROM event_position_swap_requests swap
    JOIN jsonb_to_recordset($1::jsonb) changed(event_id uuid,position_index integer,contact_id uuid)
      ON (swap.event_id=changed.event_id AND swap.from_position_index=changed.position_index
          AND swap.requester_contact_id=changed.contact_id)
      OR (COALESCE(swap.target_event_id,swap.event_id)=changed.event_id AND swap.to_position_index=changed.position_index
          AND swap.target_contact_id=changed.contact_id)
    WHERE swap.status='pending'
    ORDER BY swap.id, changed.event_id ${lock ? "FOR UPDATE OF swap" : ""}`, [JSON.stringify(replacements)])).rows : [];
  for (const row of rows) {
    const count = swaps.filter(swap => swap.event_id === row.eventId).length;
    if (count) row.pendingSwaps = count;
  }
  const revision = createHash("sha256").update(JSON.stringify([
    departmentId, userId, selection, events, rows, swaps,
  ])).digest("hex");
  return { ready, preview: { revision, rows, readyCount: ready.length } } as const;
}

export function registerMultiEventStaffing(app: FastifyInstance, deps: Dependencies) {
  async function run(request: FastifyRequest<{ Body: Input | ApplyInput }>, reply: FastifyReply, apply: boolean) {
    reply.header("Cache-Control", "private, no-store");
    if (!deps.pool || !deps.available()) return reply.code(503).send({ error: "The staffing roster is unavailable." });
    const departmentId = await deps.resolveScope(request, reply);
    if (!departmentId || (apply && !deps.validateMutation(request, reply))) return reply;
    const selection = normalizeSelection(request.body);
    if (!selection) return reply.code(400).send({ error: "Choose each event once and one staffing slot per selected event." });
    const client = await deps.pool.connect();
    try {
      await client.query(apply ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (apply && !await deps.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const reviewed = await readPreview(client, deps, departmentId.toLowerCase(), request.authenticatedUser!.id, selection, apply);
      if (reviewed.error !== undefined) {
        await client.query("ROLLBACK");
        return reply.code(apply ? 409 : 400).send({ error: reviewed.error });
      }
      if (!apply) {
        await client.query("COMMIT");
        return reviewed.preview;
      }
      if ((request.body as ApplyInput).expectedRevision !== reviewed.preview.revision || !reviewed.ready.length) {
        await client.query("ROLLBACK");
        return reply.header("Cache-Control", "private, no-store").code(409).send({ preview: reviewed.preview, error: "The staffing selection changed or has no eligible slots. Review the preview again." });
      }
      for (const { event, positionIndex } of reviewed.ready) {
        const previous = event.positions[positionIndex].contactId;
        const positions = event.positions.map((position, index) => index === positionIndex ? { ...position, contactId: selection.contactId } : position);
        await client.query("UPDATE service_events SET positions=$3::jsonb,updated_at=now() WHERE department_id=$1 AND id=$2",
          [departmentId, event.id, JSON.stringify(positions)]);
        await deps.syncResponses(client, departmentId, event.id, positions, event.positions, selection.confirm ? new Set([positionIndex]) : undefined);
        if (previous) await cancelReplacedPositionSwaps(client, event.id, [{ position_index: positionIndex, contact_id: previous }]);
      }
      await client.query("COMMIT");
      const appliedEventIds = reviewed.ready.map(({ event }) => event.id);
      const skippedEventIds = reviewed.preview.rows.filter(row => row.status !== "ready").map(row => row.eventId);
      return { applied: appliedEventIds.length, skipped: skippedEventIds.length, appliedEventIds, skippedEventIds };
    } catch (error) {
      await client.query("ROLLBACK");
      if (["40P01", "40001"].includes((error as { code?: string }).code ?? "")) {
        return reply.header("Cache-Control", "private, no-store").code(409).send({ error: "The staffing selection changed concurrently. Review the preview again." });
      }
      throw error;
    } finally {
      client.release();
    }
  }

  app.post<{ Body: Input }>("/api/events/staffing-bulk/preview", { schema: { body: previewBody } }, (request, reply) => run(request, reply, false));
  app.post<{ Body: ApplyInput }>("/api/events/staffing-bulk/apply", { schema: { body: applyBody } }, (request, reply) => run(request, reply, true));
}

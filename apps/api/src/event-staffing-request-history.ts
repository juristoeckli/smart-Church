import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

export type DutyRequestStatus = "pending" | "accepted" | "declined";
type HistoryStatus = DutyRequestStatus | "cleared" | "reassigned";
type HistoryOrigin = "existing" | "roster" | "volunteer" | "swap" | "import";
export type DutyRequestHistoryEntry = {
  contactId: string;
  positionIndex: number;
  positionName: string;
  status: HistoryStatus;
  declineReason?: string | null;
  confirmationComment?: string | null;
};

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
};
type HistoryResult = {
  id: string;
  eventId: string;
  eventTitle: string;
  eventDate: string;
  contactId: string | null;
  contactName: string;
  positionIndex: number;
  positionName: string;
  status: HistoryStatus;
  origin: HistoryOrigin;
  recordedAt: string;
  declineReason?: string;
  confirmationComment?: string;
};
type HistoryPage = { validCursor: boolean; declinedThisEvent: boolean; history: HistoryResult[] };
const pageSize = 30;
const uuid = { type: "string", format: "uuid" } as const;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const historyStatuses: ReadonlySet<unknown> = new Set(["pending", "accepted", "declined", "cleared", "reassigned"]);
const historyOrigins: ReadonlySet<unknown> = new Set(["existing", "roster", "volunteer", "swap", "import"]);

export function normalizeDutyDeclineReason(input: unknown): string | null | undefined {
  if (typeof input !== "string" || /[\0\uD800-\uDFFF]/u.test(input)) return undefined;
  const value = input.trim();
  if (Array.from(value).length > 500) return undefined;
  return value || null;
}

export async function appendDutyRequestHistory(db: Pick<PoolClient, "query">, departmentId: string, eventId: string,
  entries: ReadonlyArray<DutyRequestHistoryEntry>, origin: Exclude<HistoryOrigin, "existing">) {
  if (!entries.length) return [];
  const { rows } = await db.query<{ id: string }>(`
    INSERT INTO event_staffing_request_history
      (id,department_id,event_id,contact_id,contact_name,position_index,position_name,status,origin,decline_reason,confirmation_comment)
    SELECT gen_random_uuid(),$1,$2,person.id,
      left(COALESCE(NULLIF(trim(concat_ws(' ',person.first_name,person.last_name)),''),'Volunteer'),240),
      change."positionIndex",left(trim(change."positionName"),2000),change.status,$4,
      CASE WHEN change.status='declined' AND $4='volunteer' THEN change."declineReason" END,
      CASE WHEN change.status='accepted' AND $4='volunteer' THEN change."confirmationComment" END
    FROM jsonb_to_recordset($3::jsonb) change("contactId" uuid,"positionIndex" integer,"positionName" text,status text,"declineReason" text,"confirmationComment" text)
    JOIN contacts person ON person.id=change."contactId" AND person.department_id=$1 RETURNING id`,
  [departmentId, eventId, JSON.stringify(entries), origin]);
  return rows;
}

export function validDutyRequestHistorySnapshot(rows: unknown, departmentId: string,
  events: ReadonlyArray<Record<string, unknown>>, contacts: ReadonlyArray<Record<string, unknown>>, hasDeclineReasons = false, hasConfirmationComments = false) {
  if (!Array.isArray(rows)) return false;
  const eventIds = new Set(events.filter(row => row?.department_id === departmentId).map(row => row.id));
  const contactIds = new Set(contacts.filter(row => row?.department_id === departmentId).map(row => row.id));
  const historyIds = new Set<string>();
  const validText = (value: unknown, maximum: number) => typeof value === "string" && Boolean(value.trim())
    && !value.includes("\0") && Array.from(value).length <= maximum;
  for (const row of rows) {
    if (!row || Object.keys(row).length !== 10 + Number(hasDeclineReasons) + Number(hasConfirmationComments) || row.department_id !== departmentId
      || typeof row.id !== "string" || !uuidPattern.test(row.id) || historyIds.has(row.id)
      || typeof row.event_id !== "string" || !uuidPattern.test(row.event_id) || !eventIds.has(row.event_id)
      || (row.contact_id !== null && (typeof row.contact_id !== "string" || !uuidPattern.test(row.contact_id) || !contactIds.has(row.contact_id)))
      || !validText(row.contact_name, 240) || !validText(row.position_name, 2000)
      || !Number.isInteger(row.position_index) || row.position_index < 0 || row.position_index > 2147483647
      || !historyStatuses.has(row.status) || !historyOrigins.has(row.origin)
      || (!hasDeclineReasons ? Object.hasOwn(row,"decline_reason") :
        row.decline_reason !== null && (typeof row.decline_reason !== "string" || row.status !== "declined"
          || row.origin !== "volunteer" || normalizeDutyDeclineReason(row.decline_reason) !== row.decline_reason))
      || (!hasConfirmationComments ? Object.hasOwn(row,"confirmation_comment") :
        row.confirmation_comment !== null && (typeof row.confirmation_comment !== "string" || row.status !== "accepted"
          || row.origin !== "volunteer" || normalizeDutyDeclineReason(row.confirmation_comment) !== row.confirmation_comment))
      || (typeof row.recorded_at !== "string" && !(row.recorded_at instanceof Date))
      || !Number.isFinite(new Date(row.recorded_at).getTime())) return false;
    historyIds.add(row.id);
  }
  return true;
}

export function registerDutyRequestHistoryRoutes(app: FastifyInstance, deps: Dependencies) {
  app.get<{ Params: { id: string }; Querystring: { contactId?: string; before?: string } }>("/api/events/:id/staffing-request-history", {
    schema: { params: { type: "object", required: ["id"], properties: { id: uuid } },
      querystring: { type: "object", properties: { contactId: uuid, before: uuid } } },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!deps.available() || !deps.pool) return reply.code(503).send({ error: "Duty request history is unavailable." });
    const departmentId = await deps.resolveScope(request, reply);
    if (!departmentId) return reply;
    const { contactId, before } = request.query;
    const mayReadReasons = Boolean(request.authenticatedUser && !request.authenticatedUser.isServiceUser && !request.headers.authorization);
    const { rows: [page] } = await deps.pool.query<HistoryPage>(`
      WITH scope AS (
        SELECT id FROM service_events WHERE department_id=$1 AND id=$2
          AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM contacts WHERE department_id=$1 AND id=$3))
      ), cursor_entry AS (
        SELECT recorded_at,id FROM event_staffing_request_history
        WHERE department_id=$1 AND id=$4
          AND (CASE WHEN $3::uuid IS NULL THEN event_id=$2 ELSE contact_id=$3 END)
      ), page AS (
        SELECT history.id,event.id AS "eventId",event.title AS "eventTitle",event.event_date::text AS "eventDate",
          history.contact_id AS "contactId",history.contact_name AS "contactName",history.position_index AS "positionIndex",
          history.position_name AS "positionName",history.status,history.origin,history.recorded_at AS "recordedAt",
          CASE WHEN $6::boolean THEN history.decline_reason END AS "declineReason",
          CASE WHEN $6::boolean THEN history.confirmation_comment END AS "confirmationComment"
        FROM event_staffing_request_history history
        JOIN service_events event ON event.id=history.event_id AND event.department_id=history.department_id
        WHERE history.department_id=$1 AND (CASE WHEN $3::uuid IS NULL THEN history.event_id=$2 ELSE history.contact_id=$3 END)
          AND ($4::uuid IS NULL OR (history.recorded_at,history.id) < (SELECT recorded_at,id FROM cursor_entry))
        ORDER BY history.recorded_at DESC,history.id DESC LIMIT $5
      )
      SELECT ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM cursor_entry)) AS "validCursor",
        EXISTS (SELECT 1 FROM event_staffing_request_history
          WHERE department_id=$1 AND event_id=$2 AND contact_id=$3 AND status='declined') AS "declinedThisEvent",
        COALESCE((SELECT jsonb_agg(to_jsonb(page)
          - CASE WHEN "declineReason" IS NULL THEN 'declineReason' ELSE '' END
          - CASE WHEN "confirmationComment" IS NULL THEN 'confirmationComment' ELSE '' END
          ORDER BY "recordedAt" DESC,id DESC) FROM page),'[]'::jsonb) AS history FROM scope`,
      [departmentId, request.params.id, contactId ?? null, before ?? null, pageSize + 1, mayReadReasons],
    );
    if (!page) return reply.code(404).send({ error: "Event or volunteer not found at this location." });
    if (!page.validCursor) return reply.code(404).send({ error: "Duty history changed. Reload it to continue." });
    const history = page.history.slice(0, pageSize);
    return { history, declinedThisEvent: page.declinedThisEvent,
      ...(page.history.length > pageSize ? { nextCursor: history.at(-1)!.id } : {}) };
  });
}

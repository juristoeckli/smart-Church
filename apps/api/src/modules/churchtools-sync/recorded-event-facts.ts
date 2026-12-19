import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { csvDocument } from "../../csv-export.js";
import type { ModuleServerContext } from "../module-sdk.js";

type Source = {
  instanceUrl: string;
  encryptedToken: string;
  read: (path: string, signal: AbortSignal) => Promise<Record<string, unknown>>;
};
type EventLink = { event_id: string; source_id: string };
type FactDefinition = { label: string; kind: "number" | "select"; unit: string | null };
type Fact = FactDefinition & { event_id: string; source_event_id: string; source_fact_id: string; value: string };
type SummaryRow = FactDefinition & { id: string; period: string; option: string | null; total: string };
type SummaryMetric = Omit<SummaryRow, "period" | "total"> & { values: Record<string, string> };

const basePath = "/api/modules/sync/churchtools";
const maxEvents = 1000;
const maxFacts = 25000;
const maxSummaryRows = 1000;
const numericValueSql = "^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]{1,3})?$";
const sourceEventId = (instanceReference: "$2" | "settings.instance_url") => `COALESCE(
    CASE WHEN provenance.instance_url=${instanceReference} THEN provenance.source_event_id END,
    CASE WHEN provenance.event_id IS NULL AND event.source_system='churchtools' THEN event.source_id END
  )`;
const provenanceJoin = `LEFT JOIN churchtools_service_event_provenance provenance
    ON provenance.department_id=event.department_id AND provenance.event_id=event.id`;
const storedFactsFrom = `FROM churchtools_event_recorded_facts fact
  JOIN churchtools_sync_settings settings ON settings.department_id=fact.department_id AND settings.instance_url=fact.instance_url
  JOIN service_events event ON event.department_id=fact.department_id AND event.id=fact.event_id
  ${provenanceJoin}
  WHERE fact.department_id=$1 AND fact.source_event_id=${sourceEventId("settings.instance_url")}`;

function records(payload: Record<string, unknown>): Record<string, unknown>[] {
  if (!Array.isArray(payload.data) || payload.data.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
    throw new Error("ChurchTools returned an invalid event facts response.");
  }
  return payload.data;
}

function sourceId(value: unknown) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const id = String(value);
  return /^[1-9][0-9]{0,15}$/.test(id) ? id : null;
}

function definitions(payload: Record<string, unknown>) {
  return new Map(records(payload).flatMap((row): Array<[string, FactDefinition]> => {
    const id = sourceId(row.id);
    const label = typeof row.name === "string" ? row.name.trim() : "";
    const kind = row.type ?? row.fieldType;
    if (!id || !label || label.length > 255 || (kind !== "number" && kind !== "select")) return [];
    const unit = kind === "number" && typeof row.unit === "string" ? row.unit.trim().slice(0, 255) || null : null;
    return [[id, { label, kind, unit }]];
  }));
}

async function loadFacts(source: Source, links: EventLink[]) {
  const timeout = AbortSignal.timeout(45_000);
  const known = definitions(await source.read("facts", timeout));
  const imported = new Map<string, Fact>();
  let skipped = 0;
  let read = 0;
  for (let start = 0; start < links.length; start += 50) {
    const batch = new Map(links.slice(start, start + 50).map(link => [link.source_id, link.event_id]));
    for (let page = 1; ; page += 1) {
      const params = new URLSearchParams({ page: String(page), limit: "250" });
      for (const id of batch.keys()) params.append("event_id[]", id);
      const payload = await source.read("events/facts?" + params, timeout);
      const items = records(payload);
      const meta = payload.meta as { pagination?: { current?: unknown; lastPage?: unknown } } | undefined;
      const lastPage = meta?.pagination?.lastPage;
      if (meta?.pagination?.current !== page || typeof lastPage !== "number" || !Number.isInteger(lastPage) || lastPage < 0 || lastPage > 100) {
        throw new Error("ChurchTools event facts pagination is incomplete. Try a shorter date range.");
      }
      read += items.length;
      if (read > maxFacts) throw new Error("Choose a date range with fewer than 25,000 ChurchTools fact values.");
      for (const row of items) {
        const eventId = sourceId(row.eventId);
        const factId = sourceId(row.factId);
        const target = eventId && batch.get(eventId);
        const definition = factId && known.get(factId);
        const raw = row.value;
        const value = typeof raw === "string" || typeof raw === "number" ? String(raw) : "";
        if (!eventId || !factId || !target || !definition || !value.trim() || value.length > 1000
          || (definition.kind === "number" && !Number.isFinite(Number(value)))) { skipped += 1; continue; }
        imported.set(eventId + ":" + factId, { ...definition, event_id: target, source_event_id: eventId, source_fact_id: factId, value });
      }
      if (page >= lastPage) break;
    }
  }
  return { facts: [...imported.values()], skipped };
}

export function registerChurchToolsRecordedEventFacts(routes: FastifyInstance, context: ModuleServerContext,
  loadSource: (departmentId: string) => Promise<Source | null>) {
  const { pool, isDatabaseReady } = context;
  const scope = async (request: FastifyRequest, reply: FastifyReply, manage: boolean) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !isDatabaseReady()) { reply.code(503).send({ error: "The database is unavailable." }); return null; }
    return context.resolveDepartmentId(request, reply, manage, false, manage ? undefined : "events_manage");
  };

  async function links(db: Pick<PoolClient, "query">, departmentId: string, instanceUrl: string, from: string, to: string, lock = false) {
    return (await db.query<EventLink>(`SELECT candidate.event_id,candidate.source_id FROM (
        SELECT event.id AS event_id,${sourceEventId("$2")} AS source_id FROM service_events event ${provenanceJoin}
        WHERE event.department_id=$1 AND event.event_date BETWEEN $3::date AND $4::date
        ORDER BY event.id${lock ? " FOR SHARE OF event" : ""}
      ) candidate WHERE candidate.source_id ~ '^[1-9][0-9]{0,15}$' ORDER BY candidate.event_id LIMIT ${maxEvents + 1}`,
      [departmentId, instanceUrl, from, to])).rows;
  }

  routes.get<{ Params: { id: string } }>(basePath + "/events/:id/imported-facts", { schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    const departmentId = await scope(request, reply, false);
    if (!departmentId) return reply;
    const result = await pool!.query(
      `SELECT fact.source_fact_id AS id,fact.label,fact.kind,fact.unit,fact.value
         ${storedFactsFrom} AND fact.event_id=$2
        ORDER BY lower(fact.label),fact.source_fact_id`, [departmentId, request.params.id],
    );
    return { facts: result.rows };
  });

  routes.get<{ Querystring: { period: string } }>(basePath + "/recorded-event-facts-summary", {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["period"], properties: {
      period: { type: "string", pattern: "^(?:19[1-9][0-9]|2[0-9]{3})-(?:0[1-9]|1[0-2])$" },
    } } },
  }, async (request, reply) => {
    const departmentId = await scope(request, reply, false);
    if (!departmentId) return reply;
    const { period } = request.query;
    const previous = String(Number(period.slice(0, 4)) - 1) + period.slice(4);
    const { rows } = await pool!.query<SummaryRow>(
      `WITH selected AS (
         SELECT fact.source_fact_id AS id,fact.label,fact.kind,fact.unit,
                CASE WHEN fact.kind='select' THEN fact.value END AS option,
                CASE WHEN fact.kind='number' AND fact.value ~ $4 THEN fact.value::numeric END AS number_value,
                event.event_date, event.id AS event_id, fact.imported_at, to_char(event.event_date,'YYYY-MM') AS period
           ${storedFactsFrom} AND event.cancelled_at IS NULL
            AND ((event.event_date >= $2::date AND event.event_date < $2::date + interval '1 month')
              OR (event.event_date >= $3::date AND event.event_date < $3::date + interval '1 month'))
       )
       SELECT id,kind,unit,option,period,(array_agg(label ORDER BY imported_at DESC,event_date DESC,event_id))[1] AS label,
              CASE WHEN kind='number' THEN sum(number_value)::text ELSE count(*)::text END AS total
         FROM selected WHERE kind='select' OR number_value IS NOT NULL
        GROUP BY id,kind,unit,option,period
        ORDER BY period DESC,id,kind,unit,option LIMIT ${maxSummaryRows + 1}`,
      [departmentId, period + "-01", previous + "-01", numericValueSql],
    );
    if (rows.length > maxSummaryRows) return reply.code(422).send({ error: "This comparison contains too many ChurchTools fact values. Use the CSV export for these dates." });
    const metrics = new Map<string, SummaryMetric>();
    for (const { period: date, total, ...row } of rows) {
      const key = JSON.stringify([row.id, row.kind, row.unit, row.option]);
      const existing = metrics.get(key);
      if (existing) existing.values[date] = total;
      else metrics.set(key, { ...row, values: { [date]: total } });
    }
    return { periods: [period, previous], metrics: [...metrics.values()].sort((a, b) =>
      a.label.localeCompare(b.label) || (a.unit ?? "").localeCompare(b.unit ?? "") || (a.option ?? "").localeCompare(b.option ?? "")) };
  });

  routes.get<{ Querystring: { from: string; to: string; includeCancelled?: boolean } }>(basePath + "/recorded-event-facts-export", {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["from", "to"], properties: {
      from: { type: "string", format: "date" }, to: { type: "string", format: "date" }, includeCancelled: { type: "boolean" },
    } } },
  }, async (request, reply) => {
    const departmentId = await scope(request, reply, false);
    if (!departmentId) return reply;
    const { from, to, includeCancelled = false } = request.query;
    if (from > to) return reply.code(400).send({ error: "The end date must be on or after the start date." });
    const { rows } = await pool!.query<{
      event_id: string; title: string; event_date: string; cancelled: boolean;
      source_event_id: string; source_fact_id: string; label: string; kind: "number" | "select"; unit: string | null; value: string;
    }>(
      `SELECT event.id AS event_id,event.title,event.event_date::text,event.cancelled_at IS NOT NULL AS cancelled,
              fact.source_event_id,fact.source_fact_id,fact.label,fact.kind,fact.unit,fact.value
         ${storedFactsFrom} AND event.event_date BETWEEN $2::date AND $3::date
          AND ($4::boolean OR event.cancelled_at IS NULL)
        ORDER BY event.event_date,event.id,lower(fact.label),fact.source_fact_id LIMIT ${maxFacts + 1}`,
      [departmentId, from, to, includeCancelled],
    );
    if (rows.length > maxFacts) return reply.code(422).send({ error: "Choose a shorter date range to export up to 25,000 ChurchTools fact values." });
    return reply.type("text/csv; charset=utf-8")
      .header("Content-Disposition", `attachment; filename="churchtools-event-facts-${from}-to-${to}.csv"`)
      .send(csvDocument(
        ["Event ID", "Date", "Event", "Status", "ChurchTools event ID", "ChurchTools fact ID", "Fact", "Type", "Unit", "Value"],
        rows.map((row) => [
          row.event_id, row.event_date, row.title, row.cancelled ? "Cancelled" : "Active",
          row.source_event_id, row.source_fact_id, row.label, row.kind, row.unit,
          row.kind === "number" && Number.isFinite(Number(row.value)) ? Number(row.value) : row.value,
        ]),
      ));
  });

  routes.post<{ Body: { from: string; to: string } }>(basePath + "/recorded-event-facts", {
    schema: { body: { type: "object", additionalProperties: false, required: ["from", "to"], properties: {
      from: { type: "string", format: "date" }, to: { type: "string", format: "date" },
    } } },
  }, async (request, reply) => {
    const departmentId = await scope(request, reply, true);
    if (!departmentId || !context.validateMutation(request, reply)) return reply;
    const { from, to } = request.body;
    if (to < from || Date.parse(to) - Date.parse(from) > 366 * 86400000) {
      return reply.code(400).send({ error: "Choose an event facts date range of up to one year." });
    }
    let source: Source | null;
    try { source = await loadSource(departmentId); }
    catch { return reply.code(503).send({ error: "The saved ChurchTools connection could not be opened." }); }
    if (!source) return reply.code(404).send({ error: "ChurchTools is not configured for this location." });

    const candidates = await links(pool!, departmentId, source.instanceUrl, from, to);
    if (candidates.length > maxEvents) return reply.code(422).send({ error: "Choose a date range containing up to 1,000 linked events." });
    if (new Set(candidates.map(row => row.source_id)).size !== candidates.length) {
      return reply.code(409).send({ error: "More than one local gathering links to the same ChurchTools event in this range." });
    }
    if (!candidates.length) return { events: 0, facts: 0, skipped: 0 };
    const importedAt = new Date();
    let pulled: Awaited<ReturnType<typeof loadFacts>>;
    try { pulled = await loadFacts(source, candidates); }
    catch (error) { return reply.code(502).send({ error: error instanceof Error ? error.message : "ChurchTools event facts are unavailable." }); }

    const db = await pool!.connect();
    try {
      await db.query("BEGIN");
      if (!await context.lockDepartmentForWrite(db, departmentId)) {
        await db.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const setting = await db.query(
        `SELECT 1 FROM churchtools_sync_settings WHERE department_id=$1 AND instance_url=$2 AND encrypted_login_token=$3 FOR SHARE`,
        [departmentId, source.instanceUrl, source.encryptedToken],
      );
      const current = setting.rowCount ? await links(db, departmentId, source.instanceUrl, from, to, true) : [];
      if (!setting.rowCount || JSON.stringify(current) !== JSON.stringify(candidates)) {
        await db.query("ROLLBACK");
        return reply.code(409).send({ error: "The ChurchTools connection or event links changed. Import the facts again." });
      }
      const saved = await db.query<{ event_id: string }>(
        `INSERT INTO churchtools_event_recorded_facts (department_id,event_id,instance_url,source_event_id,source_fact_id,label,kind,unit,value,imported_at)
         SELECT $1::uuid,record.event_id,$2::text,record.source_event_id,record.source_fact_id,record.label,record.kind,record.unit,record.value,$4::timestamptz
           FROM jsonb_to_recordset($3::jsonb) AS record(event_id uuid,source_event_id text,source_fact_id text,label text,kind text,unit text,value text)
         ON CONFLICT (department_id,event_id,instance_url,source_event_id,source_fact_id) DO UPDATE
           SET label=EXCLUDED.label,kind=EXCLUDED.kind,unit=EXCLUDED.unit,value=EXCLUDED.value,imported_at=EXCLUDED.imported_at
           WHERE churchtools_event_recorded_facts.imported_at <= EXCLUDED.imported_at RETURNING event_id`,
        [departmentId, source.instanceUrl, JSON.stringify(pulled.facts), importedAt],
      );
      await db.query("COMMIT");
      return { events: new Set(saved.rows.map(fact => fact.event_id)).size, facts: saved.rows.length, skipped: pulled.skipped + pulled.facts.length - saved.rows.length };
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally { db.release(); }
  });
}

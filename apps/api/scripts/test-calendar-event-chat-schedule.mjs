import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hook = registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && specifier.endsWith(".js")) return next(specifier.slice(0, -3) + ".ts", context);
    throw error;
  }
} });
const { activeCalendarOccurrence, runCalendarEventChatSchedule } = await import("../src/modules/church-calendar/event-chat-schedule.ts");
const { setServerModuleEnabled } = await import("../src/modules/module-sdk.ts");
const { registerCalendarReplication } = await import("../src/modules/church-calendar/replication.ts");
hook.deregister();

const settings = { calendarIds: ["calendar"], activateDaysBefore: 0, deactivateDaysAfter: 0 };
const original = {
  event_id: "event", original_start: "2026-03-29T09:00:00", starts_at: "2026-03-29T09:00:00",
  recurrence: null, override_start: null, extra: false, time_zone: "Europe/Zurich",
};
const active = (row, now, policy = settings) => activeCalendarOccurrence(row, "America/New_York", Date.parse(now), policy);
assert.equal(active(original, "2026-03-28T22:59:59Z"), false);
assert.equal(active(original, "2026-03-28T23:00:00Z"), true);
assert.equal(active(original, "2026-03-29T21:59:59Z"), true);
assert.equal(active(original, "2026-03-29T22:00:00Z"), false);
assert.equal(active(original, "2026-03-29T22:00:00Z", { ...settings, deactivateDaysAfter: 1 }), true);
const moved = { ...original, override_start: "2026-04-03T11:00:00" };
assert.equal(active(moved, "2026-04-02T23:00:00Z"), true);
assert.equal(active(moved, "2026-04-02T10:00:00Z", { ...settings, activateDaysBefore: 1 }), true);
assert.equal(active(moved, "2026-03-29T10:00:00Z"), false);
assert.equal(active({ ...moved, original_start: "2026-03-31T16:00:00" }, "2026-04-03T10:00:00Z"), false);
assert.equal(active({ ...moved, original_start: "2026-03-31T16:00:00", extra: true }, "2026-04-03T10:00:00Z"), true);
assert.equal(active({ ...original, time_zone: null }, "2026-03-29T02:00:00Z"), false);

setServerModuleEnabled("chat", true);
const run = async ({ hasActor = true, locationWritable = true, available = true, candidates = [], activeIds = [], manual = false, policy = settings } = {}) => {
  const writes = [];
  const emitted = [];
  const db = { async query(sql, args) {
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
    if (sql.includes("to_regclass")) return { rows: [{ available }] };
    if (sql.includes("FOR UPDATE OF settings")) return { rows: [{ ...policy, actor: "actor", zone: "UTC" }] };
    if (sql.includes("FOR SHARE OF membership,actor")) return { rowCount: hasActor ? 1 : 0 };
    if (sql.includes("WITH selected AS")) return { rows: candidates };
    if (sql.includes("AND managed_by_schedule AND active")) return { rows: activeIds.map(event_id => ({ event_id })) };
    if (sql.startsWith("SELECT title,cancelled_at")) return { rows: [{ title: "Event", cancelled_at: null, source_system: null }] };
    if (sql.startsWith("SELECT active,managed_by_schedule")) return { rows: activeIds.includes(args[1]) ? [{ active: true, managed_by_schedule: !manual }] : [] };
    if (sql.startsWith("INSERT INTO module_chat_conversations") || sql.startsWith("INSERT INTO module_chat_event_links") || sql.startsWith("UPDATE module_chat_event_links")) {
      writes.push({ sql, args }); return { rows: [] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  }, release() {} };
  const context = {
    pool: { query: async () => ({ rows: [{ department_id: "department" }] }), connect: async () => db },
    isDatabaseReady: () => true, activation: { isEnabled: () => true },
    lockDepartmentForWrite: async () => locationWritable,
    realtime: { publish: (...args) => emitted.push(args) },
  };
  await runCalendarEventChatSchedule(context, Date.parse("2026-03-29T13:00:00Z"), error => { throw error; });
  return { writes, emitted };
};
const created = await run({ candidates: [original, original], activeIds: ["outside"] });
assert.equal(created.writes.length, 3);
assert.match(created.writes[0].sql, /INSERT INTO module_chat_conversations/);
assert.deepEqual(created.writes.at(-1).args, ["department", "outside", false, true]);
assert.deepEqual(created.emitted, [["module:chat:changed", "department"]]);
const lostGrant = await run({ hasActor: false, candidates: [original], activeIds: ["outside"] });
assert.equal(lostGrant.writes.length, 1);
assert.deepEqual(lostGrant.writes[0].args, ["department", "outside", false, true]);
assert.equal((await run({ candidates: [original], activeIds: ["outside"], policy: { ...settings, calendarIds: [] } })).writes.length, 1);
assert.equal((await run({ locationWritable: false, candidates: [original], activeIds: ["outside"] })).writes.length, 0);
assert.equal((await run({ available: false, candidates: [original], activeIds: ["outside"] })).writes.length, 0);
assert.equal((await run({ candidates: [], activeIds: ["outside"], manual: true })).writes.length, 0);

let adapter;
registerCalendarReplication({ replication: { register: (value) => { adapter = value; } } });
const v7 = { version: 7, calendars: [], appointments: [], exceptions: [], signupSchedules: [], signupDeactivations: [],
  dates: [], images: [], templates: [], generations: [], tags: [], feeds: [], agendaPublications: [], agendaCalendars: [],
  subscriptions: [], bookingLinks: [], emailSubscriptions: [], reminders: [], meetingRequests: [] };
assert.deepEqual((await adapter.prepareSnapshotForPeer(v7, value => value)).eventChatSettings, []);
const incoming = { ...v7, version: 8, eventChatSettings: [{ calendar_ids: ["elsewhere"], activate_days_before: 0, deactivate_days_after: 0, updated_by: null }] };
assert.throws(() => adapter.restoreDependencies.validate(incoming, new Map([["core-site", { tables: {} }]])), /outside the location/);
console.log("Calendar event chat schedule regression checks passed.");

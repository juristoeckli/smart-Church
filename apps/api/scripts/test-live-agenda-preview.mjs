import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import Fastify from "fastify";
import { registerLiveRunSheetRoutes } from "../src/event-live-run-sheet.ts";

const app = Fastify();
const event = randomUUID(), dept = randomUUID();
const plan = [
  { title: "Reading", durationMinutes: 5 },
  { title: "Private song", songId: randomUUID(), durationMinutes: 0 },
  { title: "Section", isSectionHeading: true },
  { title: "Reading", durationMinutes: 10 },
  { title: "Chorus", songId: randomUUID(), durationMinutes: 0 },
].map(item => ({ ...item, agendaItemId: randomUUID() }));
const active = { mode: "paused", index: 0, startedAt: Date.now(), remainingMs: null };
const row = { time_plan: plan, event_date: "2026-12-20", start_time: "10:00", time_zone: "UTC",
  live_run_sheet: { revision: randomUUID(), active, planHash: createHash("sha256").update(JSON.stringify(plan)).digest("hex") } };
registerLiveRunSheetRoutes(app, {
  available: () => true,
  resolveScope(request) { request.authenticatedUser = { id: randomUUID() }; return dept; },
  pool: { async query(sql) {
    if (sql.includes("FROM service_events event")) return { rows: [row] };
    if (sql.startsWith("SELECT enabled FROM worship_song_category_settings")) return { rows: [{ enabled: true }] };
    if (sql.includes("FROM worship_songs song")) return { rows: [{ id: plan[4].songId }] };
    return { rows: [] };
  } },
});
async function read() {
  const result = await app.inject({ method: "GET", url: "/api/events/" + event + "/live-run-sheet" });
  assert.equal(result.statusCode, 200, result.body);
  assert.ok(!result.body.includes("Private song"));
  return result.json().active;
}
try {
  const first = await read();
  assert.equal(first.agendaItemId, plan[0].agendaItemId);
  assert.equal(first.nextIndex, 3);
  assert.equal(first.nextAgendaItemId, plan[3].agendaItemId);
  assert.deepEqual(first.songCues, [{ title: "Restricted song" }]);
  assert.deepEqual(first.includedSongs, ["Restricted song"]);
  assert.deepEqual(first.nextSongCues, [{ title: "Chorus", index: 4, agendaItemId: plan[4].agendaItemId }]);
  active.index = 3;
  const last = await read();
  assert.deepEqual(last.songCues, first.nextSongCues);
  assert.equal(last.nextSongCues, undefined);
  assert.deepEqual(last.includedSongs, ["Chorus"]);
  assert.equal(last.nextTitle, null);
  assert.equal(last.nextIndex, undefined);
  assert.equal(last.nextAgendaItemId, undefined);
  active.index = 0;
  plan.forEach((item, index) => { item.timing = index === 0 ? "before-service" : "service"; });
  row.live_run_sheet.planHash = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
  const preparation = await read();
  assert.deepEqual(preparation.includedSongs ?? [], []);
  assert.equal(preparation.nextIndex, 3);
  assert.deepEqual(preparation.nextSongCues.map(cue => cue.title), ["Restricted song", "Chorus"]);
  active.index = 3;
  const service = await read();
  assert.deepEqual(service.songCues, preparation.nextSongCues);
  console.log("PASS opening songs remain with the service and preserve access restrictions");
  console.log("PASS live agenda preview skips headings and included songs and preserves item identity");
} finally { await app.close(); }

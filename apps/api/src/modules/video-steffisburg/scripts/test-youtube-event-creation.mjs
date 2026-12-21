import assert from "node:assert/strict";
import Fastify from "fastify";
import { registerModuleRoutes } from "../routes.ts";
import { encryptYoutubeToken } from "../youtube.ts";

process.env.SMART_CHURCH_VIDEO_STEFFISBURG_YOUTUBE_TOKEN_KEY = "isolated-test-key";
const departmentId = "00000000-0000-4000-8000-000000000001";
const eventId = "00000000-0000-4000-8000-000000000002";
const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
const event = { id: eventId, title: "Service", event_date: startsAt.slice(0, 10), start_time: startsAt.slice(11, 16), end_time: null, description: "", positions: [], time_plan: [], is_current: false, starts_at_epoch: String(new Date(startsAt).getTime()), source_system: "local" };
const connection = { encrypted_refresh_token: encryptYoutubeToken("test-refresh-token"), channel_id: "test", channel_title: "Test channel", oauth_client_id: "test-client" };
const records = [];
const bound = new Set();
let mode = "reject";
let remoteCreates = 0;
let cleanups = 0;
let localWrites = 0;
let chatMadeForKids = false;
const rows = values => ({ rows: values, rowCount: values.length });

async function query(sql, values = []) {
  if (sql.includes("FROM departments d") && sql.includes("department_memberships")) return rows([{ enabled_modules: ["video-steffisburg"], role: "site_admin" }]);
  if (sql.includes("WITH eligible AS")) return rows([]);
  if (sql.includes("FROM service_events e")) return rows([event]);
  if (sql.includes("FROM video_youtube_connections")) return rows(mode === "disconnected" ? [] : [connection]);
  if (sql.includes("FROM video_module_department_settings")) return rows([{ youtube_client_id: "test-client", youtube_client_secret_encrypted: encryptYoutubeToken("test-secret"), youtube_redirect_uri: "https://test.invalid" }]);
  if (sql.includes("SELECT id, department_id, youtube_broadcast_id")) return rows([]);
  if (sql.includes("SELECT DISTINCT youtube_broadcast_id FROM video_planned_streams")) return rows(records.filter(record => record.title.toLowerCase() === values[2].toLowerCase() && record.scheduled_start_at === values[1]));
  if (sql.includes("SELECT id FROM video_planned_streams")) return rows(records.filter(record => record.youtube_broadcast_id === values[1]));
  if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || sql.includes("pg_advisory_xact_lock")) return rows([]);
  if (sql.includes("INSERT INTO video_planned_streams")) {
    assert.ok(bound.has(values[12]), "A local event was inserted before its YouTube broadcast was bound.");
    if (mode === "storage-error") throw new Error("Simulated database failure");
    localWrites++;
    const record = { id: values[0], event_id: values[2], title: values[3], scheduled_start_at: values[7], youtube_broadcast_id: values[12], youtube_status: "scheduled" };
    records.push(record);
    return rows([record]);
  }
  throw new Error(`Unexpected database query: ${sql}`);
}
const pool = { query, connect: async () => ({ query, release() {} }) };

const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input);
  if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "test-access-token" });
  if (url.pathname.endsWith("/liveStreams")) return Response.json({ items: [{ id: "smart", snippet: { title: "Smart-Church" } }] });
  if (url.pathname.endsWith("/liveBroadcasts/bind")) {
    if (mode === "bind-error") return Response.json({ error: { message: "Binding refused" } }, { status: 400 });
    const id = url.searchParams.get("id");
    assert.equal(url.searchParams.get("streamId"), "smart");
    bound.add(id);
    return Response.json({ id, contentDetails: { boundStreamId: "smart" } });
  }
  if (url.pathname.endsWith("/liveBroadcasts") && init.method === "POST") {
    remoteCreates++;
    if (mode === "reject") return Response.json({ error: { message: "Invalid broadcast settings" } }, { status: 400 });
    return Response.json({ id: `broadcast-${remoteCreates}`, status: { lifeCycleStatus: "created" } });
  }
  if (url.pathname.endsWith("/liveBroadcasts") && (!init.method || init.method === "GET")) {
    const ids = url.searchParams.get("id")?.split(",") ?? [];
    return Response.json({ items: records.filter(record => ids.includes(record.youtube_broadcast_id)).map(record => ({ id: record.youtube_broadcast_id, snippet: { title: record.title, scheduledStartTime: record.scheduled_start_at, liveChatId: "test-chat" }, status: { lifeCycleStatus: "ready", privacyStatus: "unlisted", madeForKids: chatMadeForKids } })) });
  }
  if (url.pathname.endsWith("/videos")) return Response.json({ items: [{ statistics: { likeCount: "0" } }] });
  if (init.method === "DELETE") { cleanups++; return new Response(null, { status: 204 }); }
  throw new Error(`Unexpected YouTube request: ${url.pathname}`);
};

const app = Fastify();
app.decorateRequest("authenticatedUser", null);
app.addHook("preHandler", async request => { request.authenticatedUser = { id: eventId, username: "test" }; });
registerModuleRoutes(app, { pool, isDatabaseReady: () => true, resolveDepartmentId: async () => departmentId, validateMutation: () => true, getVideoWorker: () => null, getDefaultDepartmentId: () => departmentId, realtime: { publish() {} }, replication: { register() {} } });
const create = (title = "Service") => app.inject({ method: "POST", url: "/api/video/planned-streams", payload: { eventId, title, speaker: "", theme: "", scheduledStartAt: startsAt, privacyStatus: "unlisted" } });

try {
  let response = await create();
  assert.equal(response.statusCode, 502, response.body);
  assert.match(response.json().error, /Creating the YouTube broadcast/);
  assert.equal(localWrites, 0);
  mode = "bind-error";
  response = await create();
  assert.equal(response.statusCode, 502, response.body);
  assert.equal(cleanups, 1);
  assert.equal(localWrites, 0);
  mode = "disconnected";
  response = await create();
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(localWrites, 0);
  mode = "success";
  response = await create();
  assert.equal(response.statusCode, 201, response.body);
  assert.equal(response.json().youtube_status, "scheduled");
  assert.equal(localWrites, 1);
  const studioPath = `/api/video/youtube/studio-control?broadcastId=${encodeURIComponent(response.json().youtube_broadcast_id)}`;
  let details = await app.inject({ method: "GET", url: studioPath });
  assert.equal(details.statusCode, 200, details.body);
  assert.equal(details.json().liveChatAvailable, true);
  chatMadeForKids = true;
  details = await app.inject({ method: "GET", url: studioPath });
  assert.equal(details.json().liveChatAvailable, false);
  response = await create();
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(remoteCreates, 3);
  assert.equal(localWrites, 1);
  mode = "storage-error";
  response = await create("Another service");
  assert.equal(response.statusCode, 201, response.body);
  assert.match(response.json().youtube_warning, /YouTube accepted the event/);
  assert.equal(localWrites, 1);
  console.log("PASS YouTube event creation writes local data only after a successful broadcast and binding.");
} finally {
  globalThis.fetch = originalFetch;
  await app.close();
}

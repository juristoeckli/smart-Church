// Run from apps/api with node --import tsx ../web/scripts/test-maintenance-redirect.mjs.
import assert from "node:assert/strict";
import { installMaintenanceResponseHandler } from "../src/maintenance.ts";
import { configureRealtime } from "../src/realtime.ts";

const location = { href: "https://church.test/#video", origin: "https://church.test", protocol: "https:", host: "church.test" };
const redirects = [];
const timers = new Map();
let nextTimer = 0;
let signal = false;
let requests = 0;
let connection;
globalThis.window = {
  location: { ...location, reload: () => redirects.push(location.href) },
  fetch: async () => {
    requests++;
    return new Response(null, { status: 503, headers: signal ? { "X-Smart-Church-Maintenance": "1" } : {} });
  },
  setTimeout: (callback, delay) => { timers.set(++nextTimer, { callback, delay }); return nextTimer; },
  clearTimeout: (id) => timers.delete(id),
};
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 0;
  constructor() { connection = this; }
  close() { this.readyState = 3; this.onclose?.(); }
  open() { this.readyState = 1; this.onopen(); }
};

installMaintenanceResponseHandler();
globalThis.fetch = window.fetch;
configureRealtime("department", true);
connection.open();
assert.equal(timers.size, 0, "No periodic maintenance polling while connected");
await fetch("/api/video/status");
assert.equal(redirects.length, 0, "An ordinary 503 must not trigger a redirect");
signal = true;
await fetch("https://third-party.test/api/status");
assert.equal(redirects.length, 0, "Other origins cannot trigger a redirect");

if (process.argv.includes("--websocket")) {
  connection.onmessage({ data: JSON.stringify({ topic: "system:maintenance", departmentId: "*" }) });
} else if (process.argv.includes("--fallback")) {
  connection.close();
  const pending = [...timers.values()].find(({ delay }) => delay === 0);
  assert.ok(pending, "Disconnect schedules an immediate maintenance check");
  pending.callback();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests, 3);
} else {
  await fetch("/api/video/status");
}
assert.deepEqual(redirects, [location.href]);
await fetch("/api/video/status");
assert.equal(redirects.length, 1, "Simultaneous signals cause a single redirect");
configureRealtime("", false);
console.log("Maintenance redirect verified", process.argv[2] ?? "--response");

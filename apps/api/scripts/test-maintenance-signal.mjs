import assert from "node:assert/strict";
import Fastify from "fastify";
import { maintenanceSignalPath, registerMaintenanceSignal } from "../src/maintenance-signal.ts";
import { RealtimeHub } from "../src/realtime.ts";

const app = Fastify();
const realtime = new RealtimeHub(app.server, async () => ({ id: "test-user", role: "user" }), async () => true, () => true);
let notifications = 0;
registerMaintenanceSignal(app, () => {
  notifications++;
  realtime.publishAll("system:maintenance", { phase: "starting" });
});

// The real Core API applies these checks to regular requests. The internal
// updater notification must complete before it reaches either check.
app.addHook("onRequest", async (request, reply) => {
  if (request.headers["x-test-https"] !== "1") return reply.code(400).send({ error: "Use HTTPS." });
});
app.addHook("preHandler", async (_request, reply) => reply.code(401).send({ error: "Sign in to continue." }));
app.post("/api/ordinary", async () => ({ ok: true }));

const sockets = [];
function watchMaintenance(url, departmentId) {
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}/api/realtime?departmentId=${departmentId}`);
  sockets.push(socket);
  const connected = new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  const notification = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("No realtime maintenance event received.")), 3000);
    socket.addEventListener("message", ({ data }) => {
      const event = JSON.parse(data);
      if (event.topic === "system:maintenance") {
        clearTimeout(timeout);
        resolve(event);
      }
    });
  });
  return { connected, notification };
}

try {
  const origin = await app.listen({ host: "127.0.0.1", port: 0 });
  const clients = [
    watchMaintenance(origin, "00000000-0000-4000-8000-000000000001"),
    watchMaintenance(origin, "00000000-0000-4000-8000-000000000002"),
  ];
  await Promise.all(clients.map(client => client.connected));

  for (const request of [
    { remoteAddress: "192.0.2.42", headers: { host: "127.0.0.1:3001" } },
    { remoteAddress: "127.0.0.1", headers: { host: "127.0.0.1:3001", "x-forwarded-for": "192.0.2.42" } },
    { remoteAddress: "127.0.0.1", headers: { host: "127.0.0.1:3001", origin: "https://example.test" } },
    { remoteAddress: "127.0.0.1", headers: { host: "example.test" } },
  ]) {
    const response = await app.inject({ method: "POST", url: maintenanceSignalPath, ...request });
    assert.equal(response.statusCode, 404);
  }
  assert.equal(notifications, 0);
  assert.equal((await app.inject({ method: "POST", url: "/api/ordinary", headers: { "x-test-https": "1" } })).statusCode, 401);

  // Use the same unauthenticated Node fetch as deploy/update.sh.
  const response = await fetch(`${origin}${maintenanceSignalPath}`, { method: "POST" });
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(await response.json(), { notified: true });
  assert.equal(notifications, 1);
  for (const event of await Promise.all(clients.map(client => client.notification))) {
    assert.deepEqual(event, { topic: "system:maintenance", departmentId: "*", payload: { phase: "starting" } });
  }
  console.log("PASS maintenance updater notification reaches connected sessions without bypassing ordinary API authentication.");
} finally {
  for (const socket of sockets) socket.close();
  realtime.close();
  await app.close();
}

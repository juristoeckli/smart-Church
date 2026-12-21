import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

export const maintenanceSignalPath = "/api/internal/maintenance/starting";

function isLocalMaintenanceRequest(request: FastifyRequest) {
  const address = request.raw.socket.remoteAddress;
  const isLoopback = address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
  const isLoopbackHost = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(request.headers.host ?? "");
  const isForwardedOrBrowserRequest = Object.keys(request.headers).some((header) =>
    header === "forwarded" || header.startsWith("x-forwarded-") ||
    ["x-real-ip", "via", "origin", "referer", "sec-fetch-site", "sec-fetch-dest"].includes(header),
  );
  return request.method === "POST" && request.url === maintenanceSignalPath && isLoopback && isLoopbackHost && !isForwardedOrBrowserRequest;
}

/** The deployment updater calls this endpoint directly inside the API container. */
export function registerMaintenanceSignal(app: FastifyInstance, notify: () => void) {
  const handleSignal = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!isLocalMaintenanceRequest(request)) return reply.code(404).send({ error: "Not found." });
    notify();
    return reply.header("Cache-Control", "no-store").send({ notified: true });
  };

  // Complete this internal request before browser HTTPS, session and department
  // write-fence checks. It only sends a realtime notification and writes no data.
  app.addHook("onRequest", async (request, reply) => {
    if (request.url === maintenanceSignalPath && request.method === "POST") return handleSignal(request, reply);
  });
  app.post(maintenanceSignalPath, handleSignal);
}

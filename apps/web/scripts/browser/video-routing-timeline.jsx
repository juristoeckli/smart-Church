import React from "react";
import { createRoot } from "react-dom/client";
import { VideoModule } from "../../src/modules/video-steffisburg/VideoModule";

const initial = { connected: true, inputs: ["Input 1", "Input 2"], outputs: ["Output 1"], routes: [0], locks: ["U"] };
const routed = { ...initial, routes: [1] };
const locked = { ...routed, locks: ["L"] };
const event = (id, time, kind, state, user, changes = [], details = []) => ({ id, time, kind, state, user, changes, details });
let events = [
  event("initial", 1, "baseline", initial, "initial baseline"),
  event("unchanged1", 2, "baseline", initial, "unchanged baseline 1"),
  event("route", 3, "change", routed, "route operator", [{ output: 0, before: 0, after: 1, user: "route operator" }]),
  event("unchanged2", 4, "baseline", routed, "unchanged baseline 2"),
  event("changed-baseline", 5, "baseline", locked, "changed baseline"),
  event("unchanged3", 6, "baseline", locked, "unchanged baseline 3"),
  event("lock-change", 7, "change", routed, "lock operator", [], [{ field: "locks", index: 0, before: "L", after: "U", user: "lock operator" }]),
];

window.fetch = async path => {
  if (path === "/api/video/status") return Response.json({ available: true, worker: { state: "ready" }, status: { sites: [{ id: "site", name: "Site", encoders: [], devices: [{ id: "router", name: "Videohub", type: "videohub" }] }], videohubs: { "site|router": routed } } });
  if (path.startsWith("/api/video/history?")) return Response.json({ events });
  throw new Error(`Unexpected request: ${path}`);
};

createRoot(document.getElementById("root")).render(<VideoModule language="en" departmentId="test" csrfToken="test" capabilities={{ canOperateStreaming: true, canManageEncoders: true, canManageRouting: true, canAdminRouting: true }} tab="Routing" onTabChange={() => {}} />);

const waitFor = async lookup => {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = lookup();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for the routing timeline.");
};

try {
  const timeline = await waitFor(() => {
    const panel = document.querySelector(".video-history-panel");
    return panel?.querySelector(".video-timeline-event") ? panel : null;
  });
  const visible = [...timeline.querySelectorAll(".video-timeline-event")];
  if (visible.length !== 3 || !timeline.textContent.includes("3 events") || !timeline.textContent.includes("route operator") || !timeline.textContent.includes("lock operator") || !timeline.textContent.includes("Router state differs from the previous observation.")) throw new Error("The timeline did not retain the real routing and lock changes.");
  if (timeline.textContent.includes("unchanged baseline") || timeline.textContent.includes("initial baseline")) throw new Error("An unchanged baseline was displayed.");
  events = [event("initial", 1, "baseline", initial, "initial baseline"), event("duplicate", 2, "baseline", initial, "unchanged baseline")];
  timeline.querySelector('[aria-label="Refresh timeline"]').click();
  await waitFor(() => timeline.textContent.includes("0 events") && !timeline.querySelector(".video-timeline-event"));
  document.body.textContent = "PASS Videohub routing baseline filtering";
} catch (failure) {
  document.body.textContent = `FAIL ${failure.message}`;
}

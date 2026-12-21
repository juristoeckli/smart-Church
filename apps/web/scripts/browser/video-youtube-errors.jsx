import React from "react";
import { createRoot } from "react-dom/client";
import { VideoModule } from "../../src/modules/video-steffisburg/VideoModule";

const event = { id: "service", title: "Gottesdienst", eventDate: "2026-12-27", startTime: "10:00", speaker: "Speaker", theme: "Theme", source: "local", startsAt: "2026-12-27T09:00:00Z", isCurrent: false };
const error = "Selecting the YouTube stream key: The reusable stream was not found.";
let pending = [];
let retryRequests = 0;
let createRequests = 0;
window.fetch = async (path, options = {}) => {
  if (path === "/api/video/status") return Response.json({ available: true, worker: { state: "ready" }, status: { sites: [] } });
  if (path === "/api/video/planned-streams" && options.method === "POST") {
    createRequests++;
    if (createRequests > 1) return Response.json({ error: "Validating the selected YouTube playlist: The playlist was not found." }, { status: 400 });
    pending = [{ id: "pending", eventId: event.id, title: event.title, description: "", speaker: event.speaker, theme: event.theme, startsAt: event.startsAt, privacyStatus: "unlisted", youtubeStatus: "error", youtubeError: error, studioUrl: "" }];
    return Response.json({ id: "pending", youtube_status: "error", youtube_error: error }, { status: 201 });
  }
  if (path === "/api/video/planned-streams") return Response.json({ nextEvent: event, adjacentEvents: [], streams: [], pendingStreams: pending, playlists: [], youtube: { connected: true, configured: true, channelTitle: "Test channel" } });
  if (path === "/api/video/planned-streams/pending/sync") {
    retryRequests++;
    return Response.json({ error: "YouTube authorization: The token expired." }, { status: 502 });
  }
  if (path === "/api/video/youtube/studio-control") return Response.json({ broadcasts: [], activeBroadcasts: [] });
  if (path === "/api/video/youtube/past-streams") return Response.json({ streams: [] });
  throw new Error(`Unexpected request: ${path}`);
};

createRoot(document.getElementById("root")).render(<VideoModule language="en" departmentId="test" csrfToken="test" capabilities={{ canOperateStreaming: true, canManageEncoders: true, canManageRouting: true, canAdminRouting: true }} tab="Overview" onTabChange={() => {}} />);

const waitFor = async (lookup) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = lookup();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for the video interface.");
};
const button = (label, container = document) => [...container.querySelectorAll("button")].find(element => element.textContent.trim() === label && !element.disabled);

try {
  (await waitFor(() => button("Create Stream"))).click();
  (await waitFor(() => button("NEW EVENT"))).click();
  (await waitFor(() => button("Create stream", document.querySelector(".video-stream-wizard") ?? document))).click();
  let modal = await waitFor(() => document.querySelector("dialog[open]"));
  if (!modal.matches(":modal") || !modal.textContent.includes("YouTube scheduling failed") || !modal.textContent.includes(error) || !modal.textContent.includes("saved locally")) throw new Error("Creation failure was not shown in the error dialog.");
  button("OK", modal).click();
  await waitFor(() => !document.querySelector("dialog[open]"));
  (await waitFor(() => button("Schedule on YouTube"))).click();
  modal = await waitFor(() => document.querySelector("dialog[open]"));
  if (retryRequests !== 1 || !modal.textContent.includes("YouTube authorization: The token expired.")) throw new Error("Retry failure was not shown in the error dialog.");
  button("OK", modal).click();
  await waitFor(() => !document.querySelector("dialog[open]"));
  (await waitFor(() => button("Create Stream"))).click();
  (await waitFor(() => button("NEW EVENT"))).click();
  (await waitFor(() => button("Create stream", document.querySelector(".video-stream-wizard") ?? document))).click();
  modal = await waitFor(() => document.querySelector("dialog[open]"));
  if (!modal.textContent.includes("Validating the selected YouTube playlist") || !document.querySelector(".video-stream-wizard")) throw new Error("Validation failure did not preserve the stream settings.");
  button("OK", modal).click();
  await waitFor(() => !document.querySelector("dialog[open]"));
  if (!document.querySelector(".video-stream-wizard")) throw new Error("Closing the error dialog closed the stream settings.");
  document.body.textContent = "PASS YouTube scheduling error dialogs";
} catch (failure) {
  document.body.textContent = `FAIL ${failure.message}`;
}

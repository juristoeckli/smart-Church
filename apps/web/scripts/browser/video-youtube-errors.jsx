import React from "react";
import { createRoot } from "react-dom/client";
import { VideoModule } from "../../src/modules/video-steffisburg/VideoModule";

const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
const event = { id: "service", title: "Gottesdienst", eventDate: startsAt.slice(0, 10), startTime: startsAt.slice(11, 16), speaker: "Speaker", theme: "Theme", source: "local", startsAt, isCurrent: false };
const error = "Selecting the YouTube stream key: The reusable stream was not found.";
const legacyPending = [{ id: "legacy", title: "Old failed stream", youtubeStatus: "error", youtubeError: error }];
let streams = [];
let createRequests = 0;
window.fetch = async (path, options = {}) => {
  if (path === "/api/video/status") return Response.json({ available: true, worker: { state: "ready" }, status: { sites: [] } });
  if (path === "/api/video/planned-streams" && options.method === "POST") {
    createRequests++;
    if (createRequests === 1) return Response.json({ error }, { status: 502 });
    if (createRequests === 2) return Response.json({ error: "Validating the selected YouTube playlist: The playlist was not found." }, { status: 400 });
    streams = [{ id: "created", eventId: event.id, title: "Successful YouTube event", description: "", speaker: event.speaker, theme: event.theme, startsAt: event.startsAt, privacyStatus: "unlisted", youtubeStatus: "scheduled", youtubeBroadcastId: "broadcast", studioUrl: "https://studio.youtube.com/" }];
    return Response.json({ id: "created", youtube_status: "scheduled", youtube_broadcast_id: "broadcast" }, { status: 201 });
  }
  if (path === "/api/video/planned-streams") return Response.json({ nextEvent: event, adjacentEvents: [], streams, pendingStreams: legacyPending, playlists: [], youtube: { connected: true, configured: true, channelTitle: "Test channel" } });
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
  if (!modal.matches(":modal") || !modal.textContent.includes("YouTube scheduling failed") || !modal.textContent.includes(error) || modal.textContent.includes("saved locally")) throw new Error("Creation failure was not shown directly in the error dialog.");
  button("OK", modal).click();
  await waitFor(() => !document.querySelector("dialog[open]"));
  if (document.body.textContent.includes("Old failed stream") || document.body.textContent.includes("Streams awaiting scheduling") || button("Schedule on YouTube")) throw new Error("An old or failed scheduling attempt appeared in the overview.");
  (await waitFor(() => button("Create stream", document.querySelector(".video-stream-wizard") ?? document))).click();
  modal = await waitFor(() => document.querySelector("dialog[open]"));
  if (!modal.textContent.includes("Validating the selected YouTube playlist") || !document.querySelector(".video-stream-wizard")) throw new Error("Validation failure did not preserve the stream settings.");
  button("OK", modal).click();
  await waitFor(() => !document.querySelector("dialog[open]"));
  if (!document.querySelector(".video-stream-wizard")) throw new Error("Closing the error dialog closed the stream settings.");
  (await waitFor(() => button("Create stream", document.querySelector(".video-stream-wizard") ?? document))).click();
  await waitFor(() => document.body.textContent.includes("Successful YouTube event") && !document.querySelector(".video-stream-wizard"));
  if (document.body.textContent.includes("Old failed stream") || document.body.textContent.includes("Streams awaiting scheduling") || createRequests !== 3) throw new Error("The overview did not contain only the successfully created broadcast.");
  document.body.textContent = "PASS YouTube scheduling error dialogs";
} catch (failure) {
  document.body.textContent = `FAIL ${failure.message}`;
}

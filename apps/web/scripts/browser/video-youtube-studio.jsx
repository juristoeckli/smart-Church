import React from "react";
import { createRoot } from "react-dom/client";
import { VideoModule } from "../../src/modules/video-steffisburg/VideoModule";

// Exercise the iframe URL and placement without contacting YouTube.
const csp = document.createElement("meta");
csp.httpEquiv = "Content-Security-Policy";
csp.content = "frame-src 'none'";
document.head.append(csp);
document.documentElement.dataset.theme = "light";

const primary = { id: "primary-test", title: "Musical", status: "ready", privacyStatus: "unlisted", startsAt: null, studioUrl: "https://studio.youtube.com/" };
const second = { id: "second-test", title: "Other broadcast", status: "ready", privacyStatus: "unlisted", startsAt: null, studioUrl: "https://studio.youtube.com/" };
const past = { id: "past-test", title: "Past event", startsAt: null, endedAt: null, thumbnailUrl: null, privacyStatus: "unlisted", viewCount: 0, likeCount: 0, watchUrl: "https://www.youtube.com/watch?v=past-test", studioUrl: "https://studio.youtube.com/" };
const clipboard = [];
Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async value => clipboard.push(value) } });
window.fetch = async path => {
  if (path === "/api/video/status") return Response.json({ available: true, worker: { state: "ready" }, status: { sites: [] } });
  if (path === "/api/video/planned-streams") return Response.json({ nextEvent: null, adjacentEvents: [], streams: [], playlists: [], youtube: { connected: true, configured: true, channelTitle: "Test channel" } });
  if (path === "/api/video/youtube/studio-control") return Response.json({ broadcasts: [primary, second], activeBroadcasts: [] });
  if (path.startsWith("/api/video/youtube/studio-control?")) {
    const broadcastId = new URLSearchParams(path.split("?")[1]).get("broadcastId");
    const broadcast = [primary, second].find(item => item.id === broadcastId);
    return Response.json({ ...broadcast, broadcastId, liveChatAvailable: broadcastId === primary.id, previewUrl: null, streamStatus: "active", streamQuality: { status: "good", issues: [] }, concurrentViewers: 0, likeCount: 0 });
  }
  if (path === "/api/video/youtube/past-streams") return Response.json({ streams: [past] });
  throw new Error(`Unexpected request: ${path}`);
};

createRoot(document.getElementById("root")).render(<VideoModule language="en" departmentId="test" csrfToken="test" capabilities={{ canOperateStreaming: true, canManageEncoders: true, canManageRouting: true, canAdminRouting: true }} tab="Overview" onTabChange={() => {}} />);

const waitFor = async lookup => {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = lookup();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for YouTube Studio.");
};
const button = (label, container) => [...container.querySelectorAll("button")].find(element => element.textContent.trim() === label);

try {
  const studio = await waitFor(() => document.querySelector(".video-youtube-studio-controls"));
  const chat = await waitFor(() => studio.querySelector("iframe[title='YouTube live chat']"));
  const url = new URL(chat.src);
  if (url.origin !== "https://www.youtube.com" || url.pathname !== "/live_chat" || url.searchParams.get("v") !== primary.id || url.searchParams.get("embed_domain") !== window.location.hostname) throw new Error("The live chat used the wrong broadcast or embedding domain.");
  if (url.searchParams.has("dark_theme") || chat.style.colorScheme !== "light") throw new Error("The chat did not initially use light mode.");
  document.documentElement.dataset.theme = "dark";
  await waitFor(() => new URL(chat.src).searchParams.get("dark_theme") === "1" && chat.style.colorScheme === "dark");
  const popout = studio.querySelector(".video-youtube-live-chat-heading a");
  if (new URL(popout.href).searchParams.get("dark_theme") !== "1") throw new Error("The popout link did not use dark mode.");
  document.documentElement.dataset.theme = "light";
  await waitFor(() => !new URL(chat.src).searchParams.has("dark_theme") && chat.style.colorScheme === "light");
  if (new URL(popout.href).searchParams.has("dark_theme")) throw new Error("The popout link did not return to light mode.");
  const controls = studio.querySelector(".video-youtube-studio-actions");
  if (!button("Go live", controls) || !button("End stream", controls) || !button("Copy link", controls)) throw new Error("The copy action was not placed with the broadcast controls.");
  const header = studio.closest(".video-youtube-studio").querySelector(".video-panel-heading");
  if (button("Copy link", header)) throw new Error("The copy action is still in the header.");
  button("Copy link", controls).click();
  await waitFor(() => clipboard.includes(`https://www.youtube.com/watch?v=${primary.id}`));
  const pastList = await waitFor(() => document.querySelector(".video-youtube-past-list"));
  button("Copy link", pastList).click();
  await waitFor(() => clipboard.includes(past.watchUrl));
  const selector = document.getElementById("video-youtube-broadcast");
  selector.value = second.id;
  selector.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => studio.textContent.includes("Other broadcast") && studio.textContent.includes("Live chat is unavailable for this broadcast."));
  if (studio.querySelector("iframe[title='YouTube live chat']")) throw new Error("The previous broadcast's chat remained visible after selection changed.");
  button("Copy link", controls).click();
  await waitFor(() => clipboard.includes(`https://www.youtube.com/watch?v=${second.id}`));
  document.body.textContent = "PASS YouTube Studio copy link and live chat";
} catch (failure) {
  document.body.textContent = `FAIL ${failure.message}`;
}

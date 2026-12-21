import React from "react";
import { createRoot } from "react-dom/client";
import { VideoModule } from "../../src/modules/video-steffisburg/VideoModule";

const matrix = { connected: true, inputs: ["Camera", "Computer"], outputs: ["Projector", "Monitor"], routes: [0, 0], locks: ["U", "L"] };
const presets = [{ id: "locked", name: "Locked preset", revision: "old" }, { id: "regular", name: "Service preset", revision: "old" }];
let recalls = 0;
let previews = 0;
window.fetch = async (path, options = {}) => {
  if (path === "/api/video/status") return Response.json({ available: true, worker: { state: "ready" }, status: { sites: [{ id: "site", name: "Site", encoders: [], devices: [{ id: "router", name: "Videohub", type: "videohub" }] }], videohubs: { "site|router": matrix } } });
  if (path.startsWith("/api/video/history?")) return Response.json({ events: [] });
  if (path === "/api/video/videohub-presets") {
    const body = JSON.parse(options.body);
    if (body.operation === "list") return Response.json({ presets });
    if (body.operation === "preview") {
      previews++;
      const locked = body.id === "locked";
      return Response.json({ name: presets.find(preset => preset.id === body.id).name, revision: `preview-${previews}`, expected_routes: [0, 0], changes: [{ output: locked ? 1 : 0, output_label: locked ? "Monitor" : "Projector", from_input: 0, from_label: "Camera", to_input: 1, to_label: "Computer", locked }] });
    }
    if (body.operation === "recall") {
      recalls++;
      if (body.id !== "regular" || body.revision !== `preview-${previews}` || JSON.stringify(body.expected_routes) !== "[0,0]" || !body.confirmed) return Response.json({ error: "Recall did not match the reviewed preset." }, { status: 400 });
      if (recalls === 1) return Response.json({ error: "Routing changed elsewhere. Review the recall again." }, { status: 400 });
      return Response.json({ message: "Routing preset recalled and verified" });
    }
  }
  throw new Error(`Unexpected request: ${path}`);
};

createRoot(document.getElementById("root")).render(<VideoModule language="en" departmentId="test" csrfToken="test" capabilities={{ canOperateStreaming: true, canManageEncoders: true, canManageRouting: true, canAdminRouting: true }} tab="Routing" onTabChange={() => {}} />);

const waitFor = async lookup => {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = lookup();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for the preset review.");
};
const button = (label, container = document) => [...container.querySelectorAll("button")].find(element => element.textContent.trim() === label);
const review = name => {
  const row = [...document.querySelectorAll(".video-preset-row")].find(element => element.textContent.includes(name));
  return row ? button("Review", row) : null;
};
const confirmation = () => document.querySelector(".video-preset-confirm");

try {
  (await waitFor(() => button("Presets"))).click();
  (await waitFor(() => review("Locked preset"))).click();
  let dialog = await waitFor(() => confirmation()?.textContent.includes("Monitor") ? confirmation() : null);
  if (!dialog.textContent.includes("Camera → Computer") || !dialog.textContent.includes("Locked") || !button("Load preset", dialog).disabled || recalls) throw new Error("A locked routing change was not blocked.");
  button("Cancel", dialog).click();
  (await waitFor(() => review("Service preset"))).click();
  dialog = await waitFor(() => confirmation()?.textContent.includes("Projector") ? confirmation() : null);
  if (!dialog.textContent.includes("Camera → Computer") || button("Load preset", dialog).disabled || recalls) throw new Error("The unlocked routing changes were not previewed.");
  button("Load preset", dialog).click();
  dialog = await waitFor(() => confirmation()?.textContent.includes("Routing changed elsewhere") ? confirmation() : null);
  if (!button("Load preset", dialog).disabled || recalls !== 1) throw new Error("The stale preview was still usable after recall failed.");
  button("Review again", dialog).click();
  dialog = await waitFor(() => confirmation()?.textContent.includes("Projector") && !button("Load preset", confirmation()).disabled ? confirmation() : null);
  button("Load preset", dialog).click();
  await waitFor(() => recalls === 2 && !confirmation());
  document.body.textContent = "PASS Videohub routing preset review";
} catch (failure) {
  document.body.textContent = `FAIL ${failure.message}`;
}

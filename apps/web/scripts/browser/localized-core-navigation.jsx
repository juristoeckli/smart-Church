import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "../../src/App";
import { translateFor } from "../../src/i18n";

let language = "de";
const department = { id: "site", location: "Test location", timeZone: "Europe/Zurich", role: "site_admin", enabledModules: [], permissions: [] };
const menuPreferences = { order: [], hidden: [], hiddenSections: [], sections: [{ id: "custom", name: "Custom shortcuts", itemIds: ["duplicate-resource"] }], duplicates: [{ id: "duplicate-resource", targetId: "core:Resources" }] };
window.fetch = async input => {
  const path = String(input).split("?")[0];
  if (path === "/api/auth/status") return Response.json({ authenticated: true, setupRequired: false, csrfToken: "test", user: { id: "user", username: "test", displayName: "Test User", role: "user", mustChangePassword: false, dateTimeFormat: "DD.MM.YYYY HH:MM", language, languageIsCustom: true, serverPermissions: [], menuPreferences } });
  if (path === "/api/departments") return Response.json([department]);
  if (path === "/api/branding") return Response.json({ logoDataUrl: null });
  if (path === "/api/health") return Response.json({ status: "ok", services: { api: "ok", database: "ok" } });
  if (["/api/contacts", "/api/resources", "/api/resource-bookings", "/api/events", "/api/groups", "/api/service-plan-templates", "/api/worship/songs", "/api/event-position-swaps", "/api/events/volunteer-qualifications"].includes(path)) return Response.json([]);
  return Response.json({ error: "Unavailable in fixture" }, { status: 404 });
};
window.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  constructor() { queueMicrotask(() => this.onopen?.()); }
  send() {}
  close() { this.readyState = 3; this.onclose?.(); }
};

const root = createRoot(document.getElementById("root"));
const pages = [
  ["nav.people", "#people"], ["nav.events", "#services-events"], ["nav.groups", "#groups"],
  ["nav.resources", "#resources"], ["nav.overview", "#overview"],
];
const waitFor = async condition => {
  for (let attempt = 0; attempt < 120; attempt++) {
    const result = condition();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`Navigation did not complete in ${language}: ${window.location.hash}`);
};
const navButtons = key => [...document.querySelectorAll(".main-nav button.nav-item")].filter(button => button.textContent.trim() === translateFor(language, key));

try {
  for (language of ["de", "fr", "it", "en"]) {
    window.history.replaceState(null, "", "#overview");
    root.render(<App key={language} />);
    await waitFor(() => document.querySelector(".brand-location")?.textContent.includes(department.location) && navButtons("nav.resources").length === 2);
    for (const [key, hash] of pages) {
      const button = await waitFor(() => navButtons(key)[0]);
      button.click();
      await waitFor(() => window.location.hash === hash && button.getAttribute("aria-current") === "page");
    }
    const duplicate = navButtons("nav.resources")[1];
    duplicate.click();
    await waitFor(() => window.location.hash === "#resources" && duplicate.getAttribute("aria-current") === "page");
  }
  root.unmount();
  document.body.textContent = "PASS localized core navigation";
} catch (error) { document.body.textContent = `FAIL ${error.message}`; }

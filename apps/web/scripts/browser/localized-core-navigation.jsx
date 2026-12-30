import React from "react";
import { createRoot } from "react-dom/client";
import { servicePlanLinkFromHash } from "../../src/service-plan-link";
import { timingWarnings } from "../../src/RunSheetTimingReview";
import { App } from "../../src/App";
import { translateFor } from "../../src/i18n";

let language = "de";
let dateTimeFormat = "DD.MM.YYYY HH:MM";
let rejectPreference = false;
const eventId = "00000000-0000-4000-8000-000000000002";
const cueId = "00000000-0000-4000-8000-000000000004";
const privateId = "00000000-0000-4000-8000-000000000005";
const audioId = "00000000-0000-4000-8000-000000000003";
let fileRequests = 0;
const cancellations = [];
let allowFiles = true;
let hiddenRole = false;
const department = { id: "00000000-0000-4000-8000-000000000001", location: "Test location", timeZone: "Europe/Zurich", role: "site_admin", enabledModules: [], permissions: [] };
const menuPreferences = { order: [], hidden: [], hiddenSections: [], sections: [{ id: "custom", name: "Custom shortcuts", itemIds: ["duplicate-resource"] }], duplicates: [{ id: "duplicate-resource", targetId: "core:Resources" }] };
window.fetch = async (input, options) => {
  const path = String(input).split("?")[0];
  if (path === "/api/auth/status") return Response.json({ authenticated: true, setupRequired: false, csrfToken: "test", user: { id: "user", username: "test", displayName: "Test User", role: "user", mustChangePassword: false, dateTimeFormat, language, languageIsCustom: true, serverPermissions: [], menuPreferences } });
  if (path === "/api/auth/preferences" && options?.method === "PUT") {
    if (rejectPreference) return Response.json({ error: "Test preference failure" }, { status: 400 });
    const preference = JSON.parse(options.body);
    if (preference.language) language = preference.language;
    if (preference.dateTimeFormat) dateTimeFormat = preference.dateTimeFormat;
    return Response.json({ language, languageIsCustom: true, dateTimeFormat });
  }
  if (path === "/api/events/" + eventId + "/cancel") {
    cancellations.push(JSON.parse(options.body));
    if (cancellations.length === 2) return Response.json({ error: "Removed" }, { status: 404 });
    return Response.json({ error: "Schedule conflict" }, { status: 409 });
  }
  if (path === "/api/events/" + eventId + "/files") {
    fileRequests++;
    return Response.json({ attached: [], available: [] });
  }
  if (path === "/api/events" && cancellations.length === 2) {
    cancellations.push("refreshed");
    return Response.json([]);
  }
  if (path === "/api/events" && location.hash.includes("/" + eventId)) return Response.json([{
    id: eventId, seriesId: "series", rosterRevision: allowFiles ? "1234567.123456" : undefined, canViewAttachments: allowFiles, title: "Linked service", eventDate: "2027-01-03", startTime: "10:00", endTime: "11:00",
    kind: "service", location: "Hall", assetIds: [], timePlan: location.hash.includes("/cue/") ? [
      { title: "Welcome", agendaItemId: audioId, startTime: "10:00", durationMinutes: 10 },
      { title: "Welcome", agendaItemId: cueId, startTime: "10:05", durationMinutes: 60 },
      { title: "Restricted", agendaItemId: privateId, songRestricted: true },
    ] : [],
    positions: [hiddenRole ? { name: "" } : { name: "Audio", staffingRoleId: audioId, contactId: "me", canRespond: true, responseStatus: "pending" }],
  }, ...["02", "04", "05", ...(cancellations.length ? ["06"] : [])].map(day => ({
    id: "date-" + day, registrationCount: Number(day), registrationWaitlistCount: day === "04" ? 2 : 0, seriesId: "series", rosterRevision: "1234567.123456", title: "Service " + day,
    eventDate: "2027-01-" + day, startTime: "10:00", endTime: "11:00", positions: [],
    cancelledAt: day === "05" ? "2026-12-01T10:00:00Z" : null,
  }))]);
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
  const settings = await waitFor(() => navButtons("nav.settings")[0]);
  settings.click();
  const formatSection = await waitFor(() => document.querySelector('[aria-labelledby="date-time-format-title"]'));
  const languageSection = document.querySelector('[aria-labelledby="language-preference-title"]');
  const select = (section, value) => {
    const input = section.querySelector("select");
    input.value = value;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const save = async section => (await waitFor(() => section.querySelector("button:not(:disabled)"))).click();
  document.querySelector(".topbar-language-button").click();
  const german = await waitFor(() => [...document.querySelectorAll(".topbar-language-menu button")].find(button => button.textContent === translateFor("en", "language.german")));
  german.click();
  await waitFor(() => languageSection.querySelector('[role="status"]')?.textContent === translateFor("de", "settings.personal.languageSaved"));
  if (formatSection.querySelector(".personal-preference-feedback")) throw new Error("Language feedback leaked into date format");
  select(formatSection, "YYYY-MM-DD HH:MM");
  await save(formatSection);
  await waitFor(() => formatSection.querySelector('[role="status"]')?.textContent === translateFor("de", "settings.personal.formatSaved"));
  if (formatSection.querySelector(".personal-preference-feedback-error") || languageSection.querySelector(".personal-preference-feedback-error")) throw new Error("Successful preference displayed as an error");
  rejectPreference = true;
  select(formatSection, "DD.MM.YYYY HH:MM");
  await save(formatSection);
  await waitFor(() => formatSection.querySelector('[role="alert"].personal-preference-feedback-error')?.textContent === "Test preference failure");
  if (languageSection.querySelector('[role="alert"]')) throw new Error("Date format error leaked into language");
  rejectPreference = false;
  select(languageSection, "en");
  await save(languageSection);
  await waitFor(() => languageSection.querySelector('[role="status"]')?.textContent === translateFor("en", "settings.personal.languageSaved"));
  menuPreferences.startPageId = "core:Resources";
  let copied;
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async value => { copied = value; } } });
  const duty = "#services-events/" + department.id + "/" + eventId + "/duties/1";
  const position = duty.replace("/duties/1", "/positions/1/1234567.123456");
  for (const invalid of ["0/123", "41/123", "1/abc", "1/12.1234567", "1/1/2", "2/"]) {
    if (servicePlanLinkFromHash(position.replace("1/1234567.123456", invalid))) throw Error("Invalid position link accepted");
  }
  const memberLink = position.replace("1234567.123456", "role-" + audioId);
  const changedRole = memberLink.replace(audioId, eventId);
  const stale = position.replace("1234567.", "1234566.");
  const overnight = { startTime: "23:30", endTime: "00:30", timePlan: [
    { startTime: "23:45", durationMinutes: 15 },
    { startTime: "00:10", durationMinutes: 30 },
  ] };
  const imported = timingWarnings({ startTime: "10:00", endTime: "11:00", timePlan: [
    { timing: "before-service", durationMinutes: 15 },
    { timing: "service", durationMinutes: 15 },
    { timing: "service", durationMinutes: 0, songId: audioId, sourceOffsetMinutes: 2 },
    { timing: "service", durationMinutes: 2, sourceOffsetMinutes: 5 },
    { timing: "service", durationMinutes: 10, sourceOffsetMinutes: 15 },
  ] });
  if (imported.length !== 1 || imported[0].kind !== 1 || imported[0].minutes !== 2 ||
      imported[0].indices.join() !== "1,3") throw Error("Imported nested cue timing");
  const issues = timingWarnings(overnight);
  if (issues.length !== 2 || issues[0].kind !== 2 || issues[1].kind !== 3 || issues.some(row => row.minutes !== 10)) throw Error("Overnight timing");
  if (timingWarnings({ ...overnight, isAllDay: true }).length ||
      timingWarnings({ ...overnight, timePlan: [overnight.timePlan[0], { ...overnight.timePlan[1], songRestricted: true }] }).length)
    throw Error("Restricted or all-day timing");
  const cue = duty.replace("/duties/1", "/cue/" + cueId);
  const restricted = cue.replace(cueId, privateId);
  const removed = cue.replace(cueId, "bf361bea-bf06-4fcb-b8cf-53239edd35df");
  const attachments = duty.replace("/duties/1", "/attachments");
  for (const [hash, target, key, denied, hidden] of [
    [duty, duty, "nav.events"],
    [duty.replace("/duties/1", ""), duty.replace("/duties/1", ""), "nav.events"],
    [position, position, "nav.events"],
    [stale, stale, "nav.events"],
    [position, position, "nav.events", true],
    [memberLink, memberLink, "nav.events", true],
    [changedRole, changedRole, "nav.events", true],
    [memberLink, memberLink, "nav.events", true, true],
    [cue, cue, "nav.events"],
    [restricted, restricted, "nav.events"],
    [removed, removed, "nav.events"],
    [attachments, attachments, "nav.events"],
    [attachments, attachments, "nav.events", true],
    ["#services-events", "#services-events", "nav.events"],
    ["", "#resources", "nav.resources"],
  ]) {
    window.history.replaceState(null, "", window.location.pathname + (hash === duty ? "?source=mail" : "") + hash);
    department.role = denied ? "member" : "site_admin";
    allowFiles = !denied;
    hiddenRole = Boolean(hidden);
    root.render(<App key={"start-" + hash + denied} />);
    await waitFor(() => document.querySelector(".brand-location")?.textContent.includes(department.location));
    await waitFor(() => location.hash === target && navButtons(key).some(button => button.getAttribute("aria-current") === "page"))
      .catch(error => { throw Error(target + " " + error.message + " " + document.querySelector(".main-nav [aria-current=page]")?.textContent); });
    await new Promise(resolve => setTimeout(resolve, 150));
    if (hash === duty) await waitFor(() => {
      const requests = document.querySelector(".event-my-duty-requests")?.textContent ?? "";
      return requests.includes("Linked duty") && requests.includes("Audio");
    });
    if (hash === duty) {
      const copy = [...document.querySelectorAll(".event-details-modal button")].find(el => el.textContent === "Copy event link");
      if (!copy) throw Error("No event link without a plan");
      copy.click();
      await waitFor(() => copied);
      if (new URL(copied).hash !== duty.replace("/duties/1", "") || new URL(copied).search) throw Error("Personal link leaked");
    }
    if (hash === new URL(copied).hash) {
      await waitFor(() => document.querySelector("#event-details-title")?.textContent === "Linked service");
      if (document.querySelector(".event-my-duty-requests")) throw Error("Personal requests opened from event link");
      (await waitFor(() => [...document.querySelectorAll(".event-details-modal button")].find(el => el.textContent === "Cancel event"))).click();
      const review = await waitFor(() => document.querySelector(".cancellation-review"));
      const scope = review.closest("form").querySelector("select[name=scope]");
      for (const [value, count] of [["single", 1], ["all", 3], ["following", 2]]) {
        scope.value = value;
        scope.dispatchEvent(new Event("change", { bubbles: true }));
        await waitFor(() => review.querySelectorAll("ol > li").length === count);
        if (Boolean(review.querySelector(".cancellation-waitlist-count")) !== (value !== "single"))
          throw Error("Waiting list did not follow cancellation scope");
        if (review.querySelectorAll(".cancellation-registration-count").length !== count - 1)
          throw Error("Registration counts did not follow cancellation scope");
        if (review.textContent.includes("Service 05") || !review.textContent.includes("Linked service") ||
            review.textContent.includes("Service 02") !== (value === "all")) throw Error("Incorrect cancellation dates");
      }
      const form = review.closest("form");
      form.elements.reason.value = "Weather";
      form.requestSubmit();
      await waitFor(() => form.textContent.includes("Review the updated dates") && review.textContent.includes("Service 06"));
      if (form.elements.reason.value !== "Weather" || scope.value !== "following" || cancellations.length !== 1 ||
          cancellations[0].reviewedEvents.map(item => item.registrationWaitlistCount).join() !== "0,2" ||
          cancellations[0].reviewedEvents.map(item => item.registrationCount).join() !== "0,4" ||
          cancellations[0].reviewedEvents.map(item => item.id).join() !== [eventId, "date-04"].join()) throw Error("Stale cancellation review");
      form.requestSubmit();
      await waitFor(() => form.textContent.includes("no longer available for cancellation") && !form.querySelector("button[type=button]").disabled);
      if (!scope.disabled || !form.querySelector("button[type=submit]").disabled || review.querySelector("li")) throw Error("Removed date still selectable");
      form.querySelector("button[type=button]").click();
      await waitFor(() => !document.querySelector(".cancellation-review"));
      if (document.querySelector("#event-details-title")) throw Error("Reopened a removed event");
    }
    const fileButton = () => [...document.querySelectorAll(".event-details-modal button")].find(el => el.textContent === "Copy attachments link");
    if (hash === duty) {
      const original = copied;
      const positionButton = [...document.querySelectorAll("#event-role-row-0 button")].find(el => el.textContent === "Copy position link");
      positionButton.click();
      await waitFor(() => copied !== original);
      if (new URL(copied).hash !== memberLink || new URL(copied).search) throw Error("Incorrect position link");
      copied = original;
      fileButton().click();
      await waitFor(() => copied !== original);
      if (new URL(copied).hash !== attachments || new URL(copied).search || fileRequests) throw Error("Incorrect attachment link");
      copied = original;
    }
    if ((hash === memberLink && !hidden) || (hash === position && !denied)) await waitFor(() => document.activeElement.id === "event-role-row-0");
    if (hidden && document.querySelector("#event-role-row-0")) throw Error("Hidden role exposed");
    if (hidden || hash === stale || hash === changedRole || (hash === position && denied)) await waitFor(() => document.activeElement.id === "event-detail-roles" &&
      document.body.textContent.includes("The linked position could not be verified"));
    if (hash === cue) {
      await waitFor(() => document.activeElement?.getAttribute("data-cue-index") === "1");
      const original = copied;
      document.activeElement.querySelector('button[aria-label^="Copy cue link"]').click();
      await waitFor(() => copied !== original);
      if (new URL(copied).hash !== cue || new URL(copied).search) throw Error("Incorrect cue URL");
      const review = document.querySelector(".run-sheet-timing");
      if (!review?.textContent.includes("Overlap · 5 min") || !review.textContent.includes("Past event end · 5 min")) throw Error("Missing timing review");
      review.open = true;
      const first = review.querySelector("button");
      first.click();
      await waitFor(() => document.activeElement?.getAttribute("data-cue-index") === "0");
      [...document.querySelectorAll("button")].find(el => el.textContent === "Back to timing review").click();
      await waitFor(() => document.activeElement === first);
      location.hash = cue.replace(cueId, audioId);
      await waitFor(() => document.activeElement?.getAttribute("data-cue-index") === "0");
      location.hash = cue;
      await waitFor(() => document.activeElement?.getAttribute("data-cue-index") === "1");
      copied = original;
    }
    if (hash === restricted || hash === removed) {
      await waitFor(() => document.body.textContent.includes("linked run-sheet item is unavailable"));
      if (document.querySelector('tr[data-cue-index="2"] button[aria-label^="Copy cue link"]')) throw Error("Restricted link exposed");
    }
    if (hash === attachments && !denied) {
      await waitFor(() => fileRequests === 1);
      if (![...document.querySelectorAll('button[aria-expanded=true]')].some(el => el.textContent.includes("Event attachments"))) throw Error("Attachments not open");
    }
    if (denied && hash === attachments) {
      await waitFor(() => document.body.textContent.includes("Event attachments are unavailable."));
      if (fileButton() || fileRequests !== 1) throw Error("File access after revocation");
    }
    if (location.hash !== target) throw Error("Start page replaced " + target + " with " + location.hash);
  }
  root.unmount();
  document.body.textContent = "PASS localized core navigation";
} catch (error) { document.body.textContent = `FAIL ${error.message}`; }

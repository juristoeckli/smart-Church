import assert from "node:assert/strict";
import { templateFromEventDraft, templateFromServiceAgenda } from "../src/service-plan-template.ts";

const source = {
  id: "event",
  title: "Evening service",
  positions: [{ name: "Keys", category: "Music", qualificationIds: ["keyboard"], contactId: "person", notes: "staff only", responseStatus: "accepted" }],
  timePlan: [{ section: "Opening", title: "Song", startTime: "18:00", durationMinutes: 3, notes: "Instrumental opening", songId: "song", arrangementId: "arrangement", position: "Keys", contactId: "person" }],
  assetIds: ["attachment"],
};
const template = templateFromServiceAgenda(source);
assert.deepEqual(JSON.parse(JSON.stringify(template)), {
  name: "Evening service",
  positions: [{ name: "Keys", category: "Music", qualificationIds: ["keyboard"] }],
  items: [{ section: "Opening", title: "Song", startTime: "18:00", durationMinutes: 3, notes: "Instrumental opening", songId: "song", arrangementId: "arrangement", position: "Keys" }],
  active: true,
});
template.positions[0].qualificationIds.push("another");
assert.deepEqual(source.positions[0].qualificationIds, ["keyboard"]);
assert.equal(Array.from(templateFromServiceAgenda({ title: "🎵".repeat(161) }).name).length, 160);

const headingTemplate = templateFromServiceAgenda({
  title: "Sections",
  timePlan: [
    { agendaItemId: "source", title: "Opening", isSectionHeading: true, sectionDurationSeconds: 75, timing: "service" },
    { title: "Closing", isSectionHeading: true },
  ],
});
assert.deepEqual(JSON.parse(JSON.stringify(headingTemplate.items)), [
  { title: "Opening", isSectionHeading: true, sectionDurationSeconds: 75, timing: "service" },
  { title: "Closing", isSectionHeading: true },
]);

const formattedDescription = "**Welcome** [[song:11111111-2222-4333-8444-555555555555]]";
const eventDraft = templateFromEventDraft({
  title: "Worship service", kind: "service", location: "Main Hall", startTime: "09:30",
  description: "Welcome", descriptionMarkdown: formattedDescription,
}, "Reusable worship service", null);
assert.equal(eventDraft.eventDefaults.description, "Welcome");
assert.equal(eventDraft.eventDefaults.descriptionMarkdown, formattedDescription);

console.log("Run-sheet template drafts preserve headings, formatted descriptions, and reusable fields.");

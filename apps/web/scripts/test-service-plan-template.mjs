import assert from "node:assert/strict";
import { templateFromEventDraft, templateFromServiceAgenda, templateRoster, templateDraftSettings } from "../src/service-plan-template.ts";

const settings = { localResponsibleContactIds: ["one"], delegateStaffing: true,
  factDefinitionIds: ["count"], builtInFactKeys: ["collection"] };
const contacts = [{ id: "one" }, { id: "two" }, { id: "past", archivedAt: "2026-01-01" }];
assert.deepEqual(templateDraftSettings(settings, null, contacts), settings);
assert.deepEqual(templateDraftSettings(settings, { title: "Sunday" }, contacts), settings);
assert.deepEqual(templateDraftSettings(settings, { factDefinitionIds: null, builtInFactKeys: [] }, contacts),
  { ...settings, factDefinitionIds: null, builtInFactKeys: [] });
assert.deepEqual(templateDraftSettings(settings, { localResponsibleContactIds: ["two", "past", "two"] }, contacts),
  { ...settings, localResponsibleContactIds: ["two"], delegateStaffing: false });
assert.deepEqual(templateDraftSettings(settings, { localResponsibleContactIds: [], delegateStaffing: true }, contacts),
  { ...settings, localResponsibleContactIds: [], delegateStaffing: false });
assert.deepEqual(templateDraftSettings(settings, { delegateStaffing: false }, contacts), { ...settings, delegateStaffing: false });

const roster = [
  { name: "Band", contactId: "one", staffingRoleId: "music", swapAllowed: false },
  { name: "Audio", guestAssigneeName: "Guest", category: "Production" },
  { name: "Pastor", contactId: "two" },
];
const slots = [{ name: "Audio" }, { name: "Band", staffingRoleId: "music" },
  { name: "Band", staffingRoleId: "music" }, { name: "Video", qualificationIds: ["camera"] }];
const merged = templateRoster(roster, slots, true);
assert.deepEqual(merged.slice(0, 3), roster);
assert.deepEqual(merged.slice(3).map(row => row.name), ["Band", "Video"]);
assert.deepEqual(templateRoster(merged, slots, true), merged);
assert.deepEqual(templateRoster(roster, slots, false), merged);
assert.equal(templateRoster(roster, [], true), roster);
const leads = [
  { name: "Lead", category: "Music", contactId: "one", responseStatus: "accepted", staffingRoleId: "music" },
  { name: "Lead", category: "Welcome", guestAssigneeName: "Guest" },
];
const leadSlots = [
  { name: "Lead", category: "Production", qualificationIds: ["audio"] },
  { name: "Lead" },
  { name: "Lead", category: " MUSIC ", staffingRoleId: "music" },
  { name: "Lead", category: "Kids", swapAllowed: false },
];
const overlapping = [leads[0], { name: "Lead", category: "Music", staffingRoleId: "other" }];
assert.deepEqual(templateRoster(overlapping, [
  { name: "Lead", category: "Music" }, { name: "Lead", staffingRoleId: "music" },
], true), overlapping);
const restricted = { name: "Audio", category: "Hall", qualificationIds: ["mixer"], swapAllowed: false };
const assigned = { name: "Audio", category: "Hall", contactId: "one" };
for (const existing of [{ ...assigned, swapAllowed: false }, { ...assigned, qualificationIds: ["mixer"] }]) {
  const result = templateRoster([existing], [restricted], true);
  assert.equal(result[0], existing);
  assert.equal(result.length, 2);
  assert.equal(result[1].contactId, undefined);
  assert.equal(result[1].swapAllowed, false);
  assert.deepEqual(result[1].qualificationIds, ["mixer"]);
  assert.deepEqual(templateRoster(result, [restricted], true), result);
}
const qualified = { ...assigned, qualificationIds: ["lights", "mixer"], swapAllowed: false };
assert.deepEqual(templateRoster([qualified, assigned], [{ name: "Audio" }, restricted], true), [qualified, assigned]);
const expanded = templateRoster(leads, leadSlots, true);
assert.deepEqual(expanded.slice(0, 2), leads);
assert.deepEqual(expanded.slice(2).map(slot => slot.category), ["Production", "Kids"]);
assert.deepEqual(expanded[2].qualificationIds, ["audio"]);
assert.equal(expanded[3].swapAllowed, false);
assert.deepEqual(templateRoster(expanded, leadSlots, true), expanded);
assert.deepEqual(templateRoster(leads, [{ name: "Lead" }, { name: "Lead", category: "music" }], true), leads);
assert.deepEqual(templateRoster(leads, [{ name: "Lead" }, { name: "Lead", staffingRoleId: "music" }], true), leads);
assert.deepEqual(templateRoster([{ name: "Default" }], slots, false).map(row => row.name), slots.map(row => row.name));
assert.equal(templateRoster(roster, [{ name: "Band", staffingRoleId: "different" }], true).length, 4);
merged[4].qualificationIds.push("extra");
assert.deepEqual(slots[3].qualificationIds, ["camera"]);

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

import assert from "node:assert/strict";
import { parseCalendarTemplateCreationSettings as parse, parseCalendarTemplateTiming } from "@smart-church/contracts";
import { calendarImageContentDisposition, parseCalendarImageUpload } from "../src/modules/church-calendar/appointment-image-upload.ts";

const groupId = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
const templateId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const roleId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const resourceId = "DDDDDDDD-DDDD-4DDD-8DDD-DDDDDDDDDDDD";
const resource = { resourceId, quantity: 2, leadInMinutes: 5, cleanupMinutes: 10 };
const event = { templateId, roleSlotCounts: [{ staffingRoleId: roleId, count: 2 }] };
const signup = { templateGroupId: groupId, leadDays: 0, autoPublish: true, deactivateAfterDays: 0 };

assert.deepEqual(parse({ signup, event, resources: [resource] }), {
  signup: { ...signup, templateGroupId: groupId.toLowerCase() }, event,
  resources: [{ ...resource, resourceId: resourceId.toLowerCase() }],
});
assert.deepEqual(parse({}), {});
assert.deepEqual(parse({ signup: null, event: null, resources: [] }), { signup: null, event: null, resources: [] });
assert.deepEqual(parse({ signup: {} }), { signup: {} });
assert.deepEqual(parse({ event: { templateId, roleSlotCounts: [] } }), { event: { templateId } });

for (const invalid of [
  null, [], { linkedEventId: templateId }, { signup: { throughDate: "2040-04-17" } },
  { signup: { autoPublish: true } }, { signup: { leadDays: 2, autoPublish: false, deactivateAfterDays: 0 } },
  { signup: { leadDays: "1" } }, { signup: { templateGroupId: groupId + "\n" } },
  { event: { templateId, roleSlotCounts: [{ staffingRoleId: roleId, count: false }] } },
  { event: { templateId, roleSlotCounts: [...event.roleSlotCounts, { staffingRoleId: roleId.toUpperCase(), count: 0 }] } },
  { resources: [{ ...resource, quantity: 0 }] }, { resources: [{ ...resource, cleanupMinutes: 10081 }] },
  { resources: [resource, { ...resource, resourceId: resourceId.toLowerCase() }] },
]) {
  assert.equal(parse(invalid), null, JSON.stringify(invalid));
}
const timed = { allDay: false, startMinute: 600, durationMinutes: 90, timeZone: "Europe/Zurich", recurrence: null };
assert.deepEqual(parseCalendarTemplateTiming(timed), timed);
const weekly = { frequency: "weekly", interval: 2, weekdays: [5, 1, 5], count: 6, endAfterDays: 80 };
assert.deepEqual(parseCalendarTemplateTiming({ ...timed, recurrence: weekly })?.recurrence, { ...weekly, weekdays: [1, 5] });
const manual = { frequency: "manual", interval: 1, dateOffsets: [10, 0, 10, 3] };
assert.deepEqual(parseCalendarTemplateTiming({ ...timed, recurrence: manual })?.recurrence, { ...manual, dateOffsets: [0, 3, 10] });
const allDay = { ...timed, allDay: true, startMinute: 0, durationMinutes: 2880, timeZone: null };
assert.deepEqual(parseCalendarTemplateTiming(allDay), allDay);
const adjustments = {
  excludedDayOffsets: [4, 1],
  extraDates: [{ startMinuteOffset: 1000, endMinuteOffset: 1570 }, { startMinuteOffset: -600, endMinuteOffset: -500 }],
};
assert.deepEqual(parseCalendarTemplateTiming({ ...timed, recurrence: { ...weekly, adjustments } })?.recurrence?.adjustments, {
  excludedDayOffsets: [1, 4],
  extraDates: [...adjustments.extraDates].reverse(),
});
const invalidAdjustments = [
  { ...adjustments, excludedDayOffsets: [1, 1] },
  { ...adjustments, excludedDayOffsets: [-1] },
  { ...adjustments, extraDates: [{ startMinuteOffset: 2040, endMinuteOffset: 2080 }] },
  { ...adjustments, extraDates: [{ startMinuteOffset: 1990, endMinuteOffset: 1890 }] },
  { ...adjustments, extraDates: [...adjustments.extraDates, adjustments.extraDates[0]] },
];
for (const entry of invalidAdjustments) {
  assert.equal(parseCalendarTemplateTiming({ ...timed, recurrence: { ...weekly, adjustments: entry } }), null);
}
assert.equal(parseCalendarTemplateTiming({ ...allDay, recurrence: { ...weekly, adjustments } }), null);
const fullDayAdjustments = { excludedDayOffsets: [1], extraDates: [{ startMinuteOffset: -1440, endMinuteOffset: 0 }] };
assert.deepEqual(parseCalendarTemplateTiming({ ...allDay, recurrence: { ...weekly, adjustments: fullDayAdjustments } })?.recurrence?.adjustments, fullDayAdjustments);
for (const invalid of [
  { ...timed, startMinute: 1440 }, { ...timed, timeZone: "+02:00" }, { ...timed, timeZone: "Unknown/Zone" },
  { ...allDay, startMinute: 60 }, { ...allDay, durationMinutes: 0 }, { ...allDay, durationMinutes: 2881 },
  { ...timed, recurrence: { ...manual, dateOffsets: [-1] } },
  { ...timed, recurrence: { ...manual, dates: ["2030-02-01"] } },
  { ...timed, recurrence: { ...weekly, count: 501 } },
  { ...timed, recurrence: { frequency: "monthly_weekday", interval: 1, weekday: 5, weekOfMonth: 5 } },
]) assert.equal(parseCalendarTemplateTiming(invalid), null, JSON.stringify(invalid));

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jno0AAAAASUVORK5CYII=", "base64");
const upload = { filename: "Bühne/🎵.png", contentType: "image/png", data: png.toString("base64") };
const uploaded = parseCalendarImageUpload(upload);
assert.equal(uploaded.filename, "Bühne_🎵.png");
assert.deepEqual(uploaded.content, png);
assert.match(calendarImageContentDisposition(uploaded.filename), /filename\*=UTF-8''B%C3%BChne_%F0%9F%8E%B5\.png/);
assert.equal(typeof parseCalendarImageUpload({ ...upload, contentType: "image/jpeg" }), "string");
assert.equal(typeof parseCalendarImageUpload({ ...upload, data: png.toString("base64") + "\n" }), "string");
assert.equal(typeof parseCalendarImageUpload({ ...upload, metadata: { ...uploaded.metadata, sourceUrl: "javascript:alert(1)" } }), "string");
const largerImage = Buffer.concat([png, Buffer.alloc(1_048_577 - png.length)]);
assert.equal(typeof parseCalendarImageUpload({ ...upload, data: largerImage.toString("base64") }), "string");

console.log("Reusable Calendar template settings, timing and image uploads passed validation.");

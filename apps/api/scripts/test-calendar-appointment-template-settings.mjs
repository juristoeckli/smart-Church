import assert from "node:assert/strict";
import { parseCalendarTemplateCreationSettings as parse } from "@smart-church/contracts";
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

console.log("Reusable Calendar template settings and image uploads passed validation.");

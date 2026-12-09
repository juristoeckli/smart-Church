import assert from "node:assert/strict";
import { parseCalendarTemplateCreationSettings as parse } from "@smart-church/contracts";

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
console.log("Reusable Calendar appointment template settings validation passed.");

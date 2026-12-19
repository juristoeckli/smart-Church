import assert from "node:assert/strict";
import { planCalendarSignupOccurrences as plan } from "../src/modules/church-calendar/signup-generation-plan.ts";

const group = "086df299-e3c4-442d-80a4-39901efe72d5";
const replacement = "E1363209-FA81-4C56-9AB8-5DE89AE1C324";
const original = (day) => "2027-02-" + String(day).padStart(2, "0") + "T10:30:00";
const starts = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(original);
const changed = (overrides, cancelled = false) => ({ cancelled, overrides });
const states = new Map([
  [original(1), changed({ internalOnly: true, signupGroupId: replacement }, true)],
  [original(2), changed({ internalOnly: true, signupGroupId: replacement })],
  [original(3), changed({ internalOnly: "false" })],
  [original(4), changed({ signupGroupId: null, startsAt: "2027-04-03 12:15" })],
  [original(5), changed({ signupGroupId: null, startsAt: "2030-02-29T11:45:00" })],
  [original(6), changed({ signupGroupId: 9, internalOnly: null })],
  [original(7), changed({ signupGroupId: replacement })],
  [original(8), changed({ internalOnly: false })],
]);
assert.deepEqual(plan([...starts, original(4)], { signupGroupId: group, internalOnly: false }, states), {
  eligible: [{ original: original(4), startsAt: "2027-04-03T12:15:00" }, { original: original(5), startsAt: original(5) }],
  alreadyLinked: 4,
  skippedCancelled: 1,
  skippedInternal: 2,
});
assert.deepEqual(plan(starts, { signupGroupId: group, internalOnly: true }, states), {
  eligible: [],
  alreadyLinked: 0,
  skippedCancelled: 1,
  skippedInternal: 8,
});

assert.deepEqual(plan([original(5), original(7), original(9)], { internalOnly: false }, states), {
  eligible: [{ original: original(5), startsAt: original(5) }, { original: original(9), startsAt: original(9) }],
  alreadyLinked: 1,
  skippedCancelled: 0,
  skippedInternal: 0,
});
assert.deepEqual(plan([], { signupGroupId: null, internalOnly: false }, states), {
  eligible: [], alreadyLinked: 0, skippedCancelled: 0, skippedInternal: 0,
});
console.log("Calendar manual signup generation plan regression checks passed.");

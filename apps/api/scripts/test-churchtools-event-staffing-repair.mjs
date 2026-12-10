import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hook = registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); }
    catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && specifier.endsWith(".js")) return next(specifier.slice(0, -3) + ".ts", context);
      throw error;
    }
  },
});
const {
  churchToolsStaffingRef,
  preserveUnchangedChurchToolsStaffing,
  reconcileChurchToolsStaffing,
  refreshManagedChurchToolsStaffing,
} = await import("../src/modules/churchtools-sync/event-staffing-repair.ts");
const { concealedChurchToolsAssigneeLabel } = await import("../src/modules/churchtools-sync/event-assignee.ts");
hook.deregister();

const scope = { instanceUrl: "https://staffing-fixture.example.test", sourceEventId: "202" };
const ref = id => churchToolsStaffingRef(scope.instanceUrl, scope.sourceEventId, id);
const contactId = "01900000-0000-4000-8000-000000000001";
const qualificationIds = ["01900000-0000-4000-8000-000000000010", "01900000-0000-4000-8000-000000000011"];
const local = { name: "Welcome", category: "Hospitality", contactId };
const oldBand = {
  name: "Band", category: "Music", contactId, swapAllowed: false, qualificationIds,
  churchToolsManaged: true, sourceAssigneeName: "Cached Band Volunteer", sourcePastorName: "Cached Alias",
  sourceResponseStatus: "accepted", churchToolsAgendaGroup: { contactId },
};
const band = { ref: ref(10), concealed: false, position: { name: "Band", category: "Music", contactId } };
const pastor = { ref: ref(11), concealed: false, position: { name: "Pastor", sourceAssigneeName: "Visible Pastor" } };
const oldRoster = [local, oldBand];
const untouchedRoster = structuredClone(oldRoster);
const first = reconcileChurchToolsStaffing(oldRoster, [band, pastor], false, scope);
assert.equal(first.imported, 1);
assert.equal(first.adopted, 1);
assert.equal(first.reviewRequired, 0);
assert.deepEqual(first.positions, [
  local,
  { ...oldBand, churchToolsStaffingRef: band.ref },
  { ...pastor.position, churchToolsManaged: true, churchToolsStaffingRef: pastor.ref },
]);
assert.deepEqual(oldRoster, untouchedRoster);

const repeated = reconcileChurchToolsStaffing(first.positions, [band, pastor], false, scope);
assert.deepEqual(repeated.positions, first.positions);
assert.deepEqual([repeated.imported, repeated.adopted, repeated.redacted, repeated.reviewRequired], [0, 0, 0, 0]);

const shield = {
  ref: band.ref, concealed: true,
  position: { name: "Band", category: "Music", sourceAssigneeName: concealedChurchToolsAssigneeLabel, sourceResponseStatus: "pending" },
};
const repeatedSourceId = reconcileChurchToolsStaffing(first.positions, [band, shield], false, scope);
assert.deepEqual(repeatedSourceId.positions, first.positions);
assert.equal(repeatedSourceId.imported, 0);
assert.equal(repeatedSourceId.redacted, 0);
assert.ok(repeatedSourceId.reviewRequired > 0);

const ambiguous = [local, oldBand, { ...oldBand }];
const ambiguousRepair = reconcileChurchToolsStaffing(ambiguous, [band], false, scope);
assert.deepEqual(ambiguousRepair.positions, ambiguous);
assert.equal(ambiguousRepair.adopted, 0);
assert.ok(ambiguousRepair.reviewRequired > 0);

const redacted = reconcileChurchToolsStaffing(first.positions, [shield, pastor], false, scope);
assert.deepEqual(redacted.concealedIndexes, [1]);
assert.equal(redacted.redacted, 1);
assert.deepEqual(redacted.positions, [
  local,
  { name: "Band", category: "Music", swapAllowed: false, qualificationIds, churchToolsManaged: true,
    churchToolsStaffingRef: band.ref, churchToolsStaffingConcealed: true,
    sourceAssigneeName: concealedChurchToolsAssigneeLabel, sourceResponseStatus: "pending" },
  first.positions[2],
]);
const repeatedShield = reconcileChurchToolsStaffing(redacted.positions, [shield, pastor], false, scope);
assert.deepEqual(repeatedShield.positions, redacted.positions);
assert.equal(repeatedShield.redacted, 0);

const submitted = [
  { ...local, name: "Greeting" },
  { name: "Band", category: " Music ", contactId, swapAllowed: false, qualificationIds: [...qualificationIds].reverse() },
  { name: "Pastor" },
];
const preserved = preserveUnchangedChurchToolsStaffing(first.positions, submitted);
assert.deepEqual(preserved, [submitted[0], first.positions[1], first.positions[2]]);

const serviceRef = "a".repeat(64);
const evidenced = { ...first.positions[1], churchToolsStaffingServiceRef: serviceRef };
const paired = {
  ...band,
  position: { ...band.position, churchToolsStaffingServiceRef: serviceRef },
};
const repaired = reconcileChurchToolsStaffing(first.positions, [paired], false, scope);
assert.equal(repaired.identityChanged, true);
assert.deepEqual(repaired.positions, [local, evidenced, first.positions[2]]);

const uncertain = reconcileChurchToolsStaffing([local, evidenced], [paired, shield], false, scope);
assert.equal(uncertain.identityChanged, true);
assert.equal(uncertain.positions[1].churchToolsStaffingServiceRef, undefined);
assert.equal(uncertain.positions[1].contactId, contactId);

const replacement = { ...evidenced, contactId: undefined, sourceAssigneeName: "New volunteer" };
assert.deepEqual(refreshManagedChurchToolsStaffing([local, evidenced], [replacement]), [local, replacement]);
assert.deepEqual(refreshManagedChurchToolsStaffing([local, evidenced], [
  { ...replacement, churchToolsStaffingRef: ref(12) },
]), [local, first.positions[1]]);

console.log("ChurchTools staffing repair preserves local slots, repeats safely, handles ambiguity and concealment, and retains private metadata on unchanged editor rows.");

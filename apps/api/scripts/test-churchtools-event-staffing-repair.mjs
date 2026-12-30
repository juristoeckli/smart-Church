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
  compareStaffingRoles,
  reconcileChurchToolsStaffing,
  refreshManagedChurchToolsStaffing,
  reviewManagedChurchToolsStaffing,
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
const vacant = { name: "Band", category: "Music", churchToolsStaffingRef: band.ref, qualificationIds };
const vacantPastor = { name: "Pastor", churchToolsStaffingRef: pastor.ref };
const accepted = { ...band, position: { ...band.position, sourceResponseStatus: "accepted", churchToolsStaffingServiceRef: "music" } };
const unknown = { ...band, unresolvedAssignee: true, position: { name:"Band", category:"Music" } };
const unknownResult = reconcileChurchToolsStaffing([vacant],[unknown],true,scope);
assert.equal(unknownResult.positions[0].churchToolsUnresolvedAssignee,true);
assert.equal(unknownResult.identityChanged,true);
assert.equal(unknownResult.reviewReasons.unresolved,1);
const recovered = reconcileChurchToolsStaffing(unknownResult.positions,[accepted],true,scope);
assert.equal(recovered.positions[0].churchToolsUnresolvedAssignee,undefined);
assert.equal(recovered.positions[0].contactId,contactId);
const cleared = reconcileChurchToolsStaffing(unknownResult.positions,[{...unknown,unresolvedAssignee:false}],true,scope);
assert.equal(cleared.positions[0].churchToolsUnresolvedAssignee,undefined);
const fill = reconcileChurchToolsStaffing([vacant, vacantPastor], [accepted, pastor], true, scope);
assert.equal(fill.filled, 2);
assert.equal(fill.responsesUpdated,0);
const pendingSlot = { ...fill.positions[0], sourceResponseStatus:"pending", responseStatus:"declined" };
const responseUpdate = reconcileChurchToolsStaffing([pendingSlot],[accepted],true,scope);
assert.equal(responseUpdate.responsesUpdated,1);
assert.equal(responseUpdate.filled,0);
assert.equal(responseUpdate.positions[0].sourceResponseStatus,"accepted");
assert.equal(responseUpdate.positions[0].responseStatus,"declined");
assert.equal(pendingSlot.sourceResponseStatus,"pending");
assert.equal(reconcileChurchToolsStaffing(responseUpdate.positions,[accepted],true,scope).responsesUpdated,0);
const pendingAgain = reconcileChurchToolsStaffing(responseUpdate.positions,[{...accepted,position:{...accepted.position,sourceResponseStatus:"pending"}}],true,scope);
assert.equal(pendingAgain.responsesUpdated,1);
{
  const second = "01900000-0000-4000-8000-000000000099";
  const saved = [pendingSlot, {...pendingSlot, contactId:second, churchToolsStaffingRef:ref(44), sourceResponseStatus:"accepted"}];
  const source = [{...accepted,ref:ref(44),position:{...accepted.position,contactId:second,sourceResponseStatus:"pending"}},accepted];
  const changes = new Set(), issues = new Map();
  const projected = reconcileChurchToolsStaffing(saved,source,true,scope,issues,changes);
  const roles = compareStaffingRoles(source,saved,projected.positions,issues,changes);
  assert.equal(roles.length,1);
  assert.deepEqual(roles[0].coverage.saved,roles[0].coverage.proposed);
  assert.equal(roles[0].responseChanges,2);
  assert.ok(!JSON.stringify(roles).includes(second));
  assert.equal(reconcileChurchToolsStaffing(projected.positions,source,true,scope).responsesUpdated,0);
}
{
  const saved = [{name:"Pastor",churchToolsManaged:true}, {name:"Audio",churchToolsManaged:true}, {name:"Audio"}];
  const incoming = [{position:{name:"Audio"}}, {position:{name:"Audio"}}];
  const rows = compareStaffingRoles(incoming,saved,saved,new Map());
  assert.equal(rows.find(row=>row.role==="Pastor").reviewReasons.fewerSource,1);
  assert.deepEqual(rows.find(row=>row.role==="Audio").reviewReasons,{});
  const legacy = compareStaffingRoles([], [{name:"Band"}], [], new Map(), undefined, true);
  assert.equal(legacy[0].reviewReasons.fewerSource,1);
  assert.deepEqual(compareStaffingRoles([], [{name:"Band"}], [], new Map())[0].reviewReasons,{});
}
assert.equal(pendingAgain.positions[0].sourceResponseStatus,"pending");
for (const override of [{contactId:"another-contact"},{sourceResponseStatus:undefined},{name:"Audio"},{sourceResponseStatus:"invalid"}]) {
  const result = reconcileChurchToolsStaffing([pendingSlot],[{...accepted,position:{...accepted.position,...override}}],true,scope);
  assert.equal(result.responsesUpdated,0);
  assert.equal(result.positions[0].sourceResponseStatus,"pending");
}
assert.equal(reconcileChurchToolsStaffing([pendingSlot],[accepted,accepted],true,scope).responsesUpdated,0);
console.log("PASS staffing response refresh, local preservation, changed contacts and repeated sync");
assert.equal(fill.imported, 0);
assert.equal(fill.reviewRequired, 0);
assert.equal(fill.positions[0].contactId, contactId);
assert.equal(fill.positions[0].sourceResponseStatus, "accepted");
assert.equal(fill.positions[0].churchToolsStaffingServiceRef, "music");
assert.deepEqual(fill.positions[0].qualificationIds, qualificationIds);
assert.equal(fill.positions[1].sourceAssigneeName, "Visible Pastor");
assert.equal(reconcileChurchToolsStaffing(fill.positions, [accepted, pastor], true, scope).filled, 0);
assert.equal(reconcileChurchToolsStaffing([vacant], [accepted, accepted], true, scope).filled, 0);
assert.equal(reconcileChurchToolsStaffing([vacant], [accepted], false, scope).filled, 0);
assert.equal(reconcileChurchToolsStaffing([{ ...vacant, churchToolsManaged: true }], [accepted], false, scope).filled, 1);
for (const override of [{ name: "Audio" }, { category: "Other" }, { guestAssigneeName: "Guest" },
  { sourceAssigneeName: "Other" }, { churchToolsStaffingServiceRef: "other" }, { churchToolsStaffingConcealed: true }]) {
  const kept = reconcileChurchToolsStaffing([{ ...vacant, ...override }], [accepted], true, scope);
  assert.equal(kept.filled, 0);
  assert.equal(kept.reviewRequired, 1);
  assert.equal(kept.positions[0].contactId, undefined);
}
// A legacy occurrence or team identity takes precedence over identical display names.
const pendingBand = { ...band, position: { ...band.position, sourceResponseStatus: "pending", churchToolsStaffingServiceRef: "team-a" } };
for (const identity of [{ sourceAssignmentId: 99 }, { sourceAssignmentId: "99" }, { churchToolsStaffingServiceRef: "team-b" }]) {
  const rows = [{ ...oldBand, ...identity }];
  const result = reconcileChurchToolsStaffing(rows, [pendingBand], false, scope);
  assert.deepEqual(result.positions, rows);
  assert.equal(result.reviewReasons.overlap, 1);
  assert.equal(result.responsesUpdated, 0);
  assert.equal(result.adopted, 0);
}
const teamB = { ...band, ref: ref(12), position: { ...band.position, sourceResponseStatus: "accepted", churchToolsStaffingServiceRef: "team-b" } };
const teamRows = ["team-a", "team-b"].map(churchToolsStaffingServiceRef => ({ ...oldBand, churchToolsStaffingServiceRef }));
const teamRepair = reconcileChurchToolsStaffing(teamRows, [teamB, pendingBand], false, scope);
assert.equal(teamRepair.adopted, 2);
assert.equal(teamRepair.reviewRequired, 0);
assert.deepEqual(teamRepair.positions.map(row => [row.churchToolsStaffingRef, row.sourceResponseStatus]),
  [[band.ref, "pending"], [teamB.ref, "accepted"]]);
assert.deepEqual(reconcileChurchToolsStaffing(teamRepair.positions, [pendingBand, teamB], false, scope).positions, teamRepair.positions);
const exactLegacy = reconcileChurchToolsStaffing([{ ...oldBand, sourceAssignmentId: "10" }], [pendingBand], false, scope);
assert.equal(exactLegacy.positions[0].churchToolsStaffingRef, band.ref);
assert.equal(exactLegacy.positions[0].sourceResponseStatus, "pending");
const namedPastor = { name: "Pastor", churchToolsManaged: true, sourcePastorName: "Visible Pastor" };
const identified = { ...pastor, position: { ...pastor.position, contactId, sourceResponseStatus: "accepted" } };
const repairedName = reconcileChurchToolsStaffing([namedPastor], [identified], false, scope);
assert.deepEqual([repairedName.adopted, repairedName.contactsLinked, repairedName.responsesUpdated], [1, 1, 1]);
assert.equal(repairedName.positions[0].contactId, contactId);
assert.equal(repairedName.positions[0].sourceResponseStatus, "accepted");
const again = reconcileChurchToolsStaffing(repairedName.positions, [identified], false, scope);
assert.deepEqual([again.adopted, again.contactsLinked, again.responsesUpdated], [0, 0, 0]);
for (const saved of [[namedPastor, namedPastor], [{ ...namedPastor, churchToolsStaffingConcealed: true }],
  [{ ...namedPastor, guestAssigneeName: "Guest" }], [{ ...namedPastor, churchToolsUnresolvedAssignee: true }],
  [{ ...namedPastor, churchToolsManaged: false }]]) {
  const unchanged = reconcileChurchToolsStaffing(saved, [identified], false, scope);
  assert.equal(unchanged.contactsLinked, 0);
  assert.ok(unchanged.positions.every(slot => !slot.contactId));
}
const legacyDuty = { name: "Band", churchToolsManaged: true, sourceAssignmentId: 10 };
const syncedDuty = { ...band.position, churchToolsManaged: true, churchToolsStaffingRef: band.ref };
const recover = (rows, verified) => reviewManagedChurchToolsStaffing(rows, [syncedDuty], true, verified);
assert.deepEqual(recover([local, legacyDuty], scope), { positions: [local, syncedDuty], unmatched: 0 });
for (const verified of [undefined, { ...scope, sourceEventId: "203" }, { ...scope, instanceUrl: "https://other.example.test" }]) {
  assert.deepEqual(recover([local, legacyDuty], verified), { positions: [local, legacyDuty], unmatched: 1 });
}
for (const rows of [[local, legacyDuty, { ...legacyDuty, sourceAssignmentId: "10" }],
  [local, legacyDuty, syncedDuty], [local, { ...legacyDuty, churchToolsManaged: false }]]) {
  assert.deepEqual(recover(rows, scope), { positions: rows, unmatched: 1 });
}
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

const staleGuest = { ...redacted.positions[1], guestAssigneeName: "Stale guest" };
const sanitized = reconcileChurchToolsStaffing([staleGuest], [shield], false, scope);
assert.equal(sanitized.redacted, 1);
assert.deepEqual(sanitized.positions, [redacted.positions[1]]);
const visibleBand = { ...band, position: { ...band.position, sourceAssigneeName: "Current musician", sourceResponseStatus: "accepted" } };
const restored = reconcileChurchToolsStaffing(redacted.positions, [visibleBand, pastor], false, scope);
assert.equal(restored.filled, 1);
assert.equal(restored.reviewRequired, 0);
assert.equal(restored.positions[1].churchToolsStaffingConcealed, undefined);
assert.equal(restored.positions[1].sourceAssigneeName, "Current musician");
assert.equal(restored.positions[1].sourceResponseStatus, "accepted");
assert.deepEqual(restored.positions[0], local);
for (const candidates of [[band], [visibleBand, shield], [{ ...visibleBand, identityConflict: true }],
  [{ ...visibleBand, position: { ...visibleBand.position, category: "Other" } }],
  [{ ...visibleBand, unresolvedAssignee: true }]]) {
  const blocked = reconcileChurchToolsStaffing(redacted.positions, candidates, false, scope);
  assert.deepEqual(blocked.positions[1], redacted.positions[1]);
}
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

const mixed = reviewManagedChurchToolsStaffing([local, evidenced], [evidenced, { ...vacantPastor, sourceAssigneeName: "Pastor" }]);
assert.equal(mixed.unmatched, 1);
const newPastor = { ...vacantPastor, churchToolsManaged: true, churchToolsStaffingServiceRef: "b".repeat(64),
  sourceAssigneeName: "New preacher" };
const append = (rows, source) => reviewManagedChurchToolsStaffing(rows, source, true);
const added = append([local, evidenced], [evidenced, newPastor]);
assert.deepEqual(added, { positions: [local, evidenced, newPastor], unmatched: 0 });
assert.deepEqual(append(added.positions, [newPastor, evidenced]), added);
assert.equal(append([local, evidenced], [newPastor, newPastor]).unmatched, 2);
assert.equal(append([{name:" PASTOR "}], [newPastor]).unmatched, 1);
assert.equal(append([evidenced], [evidenced, { ...newPastor, churchToolsStaffingServiceRef: serviceRef }]).unmatched, 1);
for (const override of [{churchToolsStaffingRef:undefined}, {churchToolsStaffingServiceRef:undefined},
  {churchToolsStaffingConcealed:true}, {churchToolsUnresolvedAssignee:true}, {churchToolsManaged:false}]) {
  assert.deepEqual(append([local], [{ ...newPastor, ...override }]), {positions:[local],unmatched:1});
}
const full = Array.from({length:40}, (_,i)=>({name:"Local "+i}));
const atLimit = reconcileChurchToolsStaffing(full,[pastor],false,scope);
assert.deepEqual(atLimit.positions,full);
assert.equal(atLimit.reviewReasons.capacity,1);
assert.equal(atLimit.imported,0);
const lastPlace = reconcileChurchToolsStaffing(full.slice(1),[pastor,band],false,scope);
assert.equal(lastPlace.positions.length,40);
assert.equal(lastPlace.imported,1);
assert.equal(lastPlace.reviewReasons.capacity,1);
assert.equal(reconcileChurchToolsStaffing(full,[pastor],true,scope).imported,1);
assert.deepEqual(append(full, [newPastor]), {positions:full,unmatched:1});
const secondPastor = {...newPastor, churchToolsStaffingRef:ref(73), sourceAssigneeName:"Second preacher"};
assert.deepEqual(append([local], [newPastor,secondPastor]),{positions:[local,newPastor,secondPastor],unmatched:0});
const expanded = append([local, newPastor], [secondPastor, newPastor]);
assert.deepEqual(expanded, {positions:[local,newPastor,secondPastor],unmatched:0});
assert.deepEqual(append(expanded.positions, [newPastor, secondPastor]), expanded);
assert.equal(append([local, newPastor], [secondPastor]).unmatched, 1);
assert.equal(append([local, newPastor, {name:"pastor"}], [newPastor, secondPastor]).unmatched, 1);
assert.equal(append([local, newPastor], [newPastor, {...secondPastor, category:"Different"}]).unmatched, 1);
assert.equal(append([local, newPastor], [newPastor, {...secondPastor, churchToolsStaffingServiceRef:"other"}]).unmatched, 1);
const mainTeam = { ...newPastor, category: "Main" };
const otherTeam = { ...secondPastor, category: "Children", churchToolsStaffingServiceRef: "other" };
assert.deepEqual(append([local], [mainTeam, otherTeam]), { positions: [local, mainTeam, otherTeam], unmatched: 0 });
assert.deepEqual(append([local], [mainTeam, { ...otherTeam, category: "Main" }]), { positions: [local], unmatched: 2 });
assert.deepEqual(append([local], [mainTeam, { ...otherTeam, churchToolsStaffingServiceRef: mainTeam.churchToolsStaffingServiceRef }]),
  { positions: [local], unmatched: 2 });
const separateTeams = append([local, mainTeam], [otherTeam, mainTeam]);
assert.deepEqual(separateTeams, { positions: [local, mainTeam, otherTeam], unmatched: 0 });
assert.deepEqual(append(separateTeams.positions, [mainTeam, otherTeam]), separateTeams);
for (const unsafe of [{ ...otherTeam, category: " MAIN " }, { ...otherTeam, category: "" },
  { ...otherTeam, churchToolsStaffingServiceRef: mainTeam.churchToolsStaffingServiceRef }]) {
  assert.equal(append([local, mainTeam], [mainTeam, unsafe]).unmatched, 1);
}
assert.equal(append([local, mainTeam], [{ ...mainTeam, category: "Changed" }, otherTeam]).unmatched, 1);
assert.equal(append([local, { ...mainTeam, churchToolsManaged: false }], [mainTeam, otherTeam]).unmatched, 2);
assert.equal(append(full.slice(1), [newPastor,secondPastor]).unmatched,2);
console.log("PASS distinct source roles, repeat sync, overlapping roles, ambiguous identities, privacy and capacity");
assert.deepEqual(mixed.positions, [local, evidenced]);
assert.equal(reviewManagedChurchToolsStaffing([local, evidenced], [evidenced, evidenced]).unmatched, 2);
assert.equal(reviewManagedChurchToolsStaffing([local, evidenced], [evidenced]).unmatched, 0);
assert.equal(repeatedSourceId.reviewReasons.ambiguous, 2);
const replacement = { ...evidenced, contactId: undefined, sourceAssigneeName: "New volunteer" };
assert.deepEqual(refreshManagedChurchToolsStaffing([local, evidenced], [replacement]), [local, replacement]);
assert.deepEqual(refreshManagedChurchToolsStaffing([local, evidenced], [
  { ...replacement, churchToolsStaffingRef: ref(12) },
]), [local, first.positions[1]]);

console.log("ChurchTools staffing repair preserves local slots, repeats safely, handles ambiguity and concealment, and retains private metadata on unchanged editor rows.");

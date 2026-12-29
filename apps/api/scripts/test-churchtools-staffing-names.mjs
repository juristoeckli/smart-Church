import assert from "node:assert/strict";
import { churchToolsAssigneeName, concealedChurchToolsAssigneeLabel } from "../src/modules/churchtools-sync/event-assignee.ts";

for (const role of ["Pastor", "Band", "Audio", "Video", "Moderation"]) {
  for (const [type, attrs] of [["domainType", "domainAttributes"], ["domain_type", "domain_attributes"]]) {
    const person = { [type]: "person", [attrs]: { name: "  Alex Example  " } };
    const resolve = data => churchToolsAssigneeName({ name: role, person: data }, role);
    assert.equal(resolve(person), "Alex Example");
    assert.equal(resolve({ ...person, [type]: "group" }), "");
    assert.equal(resolve({ ...person, [attrs]: { name: "Private", icon: "user-shield" } }), concealedChurchToolsAssigneeLabel);
    assert.equal(resolve({ ...person, [attrs]: { name: "Alias", displayName: "Preferred" } }), "Preferred");
    assert.equal(resolve({ ...person, [attrs]: { name: "Alias", firstName: "Alex", lastName: "Example" } }), "Alex Example");
  }
}

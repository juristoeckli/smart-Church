import assert from "node:assert/strict";
import { churchToolsAssigneeName, concealedChurchToolsAssigneeLabel } from "../src/modules/churchtools-sync/event-assignee.ts";

for (const role of ["Pastor", "Band", "Audio", "Video", "Moderation"]) {
  for (const field of ["assigneeName", "assignee_name"]) {
    const slot = { [field]: "  Sam Example  ", name: role };
    assert.equal(churchToolsAssigneeName(slot, role), "Sam Example");
    assert.equal(churchToolsAssigneeName({ ...slot, personName: "Preferred" }, role), "Preferred");
    assert.equal(churchToolsAssigneeName({ ...slot, person: { icon: "user-shield" } }, role), concealedChurchToolsAssigneeLabel);
    assert.equal(churchToolsAssigneeName({ ...slot, [field]: role.toUpperCase() }, role), "");
  }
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

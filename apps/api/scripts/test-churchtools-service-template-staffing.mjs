import assert from "node:assert/strict";
import {
  churchToolsTemplateStaffingRoleKey, resolveChurchToolsTemplateStaffingPositions, reviewChurchToolsTemplateStaffing,
} from "../src/modules/churchtools-sync/service-template-staffing.ts";
import { ServiceTemplateReviewError } from "../src/modules/churchtools-sync/service-template-calendars.ts";

const siteId = "aec00001-0123-4abc-8abc-000000000001";
const otherSiteId = "aec00001-0123-4abc-8abc-000000000002";
const scope = { departmentId: siteId, instanceUrl: "https://example.church.tools" };
const roles = [
  { id: "aecd0001-0123-4abc-8abc-000000000001", name: "Audio engineer", category: "Production" },
  { id: "aecd0001-0123-4abc-8abc-000000000002", name: "Pastor", category: "" },
];
const foreignId = "aecd0001-0123-4abc-8abc-000000000003";
const archivedId = "aecd0001-0123-4abc-8abc-000000000004";
const audioKey = churchToolsTemplateStaffingRoleKey(scope, "3");
const preacherKey = churchToolsTemplateStaffingRoleKey(scope, "8");
assert.match(audioKey, /^[a-f0-9]{64}$/);
assert.notEqual(audioKey, churchToolsTemplateStaffingRoleKey({ ...scope, departmentId: otherSiteId }, "3"));
assert.notEqual(audioKey, churchToolsTemplateStaffingRoleKey({ ...scope, instanceUrl: "https://different.church.tools" }, "3"));
assert.notEqual(audioKey, preacherKey);

const statements = [];
const db = { query: async (sql, args) => {
  statements.push({ sql, args });
  assert.match(sql, /role\.department_id=\$1 AND role\.archived_at IS NULL/);
  assert.equal(args[0], siteId);
  return { rows: roles.filter(role => args[1] === null || args[1].includes(role.id)) };
} };
const mappings = [
  { sourceStaffingRoleKey: audioKey, staffingRoleId: roles[0].id.toUpperCase() },
  { sourceStaffingRoleKey: preacherKey, staffingRoleId: roles[1].id },
];
const preview = await reviewChurchToolsTemplateStaffing(db, scope, ["3", "8", "3"], mappings, false);
assert.deepEqual(preview.choices, roles);
assert.deepEqual([...preview.selected.values()], roles);
assert.equal(statements[0].args[1], null);
assert.doesNotMatch(statements[0].sql, /FOR SHARE/);

const locked = await reviewChurchToolsTemplateStaffing(db, scope, ["3", "8"], mappings, true);
assert.deepEqual([...locked.selected.values()], roles);
assert.deepEqual(statements[1].args[1], roles.map(role => role.id));
assert.match(statements[1].sql, /ORDER BY role\.id FOR SHARE OF role/);

for (const rejected of [
  [mappings[0], mappings[0]],
  [{ sourceStaffingRoleKey: churchToolsTemplateStaffingRoleKey({ ...scope, departmentId: otherSiteId }, "3"), staffingRoleId: roles[0].id }],
  [{ sourceStaffingRoleKey: audioKey, staffingRoleId: "invalid" }],
  [{ sourceStaffingRoleKey: audioKey, staffingRoleId: foreignId }],
  [{ sourceStaffingRoleKey: audioKey, staffingRoleId: archivedId }],
]) {
  await assert.rejects(reviewChurchToolsTemplateStaffing(db, scope, ["3"], rejected, true), ServiceTemplateReviewError);
}
const queryCount = statements.length;
assert.deepEqual(await reviewChurchToolsTemplateStaffing(db, scope, ["3"], [], true), { choices: [], selected: new Map() });
assert.deepEqual(await reviewChurchToolsTemplateStaffing(db, scope, [], [], false), { choices: [], selected: new Map() });
assert.equal(statements.length, queryCount);

const slots = [
  { sourceServiceId: "3", sourceName: "Old audio label", count: 2 },
  { sourceServiceId: "8", sourceName: "", count: 1 },
  { sourceServiceId: "9", sourceName: "Moderation", count: 1 },
  { sourceServiceId: "10", sourceName: "", count: 1 },
  { sourceServiceId: "11", sourceName: "Unfilled source role", count: 0 },
];
const resolved = resolveChurchToolsTemplateStaffingPositions(scope, slots, locked.selected);
assert.deepEqual(resolved.positions, [
  { name: "Audio engineer", category: "Production", staffingRoleId: roles[0].id },
  { name: "Audio engineer", category: "Production", staffingRoleId: roles[0].id },
  { name: "Pastor", staffingRoleId: roles[1].id },
  { name: "Moderation" },
]);
assert.notEqual(resolved.positions[0], resolved.positions[1]);
assert.equal(resolved.sourceRoles.length, 4);
assert.deepEqual(resolved.sourceRoles[0], { sourceStaffingRoleKey: audioKey, sourceName: "Old audio label", count: 2,
  staffingRoleId: roles[0].id, staffingRoleName: "Audio engineer", staffingRoleCategory: "Production" });
assert.equal(resolved.sourceRoles[2].staffingRoleId, null);
assert.equal(resolved.sourceRoles[2].staffingRoleName, null);
assert.equal(resolved.unavailableRoleNames, true);

const legacy = resolveChurchToolsTemplateStaffingPositions(scope, slots, new Map());
assert.deepEqual(legacy.positions, [{ name: "Old audio label" }, { name: "Old audio label" }, { name: "Moderation" }]);
const renamed = resolveChurchToolsTemplateStaffingPositions(scope, slots, new Map([
  [audioKey, { ...roles[0], name: "Sound operator", category: "Sound" }],
]));
assert.notDeepEqual(renamed.sourceRoles, resolved.sourceRoles);
assert.equal(renamed.sourceRoles[0].staffingRoleName, "Sound operator");
assert.equal(renamed.sourceRoles[0].staffingRoleCategory, "Sound");
const unicodeRoleName = "🎸".repeat(45);
assert.equal(resolveChurchToolsTemplateStaffingPositions(scope, [slots[0]], new Map([
  [audioKey, { ...roles[0], name: unicodeRoleName }],
])).positions[0].name, unicodeRoleName);
const excessive = resolveChurchToolsTemplateStaffingPositions(scope, [{ ...slots[0], count: 10000 }], locked.selected);
assert.deepEqual(excessive.positions, []);
console.log("ChurchTools template staffing crosswalk verified scoped source keys, draft validation, write locks, legacy free text, linked slots and tracked role revisions.");

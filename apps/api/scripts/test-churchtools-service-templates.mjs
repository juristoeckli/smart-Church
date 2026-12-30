import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hooks = registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && specifier.endsWith(".js")) return next(specifier.slice(0, -3) + ".ts", context);
    throw error;
  }
} });
const { loadTemplateRoles, loadTemplateCatalog, readChurchToolsServiceTemplates, reviewChurchToolsServiceTemplates, applyChurchToolsServiceTemplates } = await import("../src/modules/churchtools-sync/service-templates.ts");
hooks.deregister();

const list = (data) => ({ data, meta: { count: data.length } });
const roles = list([{ id: 1, name: "Vocalist" }, { id: 2, name: "Sound" }]);
const sourceEvent = { id: 7, templateName: "Sunday worship", eventName: "Actual event title", calendarId: 3, hour: 9, minute: 30,
  durationInSeconds: 7200, description: "<b>Default event description</b>", adminIds: ["12345"], facts: { 3: "Confidential source value" },
  services: [{ serviceId: 1, count: 2 }, { serviceId: 2, count: 1 }, { serviceId: 3, count: 1 }] };
const [event] = readChurchToolsServiceTemplates("event", list([sourceEvent]), roles);
const catalogReads = [];
const paged = async path => {
  catalogReads.push(path);
  const page = path.endsWith("?page=2") ? 2 : 1;
  const role = path.startsWith("services");
  const data = role ? [{id:page,name:page === 1 ? "Sound" : "Pastor"}] :
    [{ ...sourceEvent, id:page, templateName:"Sunday " + page, services:[{serviceId:page,count:1}] }];
  return { data,meta:{ count:1,pagination:role ? { current_page:page,per_page:1,total_count:2 } : {currentPage:page,lastPage:2} } };
};
const pagedTemplates = readChurchToolsServiceTemplates("event",
  await loadTemplateCatalog("eventtemplates",paged),await loadTemplateCatalog("services",paged));
assert.deepEqual(pagedTemplates[1].positions,[{name:"Pastor"}]);
assert.deepEqual(catalogReads,["eventtemplates","eventtemplates?page=2","services","services?page=2"]);
assert.deepEqual(await loadTemplateCatalog("services",async () => roles),roles);
for (const invalid of [{currentPage:1,lastPage:2},{currentPage:2,lastPage:3},{currentPage:2,total:3}]) {
  await assert.rejects(loadTemplateCatalog("agendatemplates", async path => path.includes("?")
    ? {data:[{id:2}],meta:{pagination:invalid}} : paged(path)), /incomplete/);
}
await assert.rejects(loadTemplateCatalog("eventtemplates",async () => ({data:[],meta:{total:101}})),/incomplete/);
assert.equal(event.name,"Sunday worship");
assert.equal(event.description,"Default event description");
assert.deepEqual(event.positions.map(({ name }) => name), ["Vocalist", "Vocalist", "Sound"]);
assert.ok(event.omitted.includes("unavailable_role_names"));
assert.ok(event.omitted.includes("default_event_facts"));
assert.deepEqual(event.eventDefaults, { title: "Actual event title", startTime: "09:30", endTime: "11:30" });
assert.deepEqual(event.sourceAdminIds, ["12345"]);
for (const [durationInSeconds, expected] of [[1800,"00:00"],[5400,"01:00"],[86400,undefined],[90000,undefined]]) {
  const [night] = readChurchToolsServiceTemplates("event",list([{...sourceEvent,hour:23,minute:30,durationInSeconds}]),roles);
  assert.equal(night.eventDefaults?.endTime,expected);
  assert.equal(Boolean(night.unsupportedTime),expected===undefined);
}
const {adminIds: originalAdmins, ...withoutAdmins} = sourceEvent;
for (const key of ["eventAdminIds","admin_ids","event_admin_ids"]) {
  const [alias] = readChurchToolsServiceTemplates("event",list([{...withoutAdmins,[key]:[12345,"12345",12346]}]),roles);
  assert.deepEqual(alias.sourceAdminIds,["12345","12346"]);
  const [conflicting] = readChurchToolsServiceTemplates("event",list([{...sourceEvent,[key]:[]}]),roles);
  assert.equal(conflicting.sourceAdminIds,undefined);
  assert.equal(conflicting.unsupportedAdministrators,true);
}
assert.equal(event.sourceCalendarId, "3");
assert.deepEqual(event.sourceStaffingSlots.map(({ sourceServiceId, count }) => [sourceServiceId, count]), [["1", 2], ["2", 1], ["3", 1]]);
assert.doesNotMatch(JSON.stringify(event), /Confidential source value/);
const [oversized] = readChurchToolsServiceTemplates("event", list([{ ...sourceEvent, services: [{ serviceId: 1, count: 41 }] }]), roles);
assert.ok(oversized.blocked.includes("too_many_volunteer_slots"));

const sourceAgenda = { id: 7, name: "Reusable agenda", eventStartPosition: 1, calendarId: 4, items: [
  { type: "header", title: "Welcome", start: null, startTimes: {} },
  { type: "text", title: "Announcements", duration: 120, note: "<p>Read the notices.</p>", start: null, startTimes: {} },
  { type: "song", title: "Song", duration: 75, song: { songId: 4, arrangementId: 5 }, start: null, startTimes: {} },
] };
const [agenda] = readChurchToolsServiceTemplates("agenda", list([sourceAgenda]));
assert.deepEqual(agenda.sourceItems.map(({ plan }) => plan), [{ title: "Welcome", isSectionHeading: true, timing: "before-service" }, { title: "Announcements", timing: "service", durationMinutes: 2, notes: "Read the notices." }, { title: "Song", timing: "service" }]);
assert.equal(agenda.sourceItems[2].sourceArrangementId, "5");
assert.ok(!agenda.omitted.includes("before_event_anchor"));
assert.ok(agenda.omitted.includes("unsupported_agenda_duration"));
assert.ok(!agenda.omitted.includes("agenda.headingAsPlanItem"));
const [sectioned] = readChurchToolsServiceTemplates("agenda", list([{ ...sourceAgenda, eventStartPosition: 0,
  items: [{ ...sourceAgenda.items[0], duration: 91 }, ...sourceAgenda.items.slice(1)] }]));
assert.deepEqual(sectioned.sourceItems.map(({ plan }) => plan), [
  { title: "Welcome", isSectionHeading: true, sectionDurationSeconds: 91, timing: "service" },
  { title: "Announcements", durationMinutes: 2, notes: "Read the notices.", timing: "service" },
  { title: "Song", timing: "service" },
]);
assert.equal(sectioned.sourceItems[2].sourceArrangementId, "5");
assert.ok(!sectioned.omitted.includes("agenda.headingAsPlanItem"));
const roleAgenda = list([{ id: 8, name: "Team", items: [
  { type: "text", title: "Opening", responsible: { text: "[Sound] starts" } },
  { type: "text", title: "Verse", responsible: { persons: [{ service: "Sound" }, { service: "[Vocalist]" }] } },
] }]);
const parsed = readChurchToolsServiceTemplates("agenda", roleAgenda, roles);
assert.deepEqual(parsed[0].positions, [{ name: "Sound" }, { name: "Vocalist" }]);
assert.deepEqual(parsed[0].sourceStaffingSlots.map(slot => slot.count), [1, 1]);
const withoutRoles = readChurchToolsServiceTemplates("agenda", roleAgenda)[0];
assert.equal(withoutRoles.positions.length, 0);
assert.ok(withoutRoles.omitted.includes("agenda.responsible"));
const duplicate = readChurchToolsServiceTemplates("agenda", roleAgenda, list([{id:1,name:"Sound"},{id:2,name:"Sound"}]))[0];
assert.equal(duplicate.positions.length, 0);
const scope = { kind: "agenda", departmentId: "dept", instanceUrl: "https://demo.invalid" };
const localRole = { id: "22222222-2222-4222-8222-222222222222", name: "Audio", category: "Tech" };
let stored;
const db = { query: async (sql, args) => {
  if (sql.includes("INSERT INTO service_plan_templates")) stored = args;
  return { rows: sql.includes("FROM service_staffing_roles") ? [localRole] : [], rowCount: 1 };
}};
const byGroup = list([{ id: 1, title: "Sound", service_group_id: 9 },
  { id: 2, name: "Sound", serviceGroup: { id: 8, title: "Hall" } }]);
const grouped = await loadTemplateRoles(async path => {
  if (path === "services") return byGroup;
  assert.match(path, /^servicegroups(\?page=2)?$/);
  return { data: [path.includes("?") ? { id: 9, title: "Stream" } : { id: 8, name: "Other" }],
    meta: { count: 1, pagination: { total: 2, perPage: 1 } } };
}, () => false);
assert.deepEqual(readChurchToolsServiceTemplates("event", list([sourceEvent]), grouped)[0].positions.map(p => p.category),
  ["Stream", "Stream", "Hall"]);
const denied = new Error("group access denied");
const restricted = async path => { if (path === "services") return byGroup; throw denied; };
assert.deepEqual(await loadTemplateRoles(restricted, error => error === denied), byGroup);
await assert.rejects(loadTemplateRoles(restricted, () => false), /access denied/);
const teams = list([{ id: 1, name: "Audio", serviceGroup: { name: "Hall" } },
  { id: 2, name: "Audio", service_group_name: "Stream" }]);
const teamEvent = services => readChurchToolsServiceTemplates("event", list([{ id: 14, templateName: "Teams", services }]), teams);
const staffing = teamEvent([{ service_id: 1, count: 2 }, { serviceId: 2, count: 1 }]);
assert.ok(teamEvent([{ serviceId: 1, service_id: 2, count: 1 }])[0].blocked.includes("invalid_service_roles"));
const eventScope = { ...scope, kind: "event" };
const incomplete = readChurchToolsServiceTemplates("event", list([sourceEvent]), byGroup);
const partial = await reviewChurchToolsServiceTemplates(db, eventScope, incomplete);
assert.ok(partial.rows[0].omitted.includes("unavailable_role_teams"));
const repaired = await reviewChurchToolsServiceTemplates(db, eventScope, incomplete, true, [],
  [{ sourceStaffingRoleKey: partial.rows[0].staffingMappings[0].sourceStaffingRoleKey, staffingRoleId: localRole.id }]);
assert.ok(!repaired.rows[0].omitted.includes("unavailable_role_teams"));
const review = await reviewChurchToolsServiceTemplates(db, eventScope, staffing);
assert.deepEqual(review.rows[0].staffingMappings.map(role => role.sourceCategory), ["Hall", "Stream"]);
assert.deepEqual(review.rows[0].positions.map(p => p.category), ["Hall", "Hall", "Stream"]);
const override = await reviewChurchToolsServiceTemplates(db, eventScope, staffing, true, [],
  [{ sourceStaffingRoleKey: review.rows[0].staffingMappings[1].sourceStaffingRoleKey, staffingRoleId: localRole.id }]);
assert.deepEqual(override.rows[0].positions.map(p => p.category), ["Hall", "Hall", "Tech"]);
await applyChurchToolsServiceTemplates(db, eventScope, override, override.reviewHash, ["14"]);
assert.deepEqual(JSON.parse(stored[4]), [
  { name: "Audio", category: "Hall" }, { name: "Audio", category: "Hall" },
  { name: "Audio", category: "Tech", staffingRoleId: localRole.id },
]);
const draft = await reviewChurchToolsServiceTemplates(db, scope, parsed);
const sound = draft.rows[0].staffingMappings.find(role => role.sourceName === "Sound");
const choices = [{ sourceStaffingRoleKey: sound.sourceStaffingRoleKey, staffingRoleId: localRole.id }];
const linked = await reviewChurchToolsServiceTemplates(db, scope, parsed, true, [], choices);
assert.notEqual(draft.reviewHash, linked.reviewHash);
assert.equal(draft.rows[0].sourceHash, linked.rows[0].sourceHash);
assert.equal(linked.rows[0].items[0].responsibilityText, "[Audio] starts");
assert.equal(linked.rows[0].items[0].position, "Audio");
assert.deepEqual(linked.rows[0].items[1].responsiblePositions, ["Audio", "Vocalist"]);
await applyChurchToolsServiceTemplates(db, scope, linked, linked.reviewHash, ["8"]);
assert.equal(JSON.parse(stored[4]).find(role => role.name === "Audio").staffingRoleId, localRole.id);
assert.deepEqual(JSON.parse(stored[5])[0].responsiblePositions, ["Audio"]);
const [occurrence] = readChurchToolsServiceTemplates("agenda", list([{ ...sourceAgenda, items: [{ ...sourceAgenda.items[0], startTimes: { 1: "10:00" } }] }]));
assert.ok(occurrence.blocked.includes("instance_agenda_has_occurrence_times"));
assert.throws(() => readChurchToolsServiceTemplates("agenda", { ...list([sourceAgenda]), meta: { count: 0 } }), /complete list/);
assert.throws(() => readChurchToolsServiceTemplates("agenda", list([sourceAgenda, sourceAgenda])), /duplicate ID/);
console.log("ChurchTools service template review verifies distinct source contracts and compatible native fields.");

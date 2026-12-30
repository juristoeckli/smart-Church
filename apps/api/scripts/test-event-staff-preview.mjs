import assert from "node:assert/strict";
import { pendingDutiesCurrent, selectStaffSample, staffRecipientEvents, createStaffPreviewToken, matchesStaffPreviewToken, normalizeStaffEmailScope, staffPreviewReceipt } from "../src/modules/notifications/event-staff-preview.ts";

import { renderNotificationEmail } from "../src/modules/notifications/email-templates.ts";
import { staffDutyText, staffMailActions, staffEventLinkPreview, staffSongSections, staffSongListText } from "../src/modules/notifications/event-staff-mail.ts";

{
  const ids = ["a", "b", "c"];
  const events = new Map(ids.map(id => [id, { title: "Sunday", eventDate: "01.03.2027", startTime: id === "a" ? "09:00" : "11:00", staffIds: new Set(["lee"]) }]));
  const lists = new Map([["lee:user", new Map(ids.map(id => [id, Array(35).fill("Song " + id)]))]]);
  const sections = staffSongSections(events, ids, "lee", "user", lists);
  const message = staffSongListText(sections, "de");
  assert.ok(message.includes("01.03.2027 09:00 · Sunday\n• Song a"));
  assert.ok(message.includes("01.03.2027 11:00 · Sunday · #1\n• Song b"));
  const preview = staffEventLinkPreview(ids, [], sections);
  assert.deepEqual(preview.map(row => row.songCount), [35, 5, 0]);
  assert.equal(staffSongListText(sections, "en").split("• ").length - 1, 40);
  assert.deepEqual(staffEventLinkPreview(ids, [], staffSongSections(events, ids, "lee", "other", lists))
    .map(row => row.songCount), [0, 0, 0]);
  assert.ok(!("songCount" in staffEventLinkPreview(ids, [])[0]));
}

{
  const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const dept = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const events = new Map([[id, { eventDate: "01.03.2027", startTime: "09:00", hasAgenda: true,
    title: "Music & prayer\n" + "a".repeat(140), staffIds: new Set(["lee"]) }]]);
  {
    const night = { ...events.get(id), startTime: "23:00", endTime: "00:15", title: "Prayer",
      location: "West\nHall", room: "<A>", duties: [{ contactId: "lee", name: "Audio", canRespond: true }] };
    const pair = new Map([[id, night], [dept, night]]);
    const label = "23:00–00:15 (+1) · Prayer · West Hall · <A>";
    assert.ok(staffDutyText(pair, [dept, id], "lee", "en").includes(label + " · #2\n• Audio"));
    const links = staffMailActions(pair, [dept, id], "lee", false, "https://example.org", dept, undefined, "en", true);
    const rendered = renderNotificationEmail("Schedule", "Welcome", "https://example.org", "en", undefined, links);
    assert.ok(rendered.text.includes(label + " · #1") && rendered.html.includes("&lt;A&gt; · #2"));
    pair.set(dept, { ...night, staffIds: new Set(["other"]), duties: [] });
    assert.ok(staffDutyText(pair, [dept, id], "lee", "en").includes(label + "\n• Audio"));
  }
  const pending = { contactId: "lee", canRespond: true };
  events.get(id).duties = [pending, pending];
  const dutyActions = () => staffMailActions(events, [id], "lee", false, "https://example.org", dept, undefined, "fr", true);
  assert.equal(dutyActions().length, 1);
  const response = renderNotificationEmail("Schedule", "Welcome", "https://example.org", "fr", undefined, dutyActions());
  assert.ok(response.text.includes("Consulter et répondre") && response.html.includes(id + "/duties"));
  events.get(id).duties = [{ ...pending, canRespond: false }, { ...pending, contactId: "other" }];
  assert.deepEqual(dutyActions(), []);
  const selected = { eventId: id, contactId: "lee", name: "Audio", index: 1 };
  events.get(id).duties = [{ ...pending, pending: true, index: 0, name: "Audio" },
    { ...pending, pending: true, index: 1, name: "Audio", canRespond: false }];
  const targetedActions = slot => staffMailActions(events, [id], "lee", false, "https://example.org", dept, undefined, "fr", true, [slot]);
  assert.deepEqual(targetedActions(selected), []);
  const targeted = targetedActions({ ...selected, index: 0 });
  assert.equal(targeted.length, 1);
  assert.ok(targeted[0].url.endsWith("/duties/1"));
  const rendered = renderNotificationEmail("Schedule", "Welcome", "https://example.org", "fr", undefined, targeted);
  assert.ok(rendered.html.includes('href="' + targeted[0].url + '"') && rendered.text.includes(targeted[0].url));
  assert.equal(staffEventLinkPreview([id], targeted)[0].duties, true);
  assert.equal(staffEventLinkPreview([id], targeted)[0].agenda, false);
  assert.deepEqual(targetedActions({ ...selected, index: 0, name: "Video" }), []);
  const actions = staffMailActions(events, [id], "lee", true, "https://example.org", dept, new Set([id]));
  const email = renderNotificationEmail("Schedule", "Welcome", "https://example.org", "en", undefined, actions);
  for (const prefix of ["View run sheet", "View event attachments"]) {
    assert.ok(email.text.includes(prefix + ": 01.03.2027 09:00 · Music & prayer " + "a".repeat(105)));
    assert.ok(email.html.includes(prefix + ": 01.03.2027 09:00 · Music &amp; prayer "));
  }
  assert.ok(!email.text.includes("a".repeat(106)));
  for (const [language, agenda, files] of [
    ["de", "Ablaufplan öffnen", "Anhänge zum Anlass öffnen"],
    ["fr", "Voir le déroulé", "Voir les pièces jointes de l’événement"],
    ["it", "Apri la scaletta", "Apri gli allegati dell’evento"],
  ]) {
    const localized = staffMailActions(events, [id], "lee", true, "https://example.org", dept, new Set([id]), language);
    assert.deepEqual(localized.map(action => action.url), actions.map(action => action.url));
    const rendered = renderNotificationEmail("Schedule", "Welcome", "https://example.org", language, undefined, localized);
    assert.ok(rendered.html.includes('lang="' + language + '"'));
    assert.ok(rendered.text.includes("Welcome"));
    for (const label of [agenda, files]) {
      assert.ok(rendered.text.includes(label + ": 01.03.2027"));
      assert.ok(rendered.html.includes(label + ": 01.03.2027"));
    }
  }
}

if (process.env.STAFFING_TEST_DATABASE_URL) {
  const { default: pg } = await import("pg");
  const { getAnnouncementRecipientIds } = await import("../src/modules/notifications/announcement-audience.ts");
  const db = new pg.Client({ connectionString: process.env.STAFFING_TEST_DATABASE_URL });
  await db.connect();
  try {
    await db.query(`
      CREATE TEMP TABLE department_memberships(department_id uuid,user_id uuid,contact_id uuid);
      CREATE TEMP TABLE contacts(id uuid,department_id uuid,archived_at timestamptz);
      CREATE TEMP TABLE church_groups(id uuid,department_id uuid);
      CREATE TEMP TABLE group_members(group_id uuid,contact_id uuid,status text);
      CREATE TEMP TABLE app_users(id uuid,language text,email text,is_enabled boolean,is_service_user boolean);
      CREATE TEMP TABLE module_notification_preferences(department_id uuid,user_id uuid,email_notifications_enabled boolean);
      CREATE TEMP TABLE module_notification_email_suppressions(email text);
      INSERT INTO app_users SELECT gen_random_uuid(),lang,lang || '@example.org',true,false FROM unnest(ARRAY['de','it','fr']) lang;
      INSERT INTO department_memberships SELECT 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',id,gen_random_uuid() FROM app_users;
      INSERT INTO contacts SELECT contact_id,department_id,NULL FROM department_memberships;
      INSERT INTO module_notification_preferences SELECT department_id,user_id,language <> 'fr'
        FROM department_memberships JOIN app_users ON user_id=app_users.id;
    `);
    const { rows } = await db.query("SELECT contact_id,department_id,language FROM department_memberships JOIN app_users ON user_id=app_users.id ORDER BY language");
    const recipients = await getAnnouncementRecipientIds(db, rows[0].department_id, "people", [], rows.map(row => row.contact_id));
    assert.deepEqual(recipients.map(row => row.recipient_language).sort(), ["de", "it"]);
    for (const row of recipients) assert.equal(row.recipient_language, rows.find(person => person.contact_id === row.contact_id).language);
    console.log("PASS recipient languages and email opt-out");
  } finally {
    await db.end();
  }
}

const samples = [
  { contact_id: "alice", actions: ["one", "two"] },
  { contact_id: "bob", actions: [], songSections: [{ songs: ["one"] }] },
  { contact_id: "carol", actions: ["one"], songSections: [{ songs: ["two"] }] },
];
assert.equal(selectStaffSample(samples), samples[2]);
assert.equal(selectStaffSample(samples, "ALICE"), samples[0]);
assert.equal(selectStaffSample(samples, "missing"), undefined);
assert.equal(selectStaffSample([], "alice"), undefined);
console.log("PASS personalized preview eligibility and default song and link priority");

const roster = new Map([["sat",{staffIds:new Set(["alice","bob"])}],["sun",{staffIds:new Set(["alice"])}]]);
const scopeFor = choices => staffRecipientEvents(["sat","sun"],["alice","bob"],roster,choices);
const sunday = { contactId:"Alice", eventIds:["Sun"] };
const saturday = { contactId:"bob", eventIds:["sat"] };
assert.deepEqual([...scopeFor([sunday,saturday])],[["alice",["sun"]],["bob",["sat"]]]);
assert.deepEqual(scopeFor().get("alice"),["sat","sun"]);
for (const invalid of [[sunday],[sunday,sunday],[sunday,{...saturday,eventIds:["sun"]}],
  [sunday,{...saturday,eventIds:["sat","other"]}],[sunday,{...saturday,eventIds:["sat","SAT"]}]]) {
  assert.equal(scopeFor(invalid),null);
}
roster.get("sun").staffIds.clear();
assert.equal(scopeFor([sunday,saturday]),null);
console.log("PASS recipient-specific dates, missing assignments and invalid event selections");

const now = 1_790_000_000_000;
const fingerprint = JSON.stringify({ events: ["one", "two"], recipients: ["first"] });
const token = createStaffPreviewToken(fingerprint, now);
assert.equal(matchesStaffPreviewToken(token, fingerprint, now), true);
assert.equal(matchesStaffPreviewToken(token, fingerprint + " changed", now), false);
assert.equal(matchesStaffPreviewToken(token, fingerprint, now + 600_001), false);
assert.equal(matchesStaffPreviewToken(token, fingerprint, now - 1), false);
assert.notEqual(staffPreviewReceipt(token), token);

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const last = alphabet.indexOf(token.at(-1));
const alternate = token.slice(0,-1) + alphabet[last + 1];
assert.deepEqual(Buffer.from(alternate.split(".").at(-1), "base64url"), Buffer.from(token.split(".").at(-1), "base64url"));
assert.equal(matchesStaffPreviewToken(alternate, fingerprint, now), false);

const id = "7b6d2ab0-aab0-4bd2-83ae-16859991caaa";
{
  const contactId = "1b6d2ab0-aab0-4bd2-83ae-16859991cbbb";
  const slot = { eventId: id, contactId, index: 2, name: "Audio" };
  const scope = { eventIds: [id], includeAgendaLinks: false, pendingDuties: [slot] };
  assert.deepEqual(normalizeStaffEmailScope(scope), scope);
  for (const pendingDuties of [[], null, [{ ...slot, index: -1 }], [{ ...slot, eventId: contactId }]]) {
    assert.equal(normalizeStaffEmailScope({ ...scope, pendingDuties }), null);
  }
  const recipients = new Map([[contactId, [id]]]);
  const current = change => new Map([[id, { staffIds: new Set([contactId]), duties: [{ ...slot, pending: true, ...change }, { ...slot, index: 3, pending: true }] }]]);
  const repeated = current({ name: "AUDIO" });
  const lines = (events, selection) => staffDutyText(events, [id], contactId, "en", selection)
    .split("\n").filter(line => line.startsWith("•"));
  assert.deepEqual(lines(repeated, [{ ...slot, index: 3 }]), ["• Audio · #4 · Awaiting response"]);
  assert.deepEqual(lines(repeated), ["• AUDIO · #3 · Awaiting response", "• Audio · #4 · Awaiting response"]);
  assert.deepEqual(lines(current({ contactId: id }), [{ ...slot, index: 3 }]), ["• Audio · Awaiting response"]);
  const unreported = current({ pending: false, accepted: false, canRespond: false });
  assert.deepEqual(lines(unreported), ["• Audio · #3 · Assigned", "• Audio · #4 · Awaiting response"]);
  assert.deepEqual(lines(unreported, [slot]), []);
  const confirmed = { ...slot, expectedResponse: "accepted" };
  const accepted = current({ pending: false, accepted: true });
  assert.equal(normalizeStaffEmailScope({ ...scope, pendingDuties: [{ ...slot, expectedResponse: "declined" }] }), null);
  assert.deepEqual(normalizeStaffEmailScope({ ...scope, pendingDuties: [confirmed] }).pendingDuties, [confirmed]);
  const scoped = { ...confirmed, expectedCategory: "Tech", expectedRoleId: id };
  const assigned = { pending: false, accepted: true, category: "Tech", roleId: id };
  assert.ok(pendingDutiesCurrent([scoped], recipients, current(assigned)));
  for (const change of [{ category:"Stage" }, { roleId:contactId }, { roleId:null }]) {
    const changed = current({ ...assigned, ...change });
    assert.equal(pendingDutiesCurrent([scoped], recipients, changed), false);
    assert.deepEqual(lines(changed, [scoped]), []);
  }
  const mixed = [confirmed, { ...slot, index: 3 }];
  assert.ok(pendingDutiesCurrent(mixed, recipients, accepted));
  assert.deepEqual(lines(accepted, mixed), ["• Audio · #3 · Confirmed", "• Audio · #4 · Awaiting response"]);
  assert.equal(pendingDutiesCurrent(mixed, recipients, current({})), false);
  const bothAccepted = current({ pending: false, accepted: true });
  Object.assign(bothAccepted.get(id).duties[1], { pending: false, accepted: true });
  assert.equal(pendingDutiesCurrent(mixed, recipients, bothAccepted), false);
  assert.ok(pendingDutiesCurrent([confirmed], recipients, accepted));
  assert.equal(pendingDutiesCurrent([confirmed], recipients, current({})), false);
  assert.equal(pendingDutiesCurrent([slot], recipients, accepted), false);
  assert.equal(pendingDutiesCurrent([confirmed], recipients, current({ accepted: true, contactId: id })), false);
  assert.deepEqual(lines(accepted, [confirmed]), ["• Audio · #3 · Confirmed"]);
  assert.deepEqual(lines(current({}), [confirmed]), []);
  assert.ok(pendingDutiesCurrent([slot], recipients, current({})));
  assert.ok(pendingDutiesCurrent(undefined, recipients, current({ pending: false })));
  for (const change of [{ pending: false }, { contactId: id }, { index: 4 }, { name: "Video" }]) {
    assert.equal(pendingDutiesCurrent([slot], recipients, current(change)), false);
  }
  assert.equal(pendingDutiesCurrent([slot], recipients, new Map()), false);
  assert.equal(pendingDutiesCurrent([slot], new Map([[contactId, [id, "extra"]]]), current({})), false);
  console.log("PASS pending email checks exact duty after acceptance, removal, replacement and date changes");
}
assert.deepEqual(normalizeStaffEmailScope({ eventIds: [id.toUpperCase()], includeAgendaLinks: true }), { eventIds: [id], includeAgendaLinks: true });
assert.equal(normalizeStaffEmailScope({ eventIds: [id, id.toUpperCase()], includeAgendaLinks: true }), null);
assert.equal(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: "true" }), null);
assert.equal(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeDutyLinks: 1 }), null);
assert.equal(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeDutyLinks: true }).includeDutyLinks, true);
assert.equal(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeDuties: "true" }), null);
assert.deepEqual(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeDuties: true }), { eventIds: [id], includeAgendaLinks: false, includeDuties: true });
assert.deepEqual(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeAttachmentLinks: true }), { eventIds: [id], includeAgendaLinks: false, includeAttachmentLinks: true });
assert.deepEqual(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeAttachmentLinks: false }), { eventIds: [id], includeAgendaLinks: false });
assert.equal(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeAttachmentLinks: "true" }), null);

console.log("Staff email previews reject stale, altered, and alternate-encoding confirmations.");

import assert from "node:assert/strict";
import { selectStaffSample, staffRecipientEvents, createStaffPreviewToken, matchesStaffPreviewToken, normalizeStaffEmailScope, staffPreviewReceipt } from "../src/modules/notifications/event-staff-preview.ts";

import { renderNotificationEmail } from "../src/modules/notifications/email-templates.ts";
import { staffMailActions, staffEventLinkPreview, staffSongSections, staffSongListText } from "../src/modules/notifications/event-staff-mail.ts";

{
  const ids = ["a", "b", "c"];
  const events = new Map(ids.map(id => [id, { title: "Sunday", eventDate: "01.03.2027", startTime: id === "a" ? "09:00" : "11:00", staffIds: new Set(["lee"]) }]));
  const lists = new Map([["lee:user", new Map(ids.map(id => [id, Array(35).fill("Song " + id)]))]]);
  const sections = staffSongSections(events, ids, "lee", "user", lists);
  const message = staffSongListText(sections, "de");
  assert.ok(message.includes("01.03.2027 09:00 · Sunday\n• Song a"));
  assert.ok(message.includes("01.03.2027 11:00 · Sunday\n• Song b"));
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
  const actions = staffMailActions(events, [id], "lee", true, "https://example.org", dept, new Set([id]));
  const email = renderNotificationEmail("Schedule", "Welcome", "https://example.org", "en", undefined, actions);
  for (const prefix of ["View run sheet", "View event attachments"]) {
    assert.ok(email.text.includes(prefix + ": 01.03.2027 09:00 · Music & prayer " + "a".repeat(105)));
    assert.ok(email.html.includes(prefix + ": 01.03.2027 09:00 · Music &amp; prayer "));
  }
  assert.ok(!email.text.includes("a".repeat(106)));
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
assert.deepEqual(normalizeStaffEmailScope({ eventIds: [id.toUpperCase()], includeAgendaLinks: true }), { eventIds: [id], includeAgendaLinks: true });
assert.equal(normalizeStaffEmailScope({ eventIds: [id, id.toUpperCase()], includeAgendaLinks: true }), null);
assert.equal(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: "true" }), null);
assert.deepEqual(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeAttachmentLinks: true }), { eventIds: [id], includeAgendaLinks: false, includeAttachmentLinks: true });
assert.deepEqual(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeAttachmentLinks: false }), { eventIds: [id], includeAgendaLinks: false });
assert.equal(normalizeStaffEmailScope({ eventIds: [id], includeAgendaLinks: false, includeAttachmentLinks: "true" }), null);

console.log("Staff email previews reject stale, altered, and alternate-encoding confirmations.");

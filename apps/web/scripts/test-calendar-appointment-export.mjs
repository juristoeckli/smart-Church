import assert from "node:assert/strict";
import { calendarSnapshot } from "../src/modules/church-calendar/appointment-export.ts";

const item = {
  appointmentId:"abc", originalOccurrenceStartAt:"2026-12-06T11:00:00", occurrenceStartAt:"2026-12-13T11:00:00",
  occurrenceEndAt:"2026-12-13T12:00:00", title:"München 🎵".repeat(15), subtitle:"Line\r\nATTENDEE:faux",
  place:"Room, B; East", calendarName:"Sunday", roles:"Audio (accepted)", linkedSchedule:"Service at noon",
  allDay:false, resourceWindow:{startsAt:"2026-12-13T11:00:00+01:00",endsAt:"2026-12-13T12:00:00+01:00"},
  signupToken:"private-token", internalNotes:"never-export",
};
const raw = calendarSnapshot([item]);
for (const line of raw.split("\r\n")) assert.ok(Buffer.byteLength(line)<=75);
const text = raw.replaceAll("\r\n ","");
assert.ok(text.includes("SUMMARY:"+item.title+"\r\n"));
assert.ok(text.includes("DTSTART:20261213T100000Z\r\nDTEND:20261213T110000Z"));
assert.ok(text.includes("LOCATION:Room\\, B\\; East"));
assert.ok(text.includes("Audio (accepted)\\nService at noon"));
assert.doesNotMatch(text,/\r\nATTENDEE:|private-token|never-export/);
const uid = value => value.match(/^UID:.+$/m)[0];
assert.equal(uid(text),uid(calendarSnapshot([{...item,occurrenceStartAt:"2026-12-14T11:00:00"}])));
assert.notEqual(uid(text),uid(calendarSnapshot([{...item,originalOccurrenceStartAt:"2026-12-20T11:00:00"}])));
for (const [end,exclusive] of [["2026-12-13T00:00:00","20261214"],["2026-12-15T00:00:00","20261215"],["2026-12-15T20:00:00","20261216"]]) {
  const day = calendarSnapshot([{...item,allDay:true,occurrenceEndAt:end}]);
  assert.ok(day.includes("DTSTART;VALUE=DATE:20261213\r\nDTEND;VALUE=DATE:"+exclusive));
}
assert.throws(()=>calendarSnapshot([{...item,resourceWindow:null}]));
console.log("PASS private calendar exports, stable moved dates, UTC, all-day end dates, escaping and UTF-8 folding");

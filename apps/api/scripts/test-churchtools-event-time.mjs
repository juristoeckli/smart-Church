import assert from "node:assert/strict";

const { churchToolsEventEnd, parseChurchToolsEventDateTime } = await import("../src/modules/churchtools-sync/event-time.ts");

const end = (value, clock, allDay=false) => churchToolsEventEnd({date:"2026-01-15",time:"07:30"},value,clock,"Europe/Zurich",allDay);
assert.deepEqual(end(undefined),{end:null});
assert.deepEqual(end("2026-01-15"),{end:null});
assert.deepEqual(end(undefined,"08:15"),{end:"08:15"});
assert.deepEqual(end("2026-01-15T22:45:00Z"),{end:"23:45"});
assert.deepEqual(end("2026-01-15T23:30:00Z"),{end:"00:30"});
assert.equal(end("2026-01-16T07:30:00").omitted.end,"07:30");
assert.equal(end("2026-01-17T00:15:00").omitted.endDate,"2026-01-17");
assert.deepEqual(end("2026-01-16","00:00"),{end:"00:00"});
assert.equal(end("2026-01-15","07:00").omitted.end,"07:00");
assert.deepEqual(end("2026-01-16T00:00:00",undefined,true),{end:null});
assert.deepEqual(parseChurchToolsEventDateTime("2026-01-15T10:00:00Z", undefined, undefined, "Europe/Zurich"), {
  date: "2026-01-15",
  time: "11:00",
});
assert.deepEqual(parseChurchToolsEventDateTime("2026-07-15T10:00:00Z", undefined, undefined, "Europe/Zurich"), {
  date: "2026-07-15",
  time: "12:00",
});
assert.deepEqual(parseChurchToolsEventDateTime("2026-01-15T10:00:00+01:00", undefined, undefined, "Europe/Zurich"), {
  date: "2026-01-15",
  time: "10:00",
});
assert.deepEqual(parseChurchToolsEventDateTime("2026-01-15T10:00:00", undefined, undefined, "Europe/Zurich"), {
  date: "2026-01-15",
  time: "10:00",
});
assert.deepEqual(parseChurchToolsEventDateTime("2026-01-15", undefined, "10:00", "Europe/Zurich"), {
  date: "2026-01-15",
  time: "10:00",
});

console.log("ChurchTools event time tests passed: UTC and offset timestamps convert to the location time zone, including daylight saving time.");

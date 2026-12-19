import assert from "node:assert/strict";
import { songReportMonths } from "../src/modules/reports/song-report-months.ts";

const midnight = new Date("2025-12-31T23:15:00Z");
assert.deepEqual(songReportMonths("Europe/Zurich", "en", midnight).map(({ from, to }) => [from, to]), [
  ["2026-01-01", "2026-01-31"], ["2025-12-01", "2025-12-31"], ["2025-11-01", "2025-11-30"],
]);
assert.equal(songReportMonths("America/New_York", "de", midnight)[0].label, "Dezember 2025");
assert.equal(songReportMonths("Europe/Zurich", "fr", new Date("2024-04-01T00:30Z"))[2].to, "2024-02-29");
assert.equal(songReportMonths("Europe/Zurich", "it", new Date("2025-03-30T01:30Z"))[1].to, "2025-02-28");
console.log("PASS song report months, church time zone, year boundary and leap day");

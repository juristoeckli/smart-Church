import assert from "node:assert/strict";
import { factChange, previousYearMonth } from "../src/event-fact-change.ts";

assert.equal(previousYearMonth("2026-01"), "2025-01");
assert.equal(factChange("0", "12"), "−12");
assert.equal(factChange("0", "0"), "0");
assert.equal(factChange("0.30", "0.2"), "+0.10");
assert.equal(factChange("-0.01", "0.01"), "−0.02");
assert.equal(factChange("9007199254740993", "9007199254740992"), "+1");
assert.equal(factChange(null, "12"), "—");
assert.equal(factChange("0", undefined), "—");
assert.equal(factChange("yes", "0"), "—");

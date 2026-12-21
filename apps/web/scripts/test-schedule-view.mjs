import assert from "node:assert/strict";
import { allowedScheduleView, readScheduleView, rememberScheduleView } from "../src/schedule-view.ts";

const store = new Map();
globalThis.window = { sessionStorage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) } };
for (const view of ["month", "attendance", "roster", "workload", "list"]) {
  rememberScheduleView("a", "north", view);
  assert.equal(readScheduleView("a", "north", true), view);
  assert.equal(readScheduleView("a", "north", false), ["roster", "workload"].includes(view) ? "month" : view);
  assert.equal(readScheduleView("b", "north", true), "month");
  assert.equal(readScheduleView("a", "south", true), "month");
}
assert.equal(allowedScheduleView("unknown", true), "month");
rememberScheduleView(undefined, "north", "attendance");
assert.equal(store.size, 1);
globalThis.window = { get sessionStorage() { throw Error("storage unavailable"); } };
rememberScheduleView("a", "north", "month");
assert.equal(readScheduleView("a", "north", true), "month");
console.log("PASS schedule views, manager access, isolation and blocked storage");

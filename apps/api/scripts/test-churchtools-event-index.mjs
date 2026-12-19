import assert from "node:assert/strict";
import { readEventIndex } from "../src/modules/churchtools-sync/event-index.ts";

const path = "events?from=2026-01-01&to=2026-02-01&include=eventServices";
const first = { id: 1 }, second = { id: 2, eventServices: [{ serviceName: "Pastor" }] };
async function read(...pages) {
  let calls = 0;
  return readEventIndex(path, async url => {
    assert.equal(url, calls ? path + "&page=" + (calls + 1) : path);
    assert.ok(calls < pages.length);
    return pages[calls++];
  }, payload => payload.data, row => String(row.id));
}
assert.deepEqual(await read({data: [first, second]}), [first, second]);
assert.deepEqual(await read({data: [], meta: {pagination: {lastPage: 0, total: 0}}}), []);
const page = {data: [first], meta: {pagination: {lastPage: 2, currentPage: 1, total: 2}}};
assert.deepEqual(await read(page, {data: [second]}), [first, second]);
assert.deepEqual(await read({data: [first], meta: {total: 2, per_page: 1}}, {data: [second]}), [first, second]);
for (const invalid of [
  {data: []}, {data: [first]}, {data: [second], meta: {lastPage: 3}},
  {data: [second], meta: {currentPage: 1}}, {data: [second], meta: {total: 9}},
]) await assert.rejects(read(page, invalid), /incomplete event list/);
await assert.rejects(read({data: [first], meta: {total: 2}}), /incomplete event list/);
await assert.rejects(read({data: [first], meta: {lastPage: 101}}), /incomplete event list/);
console.log("PASS ChurchTools event index pagination, staffing and incomplete response checks");

import assert from "node:assert/strict";
import { selectYoutubeSchedulingStreamId } from "../youtube.ts";

const primary = { id: "smart", title: "Smart-Church" };
const fallback = { id: "bmd", title: "BMD Streaming Encoder 4K" };
const dummy = { id: "dummy", title: "Dummy Key" };

assert.equal(selectYoutubeSchedulingStreamId([fallback, dummy, primary]), primary.id);
assert.equal(selectYoutubeSchedulingStreamId([dummy, fallback]), fallback.id);
assert.equal(selectYoutubeSchedulingStreamId([{ id: "legacy", title: " bmd streamingencoder 4k " }]), "legacy");
assert.throws(() => selectYoutubeSchedulingStreamId([dummy]), /was found/);
assert.throws(() => selectYoutubeSchedulingStreamId([primary, fallback, { id: "duplicate", title: "SMART-CHURCH" }]), /multiple/);
assert.throws(() => selectYoutubeSchedulingStreamId([fallback, { id: "duplicate", title: "BMD Streamingencoder 4K" }]), /multiple/);

console.log("YouTube stream-key selection checks passed.");

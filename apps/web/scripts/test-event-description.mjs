import assert from "node:assert/strict";
import {
  eventDescriptionPlainText,
  eventDescriptionReferences,
  parseEventDescription,
  safeEventDescriptionLink,
} from "../../../packages/contracts/src/event-description.ts";

const id = "11111111-2222-4333-8444-555555555555";
const reference = "[[person:" + id + "]]";
const source = `**Welcome** ${reference} and *prepare*.

1. Arrive early
2. ${reference}

[Read the guide](https://example.invalid/guide)
[Old link](ftp://example.invalid/guide)
<em>literal HTML</em>`;

assert.deepEqual(eventDescriptionReferences(source), [{ kind: "person", id }]);
assert.equal(eventDescriptionPlainText(source), "Welcome and prepare.\n\n1. Arrive early\n\nRead the guide\nOld link\n<em>literal HTML</em>");
assert.equal(eventDescriptionPlainText(`~~${reference}~~`), "");
assert.deepEqual(parseEventDescription("**Bold** and *italic*")[0].lines[0], [
  { type: "strong", children: [{ type: "text", value: "Bold" }] },
  { type: "text", value: " and " },
  { type: "emphasis", children: [{ type: "text", value: "italic" }] },
]);
assert.equal(safeEventDescriptionLink("https://example.invalid/guide"), "https://example.invalid/guide");
assert.equal(safeEventDescriptionLink("https://user:example@example.invalid/guide"), null);
assert.equal(safeEventDescriptionLink("ftp://example.invalid/guide"), null);

console.log("Formatted event descriptions keep plain-text exports free of typed record references.");

import assert from "node:assert/strict";
import { createChurchToolsNews } from "../src/modules/notifications/churchtools-news.ts";

const base = "https://blog.church.tools/blog/";
const item = (url, title = "News &#038; notes") => "<item><title>" + title + "</title><link>" + url + "</link></item>";
const feed = [
  item("https://blog.church.tools.example/blog/bad"),
  item("https://user@blog.church.tools/blog/bad"),
  item("http://blog.church.tools/blog/bad"),
  item(base + "bad", "&lt;script&gt;"),
  item(base + "0?tracking=1"),
  ...Array.from({ length: 8 }, (_, i) => item(base + i)),
].join("");

let clock = 0, requests = 0;
const read = createChurchToolsNews(async (url, options) => {
  requests++;
  assert.equal(url, "https://blog.church.tools/feed/");
  assert.equal(options.redirect, "error");
  assert.ok(options.signal instanceof AbortSignal);
  if (requests > 1) throw new Error("Offline");
  return new Response(feed);
}, () => clock);
const expected = Array.from({ length: 5 }, (_, i) => ({ title: "News & notes", url: base + i }));
assert.deepEqual(await Promise.all([read(), read()]), [expected, expected]);
assert.deepEqual(await read(), expected);
assert.equal(requests, 1);
clock = 16 * 60_000;
assert.deepEqual(await read(), expected);
assert.deepEqual(await read(), expected);
assert.equal(requests, 2);
clock = 86_400_000;
assert.equal(await read(), undefined);
assert.equal(await createChurchToolsNews(async () => new Response(feed + "x".repeat(1024 * 1024)))(), undefined);
assert.equal(await createChurchToolsNews(async () => new Response(feed, { status: 503 }))(), undefined);
console.log("ChurchTools news checks passed");

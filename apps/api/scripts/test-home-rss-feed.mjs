import assert from "node:assert/strict";
import { Resolver } from "node:dns/promises";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import { validFeedUrl, parseHomeFeed, readHomeFeed, publicFeedAddress } from "../src/modules/notifications/home-rss-feed.ts";

const source = "https://news.example.org/feed";
for (const input of ["http://example.org","https://private.local","https://127.1","https://[::1]","https://user@site.org","https://site.org:8000","https://localhost"]) assert.equal(validFeedUrl(input),false);
for (const ip of ["0.0.0.0","169.254.169.254","192.168.1.1","10.0.0.1","172.25.1.1","127.0.0.1","100.100.100.100","192.0.2.1","224.0.0.1","::1"]) assert.equal(publicFeedAddress(ip),false);
const xml = "<rss><channel><item><title><![CDATA[News]]></title><link>/news</link></item><item><title>Ignore</title><link>javascript:void(0)</link></item></channel></rss>";
const news = [{title:"News",url:"https://news.example.org/news"}];
assert.deepEqual(parseHomeFeed(xml,source),news);
assert.deepEqual(parseHomeFeed('<feed><entry><title>A &amp; B</title><link rel="self" href="/ignored"/><link href="/post"/></entry></feed>',source),[{title:"A & B",url:"https://news.example.org/post"}]);
assert.throws(()=>parseHomeFeed("<!DOCTYPE rss>"+xml,source));
const originalGet = https.get, originalResolve = Resolver.prototype.resolve4;
try {
  let calls=0, mixed=true;
  Resolver.prototype.resolve4 = async () => mixed ? ["8.8.8.8","127.0.0.1"] : ["8.8.8.8"];
  https.get = (options, callback) => {
    calls++;
    assert.equal(options.hostname,"8.8.8.8");
    assert.equal(options.servername,"news.example.org");
    assert.equal(options.headers.host,options.servername);
    const res = Readable.from([options.path==="/large" ? Buffer.alloc(1048577) : Buffer.from(xml)]);
    res.statusCode=options.path==="/redirect" ? 302 : 200;
    res.headers={};
    callback(res);
    return res;
  };
  syncBuiltinESMExports();
  await assert.rejects(readHomeFeed(source+"/mixed"), /address/);
  assert.equal(calls,0);
  mixed=false;
  assert.deepEqual(await Promise.all([readHomeFeed(source),readHomeFeed(source)]),[news,news]);
  assert.equal(calls,1);
  await assert.rejects(readHomeFeed("https://news.example.org/redirect"), /unavailable/);
  await assert.rejects(readHomeFeed("https://news.example.org/large"), /too large/);
  assert.equal(calls,3);
} finally {
  https.get=originalGet;
  Resolver.prototype.resolve4=originalResolve;
  syncBuiltinESMExports();
}
console.log("Home RSS and Atom checks passed");

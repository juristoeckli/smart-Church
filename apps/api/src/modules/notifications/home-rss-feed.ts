import { Resolver } from "node:dns/promises";
import { get } from "node:https";
import { BlockList, isIPv4 } from "node:net";
import { SaxesParser } from "saxes";

type Article = { title: string; url: string };
const blocked = new BlockList();
for (const network of [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16",
  "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3", "168.63.129.16/32",
]) {
  const [address, bits] = network.split("/");
  blocked.addSubnet(address, Number(bits));
}

export function validFeedUrl(value: string): boolean {
  if (typeof value !== "string" || value.length > 2048 || !/^https:\/\//i.test(value)
      || /[\s\\#\x00-\x1f]/.test(value) || value.split("/")[2].includes("@")) return false;
  try {
    const { hostname, port, username, password } = new URL(value);
    return !port && !username && !password && !isIPv4(hostname)
      && /^(?:[a-z0-9-]{1,63}\.)+[a-z][a-z0-9-]{1,62}$/.test(hostname)
      && !/\.(localhost|local|internal|home|lan|arpa)$/.test(hostname);
  } catch { return false; }
}

export function parseHomeFeed(xml: string, source: string): Article[] {
  const parser = new SaxesParser();
  const stack: string[] = [];
  const items: Article[] = [];
  let entry = 0, title = "", link = "";
  parser.on("doctype", () => { throw new Error("Unsupported feed document type"); });
  parser.on("opentag", tag => {
    const name = tag.name.split(":").pop()!;
    stack.push(name);
    if (stack.length > 64) throw new Error("Feed too deeply nested");
    if (!entry && (name === "item" || name === "entry")) {
      entry = stack.length;
      title = link = "";
    } else if (entry && stack.length === entry + 1 && name === "link" && tag.attributes.href &&
      (!tag.attributes.rel || tag.attributes.rel === "alternate")) link = tag.attributes.href;
  });
  function append(value: string) {
    if (!entry || stack.length !== entry + 1) return;
    if (stack[entry] === "title" && title.length <= 300) title += value;
    if (stack[entry] === "link" && link.length <= 2048) link += value;
  }
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", () => {
    if (stack.length === entry) {
      entry = 0;
      title = title.trim().replace(/\s+/g, " ");
      link = link.trim();
      if (items.length < 5 && title && title.length <= 300 && !/[<>]/.test(title) && link && link.length <= 2048) {
        try {
          const url = new URL(link, source).href;
          if (validFeedUrl(url) && !items.some(item => item.url === url)) items.push({ title, url });
        } catch { /* Ignore malformed article links. */ }
      }
    }
    stack.pop();
  });
  parser.write(xml).close();
  if (!items.length) throw new Error("No usable feed articles");
  return items;
}

export function publicFeedAddress(address: string) {
  return isIPv4(address) && !blocked.check(address);
}

async function download(source: string) {
  const url = new URL(source);
  // Only connect to a vetted A record. Preserve TLS identity and never re-resolve or follow redirects.
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  const addresses = await resolver.resolve4(url.hostname + ".");
  if (!addresses.length || !addresses.every(publicFeedAddress)) throw new Error("Unsupported feed address");
  const signal = AbortSignal.timeout(6000);
  const body = await new Promise<string>((resolve, reject) => {
    get({
      hostname: addresses[0], servername: url.hostname, path: url.pathname + url.search,
      headers: { host: url.hostname, "accept-encoding": "identity" }, agent: false, signal,
    }, response => {
      const limit = 1024 * 1024;
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("error", reject);
      if (response.statusCode !== 200 || Number(response.headers["content-length"]) > limit) {
        reject(new Error("Feed unavailable"));
        response.destroy();
        return;
      }
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > limit) response.destroy(new Error("Feed too large"));
        else chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    }).on("error", reject);
  });
  return parseHomeFeed(body, source);
}

const cache = new Map<string, { expires: number; articles: Promise<Article[]> }>();
export async function readHomeFeed(url: string): Promise<Article[]> {
  if (!validFeedUrl(url)) throw new Error("Expected a public HTTPS feed");
  const hit = cache.get(url);
  if (hit && hit.expires > Date.now()) return hit.articles;
  cache.delete(url);
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  const record = { expires: Date.now() + 900_000, articles: download(url) };
  cache.set(url, record);
  record.articles.catch(() => { record.expires = Date.now() + 60_000; });
  return record.articles;
}

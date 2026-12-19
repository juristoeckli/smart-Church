const origin = "https://blog.church.tools";
const maxBytes = 1024 * 1024;
type Article = { title: string; url: string };

function plainText(value: string) {
  const text = value.trim();
  if (text.startsWith("<![CDATA[") && text.endsWith("]]>")) return text.slice(9, -3).trim();
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  return text.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});/g, (_, key: string) => {
    if (!key.startsWith("#")) return entities[key];
    const code = key.startsWith("#x") ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

// Read only the fixed WordPress RSS title/link pair. Never evaluate XML or forward post bodies.
function articles(xml: string) {
  const result: Article[] = [];
  for (const block of xml.split("<item>").slice(1)) {
    const pair = /^\s*<title>([\s\S]{1,2048}?)<\/title>\s*<link>([\s\S]{1,4096}?)<\/link>/.exec(block);
    if (!pair) continue;
    const title = plainText(pair[1]).replace(/\s+/g, " ").trim();
    if (!title || title.length > 300 || /[<>]/.test(title)) continue;
    try {
      const link = new URL(plainText(pair[2]));
      if (link.origin !== origin || link.username || link.password || !link.pathname.startsWith("/blog/")) continue;
      const url = origin + link.pathname;
      if (!result.some(article => article.url === url)) result.push({ title, url });
      if (result.length === 5) break;
    } catch { continue; }
  }
  if (!result.length) throw new Error("No usable ChurchTools articles");
  return result;
}

async function download(request: typeof fetch) {
  const response = await request(origin + "/feed/", { redirect: "error", signal: AbortSignal.timeout(6000) });
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error("ChurchTools feed unavailable");
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("ChurchTools feed too large");
    }
    chunks.push(Buffer.from(value));
  }
  return articles(Buffer.concat(chunks).toString("utf8"));
}

export function createChurchToolsNews(request = fetch, now = Date.now) {
  let cache: Article[] | undefined;
  let fetched = 0;
  let retry = 0;
  let pending: Promise<Article[] | undefined> | undefined;
  return async function read() {
    if (now() < retry) return cache;
    pending ??= download(request).then(items => {
      fetched = now();
      retry = fetched + 15 * 60_000;
      return cache = items;
    }).catch(() => {
      retry = now() + 60_000;
      if (now() - fetched >= 86_400_000) cache = undefined;
      return cache;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}

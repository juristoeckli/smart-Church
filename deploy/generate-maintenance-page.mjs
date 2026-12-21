// Run from apps/api with node --import tsx ../../deploy/generate-maintenance-page.mjs.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { AuthBackdrop } from "../apps/web/src/AuthBackdrop.tsx";

const webRequire = createRequire(new URL("../apps/web/package.json", import.meta.url));
const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { createElement } = webRequire("react");
const { renderToStaticMarkup } = webRequire("react-dom/server");
const read = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const css = read("../apps/web/src/auth.css").match(/\/\* BEGIN AUTH BACKDROP \*\/\n([\s\S]*?)\n\/\* END AUTH BACKDROP \*\//)?.[1];
if (!css) throw new Error("Missing shared login backdrop styles");

const image = execFileSync(apiRequire("ffmpeg-static"), [
  "-hide_banner", "-loglevel", "error", "-i",
  fileURLToPath(new URL("../apps/web/public/auth-cartoon-bible-flat.png", import.meta.url)),
  "-vf", "scale=520:520:force_original_aspect_ratio=decrease", "-frames:v", "1",
  "-c:v", "libwebp", "-quality", "82", "-compression_level", "6", "-f", "webp", "pipe:1",
], { maxBuffer: 2 * 1024 * 1024, windowsHide: true });

const html = read("./maintenance-page.template.html")
  .replace("{{LOGIN_BACKDROP_CSS}}", () => css)
  .replace("{{BIBLE_IMAGE}}", () => `data:image/webp;base64,${image.toString("base64")}`)
  .replace("{{LOGIN_BACKDROP_MARKUP}}", () => renderToStaticMarkup(createElement(AuthBackdrop, { language: "de", bookAsBackground: true })))
  .trimEnd();

const begin = "# BEGIN GENERATED MAINTENANCE RESPONSE";
const end = "# END GENERATED MAINTENANCE RESPONSE";
const generated = `${begin}\n(maintenance_response) {\n\theader Content-Type "text/html; charset=utf-8"\n\theader Cache-Control "no-store"\n\theader Retry-After "60"\n\trespond <<HTML\n${html}\nHTML 503\n}\n${end}`;

for (const filename of ["Caddyfile", "Caddyfile.self-signed", "Caddyfile.website-domains"]) {
  const original = read(`./${filename}`);
  let updated;
  if (original.includes(begin)) {
    updated = original.replace(new RegExp(`${begin}[\\s\\S]*?${end}`), () => generated);
  } else {
    const previous = /^([ \t]+)header Content-Type "text\/html; charset=utf-8"\n\1header Cache-Control "no-store"\n\1header Retry-After "60"\n\1respond <<HTML\n[\s\S]*?\nHTML 503/gm;
    if ([...original.matchAll(previous)].length !== 3) throw new Error(`Unexpected maintenance configuration in ${filename}`);
    updated = original.replace(previous, "$1import maintenance_response").replace("(maintenance_page) {", () => `${generated}\n\n(maintenance_page) {`);
  }
  if (updated === original) continue;
  if (process.argv.includes("--check")) throw new Error(`${filename} needs to be regenerated`);
  writeFileSync(new URL(`./${filename}`, import.meta.url), updated);
}
console.log(`Maintenance page generated (${Buffer.byteLength(html)} bytes).`);

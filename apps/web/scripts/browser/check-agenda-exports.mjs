// From apps/web run node scripts/browser/check-agenda-exports.mjs with CHROME_PATH set if needed.
import { build } from "vite";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const browser = process.env.CHROME_PATH || (process.platform === "win32"
  ? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe" : "google-chrome");
for (const [entry, expected] of [
  ["insert-template-items.jsx", "template insertion"],
  ["agenda-exports.jsx", "agenda exports"],
  ["staffing-comparison.jsx", "staffing comparison"],
  ["staff-mail-dates.jsx", "staff mail dates"],
  ["event-facts.jsx", "event facts"],
  ["roster-overlap.jsx", "roster overlaps"],
  ["marked-availability.jsx", "marked availability"],
  ["template-arrangement.jsx", "template arrangement"],
  ["template-role-import.jsx", "template role import"],
]) await checkFixture(entry, expected);

async function checkFixture(entry, expected) {
  const result = await build({
    configFile: false, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    build: { write: false, lib: { entry: join(import.meta.dirname, entry), name: "AgendaFixture", formats: ["iife"] } },
  });
  const code = (Array.isArray(result) ? result[0] : result).output.find(chunk => chunk.isEntry).code;
  const dir = mkdtempSync(join(tmpdir(), "smart-church-agenda-"));
  try {
    const page = join(dir, "index.html");
    writeFileSync(join(dir, "bundle.js"), code);
    writeFileSync(page, '<meta charset="utf-8"><body><div id="root"></div><script>window.onerror=message=>document.body.append(message)</script><script src="bundle.js"></script></body>');
    const dom = execFileSync(browser, ["--headless", "--no-first-run", "--user-data-dir=" + join(dir, "profile"),
      entry === "agenda-exports.jsx" ? "--virtual-time-budget=18000" : "--virtual-time-budget=6000", "--dump-dom", pathToFileURL(page).href],
      { encoding: "utf8", windowsHide: true, timeout: 30000 });
    if (!dom.includes("<body>PASS " + expected + "</body>")) throw new Error(dom.slice(-500));
    console.log("PASS " + expected);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

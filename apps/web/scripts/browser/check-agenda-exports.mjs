// From apps/web run node scripts/browser/check-agenda-exports.mjs with CHROME_PATH set if needed.
import { build } from "vite";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const runBrowser = promisify(execFile);

const browser = process.env.CHROME_PATH || (process.platform === "win32"
  ? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe" : "google-chrome");
const fixtures = [
  ["report-duty-links.jsx", "report duty links"],
  ["event-attachments.jsx", "event attachments"],
  ["team-absence-summary.jsx", "team absence summary"],
  ["home-duty-swaps.jsx", "home duty swaps"],
  ["calendar-service-team.jsx", "calendar service team"],
  ["insert-template-items.jsx", "template insertion"],
  ["agenda-exports.jsx", "agenda exports"],
  ["agenda-role-copy.jsx", "agenda role copy"],
  ["staffing-comparison.jsx", "staffing comparison"],
  ["imported-service-dialog.jsx", "imported service dialog"],
  ["service-recurrence.jsx", "service recurrence"],
  ["series-staffing.jsx", "series staffing"],
  ["schedule-startup.jsx", "schedule startup"],
  ["personal-duty-month.jsx", "personal duty month"],
  ["staff-mail-dates.jsx", "staff mail dates"],
  ["event-facts.jsx", "event facts"],
  ["workload-peak.jsx", "workload peak"],
  ["roster-overlap.jsx", "roster overlaps"],
  ["marked-availability.jsx", "marked availability"],
  ["roster-qualifications.jsx", "roster qualifications"],
  ["template-arrangement.jsx", "template arrangement"],
  ["template-role-import.jsx", "template role import"],
  ["video-youtube-errors.jsx", "YouTube scheduling error dialogs"],
  ["video-youtube-studio.jsx", "YouTube Studio copy link and live chat"],
  ["video-routing-timeline.jsx", "Videohub routing baseline filtering"],
  ["video-routing-presets.jsx", "Videohub routing preset review"],
  ["churchtools-resource-bookings.jsx", "ChurchTools resource bookings"],
  ["localized-core-navigation.jsx", "localized core navigation"],
];
const selectedFixtures = process.argv[2] ? fixtures.filter(([entry]) => entry === process.argv[2]) : fixtures;
if (!selectedFixtures.length) throw new Error(`Unknown browser fixture: ${process.argv[2]}`);
for (const [entry, expected] of selectedFixtures) await checkFixture(entry, expected);

async function checkFixture(entry, expected) {
  const result = await build({
    configFile: false, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    build: { write: false, lib: { entry: join(import.meta.dirname, entry), name: "AgendaFixture", formats: ["es"] } },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  const main = output.find(chunk => chunk.isEntry);
  const modules = new Map(output.filter(chunk => chunk.type === "chunk").map(chunk => ["/" + chunk.fileName, chunk.code]));
  const server = createServer((request, response) => {
    if (request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(`<body><div id="root"></div><script>window.onerror=message=>document.body.append(message)</script><script type="module" src="/${main.fileName}"></script></body>`);
    } else if (modules.has(request.url)) {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      response.end(modules.get(request.url));
    } else response.writeHead(404).end();
  });
  const dir = mkdtempSync(join(tmpdir(), "smart-church-agenda-"));
  try {
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const { stdout: dom } = await runBrowser(browser, ["--headless", "--no-first-run", "--user-data-dir=" + join(dir, "profile"),
      ["agenda-exports.jsx", "staff-mail-dates.jsx"].includes(entry) ? "--virtual-time-budget=45000" :
      ["calendar-service-team.jsx", "staffing-comparison.jsx", "workload-peak.jsx", "imported-service-dialog.jsx", "marked-availability.jsx", "roster-overlap.jsx", "roster-qualifications.jsx", "personal-duty-month.jsx"].includes(entry) ? "--virtual-time-budget=18000" : "--virtual-time-budget=6000", "--dump-dom", "http://127.0.0.1:" + server.address().port + "/"],
      { encoding: "utf8", windowsHide: true, timeout: 30000 });
    if (!dom.includes("<body>PASS " + expected + "</body>")) throw new Error(`${entry} did not report PASS. Final page output: ${dom.slice(-500)}`);
    console.log("PASS " + expected);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

// Verifies a real browser reloads the hash-based workspace and receives the maintenance page.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const chrome = process.env.CHROME_PATH || (process.platform === "win32"
  ? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe" : "google-chrome");
const maintenanceModule = stripTypeScriptTypes(readFileSync(new URL("../../src/maintenance.ts", import.meta.url), "utf8"));
const proxyConfig = readFileSync(new URL("../../../../deploy/Caddyfile", import.meta.url), "utf8");
const page = proxyConfig.match(/respond <<HTML\r?\n([\s\S]*?)\r?\nHTML 503/)?.[1];
assert.ok(page);
const layoutCheck = `<script>
  function verifyLayout() {
    const root = document.documentElement;
    const backdrop = document.querySelector('.auth-page').getBoundingClientRect();
    const card = document.querySelector('.card').getBoundingClientRect();
    const viewportHeight = root.clientHeight;
    const viewportWidth = root.clientWidth;
    const fillsViewport = backdrop.top === 0 && backdrop.left === 0 && backdrop.height >= viewportHeight && backdrop.width === viewportWidth;
    const fitsDocument = root.scrollHeight === viewportHeight && root.scrollWidth === viewportWidth;
    const centered = Math.abs(card.top + card.height / 2 - viewportHeight / 2) < 2 && Math.abs(card.left + card.width / 2 - viewportWidth / 2) < 2;
    if (root.dataset.layoutCheck !== 'failed') root.dataset.layoutCheck = fillsViewport && fitsDocument && centered ? 'passed' : 'failed';
    root.dataset.layoutDimensions = [viewportWidth, viewportHeight, root.scrollWidth, root.scrollHeight, backdrop.height, card.top + card.height / 2].join(',');
  }
  setTimeout(verifyLayout, 500);
  setTimeout(verifyLayout, 4000);
</script>`;

let maintenance = false;
let pageLoads = 0;
let availabilityChecks = 0;
let restored = false;
const testRecovery = process.argv.includes("--recover");
const server = createServer((request, response) => {
  if (request.url === "/maintenance.js") {
    response.writeHead(200, { "Content-Type": "text/javascript" }).end(maintenanceModule);
  } else if (request.url === "/api/video/status") {
    maintenance = true;
    response.writeHead(503, { "X-Smart-Church-Maintenance": "1", "Cache-Control": "no-store" }).end();
  } else if (request.url === "/") {
    if (request.method === "HEAD") {
      availabilityChecks++;
      if (!testRecovery || availabilityChecks === 1) {
        response.writeHead(503, { "X-Smart-Church-Maintenance": "1", "Cache-Control": "no-store" }).end();
      } else if (availabilityChecks === 2) {
        response.writeHead(503, { "Cache-Control": "no-store" }).end();
      } else {
        maintenance = false;
        restored = true;
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end();
      }
      return;
    }
    pageLoads++;
    if (maintenance) response.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(page.replace("</body>", `${layoutCheck}</body>`));
    else if (restored) response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end('<!doctype html><body><script>document.body.textContent = "Workspace restored " + location.hash;</script></body>');
    else response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(`<!doctype html><body><script type="module">import {installMaintenanceResponseHandler} from '/maintenance.js'; localStorage.setItem('smart-church-theme-preference', 'dark'); installMaintenanceResponseHandler(); await fetch('/api/video/status');</script>Workspace</body>`);
  } else response.writeHead(404).end();
});

const profile = mkdtempSync(join(tmpdir(), "smart-church-maintenance-browser-"));
try {
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { stdout } = await promisify(execFile)(chrome, ["--headless", "--no-first-run", `--user-data-dir=${profile}`,
    process.argv.includes("--portrait") ? "--window-size=1200,1700" : "--window-size=1440,900",
    testRecovery ? "--virtual-time-budget=25000" : "--virtual-time-budget=7000", "--dump-dom", `http://127.0.0.1:${server.address().port}/#video`],
  { windowsHide: true, encoding: "utf8", timeout: 30_000, maxBuffer: 2 * 1024 * 1024 });
  if (testRecovery) {
    assert.equal(pageLoads, 3, "Reload only when entering maintenance and once the original page is available");
    assert.equal(availabilityChecks, 3, "Wait through maintenance and ordinary service failures");
    assert.ok(stdout.includes("Workspace restored #video"));
    console.log("PASS maintenance client automatically returned to its original workspace");
  } else {
    assert.equal(pageLoads, 2, "A hash-based workspace must make a new document request");
    assert.ok(stdout.includes("Wartungsarbeiten"));
    assert.ok(stdout.includes('data-theme="dark"'));
    assert.ok(stdout.includes('class="auth-dove auth-dove-main"'));
    assert.ok(stdout.includes('data-layout-check="passed"'), `Maintenance layout: ${stdout.match(/data-layout-dimensions="[^"]*"/)?.[0] ?? "no measurements"}`);
    console.log("PASS existing hash-based client reloaded into animated dark maintenance page");
  }
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}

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

let maintenance = false;
let pageLoads = 0;
const server = createServer((request, response) => {
  if (request.url === "/maintenance.js") {
    response.writeHead(200, { "Content-Type": "text/javascript" }).end(maintenanceModule);
  } else if (request.url === "/api/video/status") {
    maintenance = true;
    response.writeHead(503, { "X-Smart-Church-Maintenance": "1", "Cache-Control": "no-store" }).end();
  } else if (request.url === "/") {
    pageLoads++;
    if (maintenance) response.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(page);
    else response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(`<!doctype html><body><script type="module">import {installMaintenanceResponseHandler} from '/maintenance.js'; localStorage.setItem('smart-church-theme-preference', 'dark'); installMaintenanceResponseHandler(); await fetch('/api/video/status');</script>Workspace</body>`);
  } else response.writeHead(404).end();
});

const profile = mkdtempSync(join(tmpdir(), "smart-church-maintenance-browser-"));
try {
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { stdout } = await promisify(execFile)(chrome, ["--headless", "--no-first-run", `--user-data-dir=${profile}`,
    "--virtual-time-budget=5000", "--dump-dom", `http://127.0.0.1:${server.address().port}/#video`],
  { windowsHide: true, encoding: "utf8", timeout: 30_000, maxBuffer: 2 * 1024 * 1024 });
  assert.equal(pageLoads, 2, "A hash-based workspace must make a new document request");
  assert.ok(stdout.includes("Wartungsarbeiten"));
  assert.ok(stdout.includes('data-theme="dark"'));
  assert.ok(stdout.includes('class="auth-dove auth-dove-main"'));
  console.log("PASS existing hash-based client reloaded into animated dark maintenance page");
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}

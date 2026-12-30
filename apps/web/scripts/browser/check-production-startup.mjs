// Run from apps/web with node scripts/browser/check-production-startup.mjs.
import { build, preview } from "vite";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const chrome = process.env.CHROME_PATH || (process.platform === "win32"
  ? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe" : "google-chrome");
const output = await mkdtemp(join(tmpdir(), "smart-church-dist-"));
try {
  // Match the two separate Vite builds assembled by the Docker web target.
  delete process.env.SMART_CHURCH_BUILD_OPTIONAL_WEB_MODULE;
  delete process.env.SMART_CHURCH_BUILD_REACT_RUNTIME;
  await build({ logLevel: "error", build: { outDir: output } });
  process.env.SMART_CHURCH_BUILD_REACT_RUNTIME = "1";
  await build({ logLevel: "error", build: { outDir: join(output, "optional-modules/runtime") } });
  await checkStartup(output);
} finally {
  await rm(output, { recursive: true, force: true, maxRetries: 4 });
}

async function checkStartup(outDir) {
  const server = await preview({
    build: { outDir },
    configFile: false, preview: { host: "127.0.0.1", port: 0 },
    plugins: [{
      name: "signed-out-api",
      configurePreviewServer(server) {
        server.middlewares.use("/api", (_, res) => {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end("{}");
        });
      },
    }],
  });
  try {
    const origin = "http://127.0.0.1:" + server.httpServer.address().port;
    for (const path of ["/#services-events", "/check-in-camera.html"]) {
      const dir = await mkdtemp(join(tmpdir(), "smart-church-startup-"));
      try {
        const { stdout, stderr } = await promisify(execFile)(chrome, [
          "--headless", "--enable-logging=stderr", "--no-first-run", "--user-data-dir=" + dir, "--virtual-time-budget=8000",
          "--dump-dom", origin + path,
        ], { windowsHide: true, timeout: 30000 });
        const errors = stderr.split("\n").filter(line => line.includes("CONSOLE") && line.includes("Uncaught"));
        assert.deepEqual(errors, [], "Startup errors at " + path + ": " + errors.join("\n"));
        if (path === "/check-in-camera.html") {
          assert.match(stdout, /Open the scanner from an active group meeting in Check-in\./);
          assert.match(stdout, /<input id="photo"[^>]*disabled/);
        } else {
          assert.match(stdout, /<input[^>]*type="password"/);
          assert.doesNotMatch(stdout, /data-attendance-camera/);
        }
        console.log("PASS production startup", path);
      } finally {
        await rm(dir, { recursive: true, force: true, maxRetries: 4 });
      }
    }
  } finally {
    await server.close();
  }
}

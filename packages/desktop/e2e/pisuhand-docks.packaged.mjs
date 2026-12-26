// Fork check (pisuhand): drives the packaged desktop app the way a person uses the docks, so a
// release cannot ship a dock that opens 1px wide, will not resize, or cannot be unpinned.
//
//   node e2e/pisuhand-docks.packaged.mjs [release/linux-unpacked]   (Linux, needs xvfb-run)
//
// Unit tests and typecheck missed every dock bug so far; each one showed only in the real app.
// Add a step here for every dock or sidebar behaviour that a person relies on.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

const appDir = path.resolve(process.argv[2] ?? "release/linux-unpacked");
const CDP_PORT = 9300 + Math.floor(Math.random() * 400);
const DAEMON_PORT = 47000 + Math.floor(Math.random() * 900);
const home = fs.mkdtempSync(path.join(os.tmpdir(), "pisuhand-docks-"));
fs.mkdirSync(path.join(home, ".paseo"));
fs.mkdirSync(path.join(home, "ud"));
fs.writeFileSync(
  path.join(home, ".paseo", "config.json"),
  JSON.stringify({
    version: 1,
    daemon: {
      listen: `127.0.0.1:${DAEMON_PORT}`,
      relay: { enabled: false },
      mcp: { enabled: false, injectIntoAgents: false },
    },
  }),
);

const app = spawn("xvfb-run", ["-a", "-s", "-screen 0 1600x1000x24", path.join(appDir, "Paseo")], {
  env: {
    ...process.env,
    HOME: home,
    PASEO_HOME: path.join(home, ".paseo"),
    PASEO_LISTEN: `127.0.0.1:${DAEMON_PORT}`,
    PASEO_ELECTRON_USER_DATA_DIR: path.join(home, "ud"),
    PASEO_ELECTRON_FLAGS: `--remote-debugging-address=127.0.0.1 --remote-debugging-port=${CDP_PORT}`,
  },
  stdio: "ignore",
  detached: true,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const steps = [];
function check(name, ok, detail) {
  steps.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`,
  );
  if (!ok) throw new Error(`dock check failed: ${name}`);
}

async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
      for (let j = 0; j < 30; j++) {
        const page = browser
          .contexts()
          .flatMap((c) => c.pages())
          .find((p) => !p.url().startsWith("devtools"));
        if (page) return { browser, page };
        await sleep(1000);
      }
    } catch {
      await sleep(1000);
    }
  }
  throw new Error("the app did not open a debuggable window");
}

async function run() {
  const { browser, page } = await connect();
  try {
    await page.getByText("Skip setup").click({ timeout: 60_000 });
    await page.waitForTimeout(2500);
    const box = (id) =>
      page.evaluate((testId) => {
        const node = document.querySelector(`[data-testid="${testId}"]`);
        if (!node) return null;
        const r = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          shown: style.display !== "none" && r.width > 0,
        };
      }, id);
    const dockWidth = async () => (await box("dock-left-resize-handle"))?.x;

    // 1. The sidebar opens at a usable width.
    if (!(await box("dock-left"))) {
      await page.mouse.click(18, 17);
      await page.waitForTimeout(1500);
    }
    const handle = await box("dock-left-resize-handle");
    check("sidebar opens wide", handle !== null && handle.x + handle.w > 150, handle);

    // 2. Dragging its edge resizes it, also when grabbed just outside the edge.
    for (const [offset, target] of [
      [-3, 520],
      [4, 440],
    ]) {
      const now = await box("dock-left-resize-handle");
      await page.mouse.move(now.x + now.w + offset, 500);
      await page.mouse.down();
      await page.mouse.move(target, 500, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(500);
    }
    const resized = await box("dock-left-resize-handle");
    check(
      "edge drag resizes (grab inside and 4px outside)",
      Math.abs(resized.x + resized.w - 440) < 12,
      resized,
    );

    // 3. Auto-hide: hides when the pointer is away, shows from the window edge.
    await page.click('[data-testid="dock-left-auto-hide"]');
    await page.mouse.move(1000, 500);
    await page.waitForTimeout(900);
    check("auto-hide hides the dock", !(await box("dock-left-overlay"))?.shown);
    await page.mouse.move(2, 500);
    await page.waitForTimeout(300);
    check("window edge reveals the dock", (await box("dock-left-overlay"))?.shown === true);

    // 4. Everything in the floating dock is no-drag: it floats over the titlebar drag region, and a
    //    drag pixel there swallows pointer events (the dock closed before the pin could be reached).
    const regions = await page.evaluate(() => {
      const overlay = document.querySelector('[data-testid="dock-left-overlay"]');
      const pin = document.querySelector('[data-testid="dock-left-auto-hide"]');
      const region = (n) => getComputedStyle(n).getPropertyValue("-webkit-app-region");
      return {
        overlay: region(overlay),
        pin: region(pin),
        strip: region(document.querySelector('[data-testid="dock-left-reveal"]')),
      };
    });
    check(
      "floating dock is not a window drag area",
      regions.overlay === "no-drag" && regions.strip === "no-drag",
      regions,
    );

    // 5. The pin can be reached and clicked: walk there slowly, then dock it again.
    const pin = await box("dock-left-auto-hide");
    const [px, py] = [pin.x + pin.w / 2, pin.y + pin.h / 2];
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(2 + ((px - 2) * i) / 12, 500 + ((py - 500) * i) / 12);
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(600);
    check(
      "dock stays open on the way to the pin",
      (await box("dock-left-overlay"))?.shown === true,
    );
    await page.mouse.click(px, py);
    await page.waitForTimeout(800);
    check("pin docks it again", !(await box("dock-left-overlay")) && (await dockWidth()) > 150);

    // 6. Brief excursions just past the edge do not close it.
    await page.click('[data-testid="dock-left-auto-hide"]');
    await page.mouse.move(2, 500);
    await page.waitForTimeout(300);
    const open = await box("dock-left-overlay");
    await page.mouse.move(open.x + open.w + 10, 500);
    await page.waitForTimeout(900);
    check("10px past the edge keeps it open", (await box("dock-left-overlay"))?.shown === true);
    await page.mouse.move(open.x + open.w + 200, 500);
    await page.waitForTimeout(900);
    check("far away hides it", !(await box("dock-left-overlay"))?.shown);
  } catch (error) {
    await page.screenshot({ path: path.join(home, "failure.png") }).catch(() => {});
    console.error(`screenshot: ${path.join(home, "failure.png")}`);
    throw error;
  } finally {
    await browser.close().catch(() => {});
  }
}

let failed = false;
try {
  await run();
  console.log(`DOCKS OK (${steps.length} checks)`);
} catch (error) {
  failed = true;
  console.error(String(error?.stack ?? error));
} finally {
  try {
    process.kill(-app.pid, "SIGTERM");
  } catch {}
  await sleep(1500);
  try {
    process.kill(-app.pid, "SIGKILL");
  } catch {}
  if (!failed) fs.rmSync(home, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);

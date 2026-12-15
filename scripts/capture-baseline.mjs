#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO_DIR = fileURLToPath(new URL("../", import.meta.url));
const SAMPLE_DB = "/tmp/milah-sample-profile/milah-mock-db.json";
const OUT_DIR = join(REPO_DIR, "docs/milah/screenshots/baseline");
const PORT = 1429;
const CDP_PORT = 9229;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`JS error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }
  async setViewport(width, height) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await sleep(350);
  }
  async shot(filename) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(OUT_DIR, filename), Buffer.from(data, "base64"));
    console.log("captured:", filename);
  }
  close() {
    this.ws.close();
  }
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const sampleJson = readFileSync(SAMPLE_DB, "utf8");
  const chromeProfile = "/tmp/milah-cdp-profile";
  rmSync(chromeProfile, { recursive: true, force: true });

  const vite = spawn("npm", ["run", "dev"], { cwd: REPO_DIR, stdio: "ignore" });
  let chrome;
  let cdp;
  try {
    await waitForHttp(`http://127.0.0.1:${PORT}/`);
    chrome = spawn(
      CHROME,
      [
        "--headless=new",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${chromeProfile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-gpu",
        `http://127.0.0.1:${PORT}/`,
      ],
      { stdio: "ignore" },
    );
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const page = targets.find((t) => t.type === "page") ?? targets[0];
    cdp = new CDPClient(page.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.setViewport(1440, 900);

    // Seed synthetic sample data into localStorage and reload
    await cdp.eval(`
      localStorage.clear();
      localStorage.setItem("milah-mock-db", ${JSON.stringify(sampleJson)});
      location.reload();
    `);
    await sleep(1400);

    // 1. Library (1440x900 & 980x640)
    await cdp.shot("library-1440x900.png");
    await cdp.setViewport(980, 640);
    await cdp.shot("library-980x640.png");
    await cdp.setViewport(1440, 900);

    // 2. Reader (French book chapter, with contextual panel open & without)
    await cdp.eval(`document.querySelector(".shelf-open, .lesson-card .lesson-hit")?.click()`);
    await sleep(900);
    const wordPos = await cdp.eval(`(() => {
      const el = document.querySelectorAll(".page .w")[4] || document.querySelector(".page .w");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (wordPos) {
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: wordPos.x, y: wordPos.y, button: "left", clickCount: 1 });
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: wordPos.x, y: wordPos.y, button: "left", clickCount: 1 });
    }
    await sleep(700);
    await cdp.shot("reader-panel-open-1440x900.png");
    // Close selection via real Escape key to show reader without contextual word panel
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(450);
    await cdp.shot("reader-panel-closed-1440x900.png");
    await cdp.setViewport(980, 640);
    await cdp.shot("reader-980x640.png");
    await cdp.setViewport(1440, 900);

    // 3. Switch to Hebrew and open RTL Reader
    await cdp.eval(`document.querySelector(".lang-button")?.click()`);
    await sleep(300);
    await cdp.eval(`
      Array.from(document.querySelectorAll(".menu-item")).find(el => el.textContent.includes("Hebrew"))?.click();
    `);
    await sleep(800);
    await cdp.shot("library-hebrew-1440x900.png");
    await cdp.eval(`document.querySelector(".shelf-open, .lesson-card .lesson-hit")?.click()`);
    await sleep(900);
    const hePos = await cdp.eval(`(() => {
      const el = document.querySelectorAll(".page .w")[1] || document.querySelector(".page .w");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (hePos) {
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: hePos.x, y: hePos.y, button: "left", clickCount: 1 });
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: hePos.x, y: hePos.y, button: "left", clickCount: 1 });
    }
    await sleep(600);
    await cdp.shot("reader-hebrew-rtl-1440x900.png");

    // 4. Training
    await cdp.eval(`
      Array.from(document.querySelectorAll("nav.nav .nav-item")).find(el => el.textContent.includes("Training"))?.click();
    `);
    await sleep(800);
    await cdp.shot("training-1440x900.png");

    // 5. Progress
    await cdp.eval(`
      Array.from(document.querySelectorAll("nav.nav .nav-item")).find(el => el.textContent.includes("Progress"))?.click();
    `);
    await sleep(900);
    await cdp.shot("progress-1440x900.png");

    // 6. Settings
    await cdp.eval(`
      Array.from(document.querySelectorAll("nav.nav .nav-item")).find(el => el.textContent.includes("Settings"))?.click();
    `);
    await sleep(800);
    await cdp.shot("settings-1440x900.png");

    // 7. Import sheet
    await cdp.eval(`document.querySelector("[data-tour='import']")?.click()`);
    await sleep(600);
    await cdp.shot("import-1440x900.png");
  } finally {
    cdp?.close();
    chrome?.kill("SIGTERM");
    vite.kill("SIGTERM");
    await sleep(300);
    try { rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

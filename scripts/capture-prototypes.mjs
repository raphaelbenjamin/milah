#!/usr/bin/env node
/**
 * Captures all 3 Phase 3 Liquid Glass prototype directions across Light, Dark,
 * 980x640 compact, Reader + Word Lookup, and Hebrew RTL while asserting 0 console/page errors.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_DIR = fileURLToPath(new URL("..", import.meta.url));
const SAMPLE_DB = "/tmp/milah-sample-profile/milah-mock-db.json";
const OUT_DIR = resolve(REPO_DIR, "docs/milah/screenshots/prototypes");
const PORT = 1429;
const CDP_PORT = 9233;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function isHttpUp(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isHttpUp(url)) return;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CDPClient {
  constructor(wsUrl, errors) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.errors = errors;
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
      } else if (msg.method === "Runtime.exceptionThrown") {
        this.errors.push(`Runtime.exceptionThrown: ${JSON.stringify(msg.params?.exceptionDetails?.text || msg.params)}`);
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        this.errors.push(`console.error: ${(msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ")}`);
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
    await sleep(300);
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

const VARIANTS = [
  { id: 1, slug: "editorial" },
  { id: 2, slug: "workbench" },
  { id: 3, slug: "immersive" },
];

async function main() {
  if (!existsSync(SAMPLE_DB)) {
    execFileSync(process.execPath, [join(REPO_DIR, "scripts", "create-sample-data.mjs")], { stdio: "inherit" });
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const sampleJson = readFileSync(SAMPLE_DB, "utf8");
  const chromeProfile = "/tmp/milah-cdp-proto-profile";
  rmSync(chromeProfile, { recursive: true, force: true });

  const devUrl = `http://127.0.0.1:${PORT}/`;
  const alreadyRunning = await isHttpUp(devUrl);
  const vite = alreadyRunning ? null : spawn("npm", ["run", "dev"], { cwd: REPO_DIR, stdio: "ignore" });
  let chrome;
  let cdp;
  const errors = [];

  try {
    if (!alreadyRunning) await waitForHttp(devUrl);
    else console.log(`Reusing running dev server at ${devUrl}`);

    chrome = spawn(
      CHROME,
      [
        "--headless=new",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${chromeProfile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-gpu",
        `http://127.0.0.1:${PORT}/?proto=1&v=1`,
      ],
      { stdio: "ignore" },
    );
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const page = targets.find((t) => t.type === "page") ?? targets[0];
    cdp = new CDPClient(page.webSocketDebuggerUrl, errors);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.setViewport(1440, 900);

    await cdp.eval(`
      localStorage.clear();
      localStorage.setItem("milah-mock-db", ${JSON.stringify(sampleJson)});
      location.href = "http://127.0.0.1:${PORT}/?proto=1&v=1";
    `);
    await sleep(1400);

    const waitReady = async () => {
      for (let i = 0; i < 30; i++) {
        const ok = await cdp.eval(`Boolean(window.__proto?.getData()?.ready && !window.__proto?.getData()?.loading)`);
        if (ok) break;
        await sleep(150);
      }
      await sleep(300);
    };

    for (const v of VARIANTS) {
      await cdp.eval(`window.__proto.setVariant(${v.id})`);
      await sleep(250);

      // 1. Library Light 1440x900
      await cdp.eval(`(async () => {
        const d = window.__proto.getData();
        if (d.appearance !== "light") await d.toggleAppearance();
        await d.switchLang("fr");
        d.setScreen("library");
      })()`);
      await waitReady();
      await cdp.setViewport(1440, 900);
      await cdp.shot(`${v.slug}-library-light-1440x900.png`);

      // 2. Compact 980x640
      await cdp.setViewport(980, 640);
      await cdp.shot(`${v.slug}-compact-980x640.png`);
      await cdp.setViewport(1440, 900);

      // 3. Library Dark 1440x900
      await cdp.eval(`(async () => {
        const d = window.__proto.getData();
        if (d.appearance !== "dark") await d.toggleAppearance();
      })()`);
      await sleep(350);
      await cdp.shot(`${v.slug}-library-dark-1440x900.png`);

      // Switch back to Light + Reader + Click Word Token
      await cdp.eval(`(async () => {
        const d = window.__proto.getData();
        if (d.appearance !== "light") await d.toggleAppearance();
        const lessons = d.lessons;
        if (lessons[0]) await d.openLesson(lessons[0].id);
      })()`);
      await waitReady();
      await sleep(350);

      await cdp.eval(`(() => {
        const words = document.querySelectorAll(".proto-tok-word");
        const target = words[6] || words[0];
        target?.click();
      })()`);
      await sleep(450);
      await cdp.shot(`${v.slug}-reader-word-1440x900.png`);

      // 5. Hebrew RTL Reader + Click Word Token
      await cdp.eval(`(async () => {
        const d = window.__proto.getData();
        await d.switchLang("he");
      })()`);
      await waitReady();
      await cdp.eval(`(async () => {
        const d = window.__proto.getData();
        if (d.lessons[0]) await d.openLesson(d.lessons[0].id);
      })()`);
      await waitReady();
      await sleep(350);
      await cdp.eval(`(() => {
        const words = document.querySelectorAll(".proto-tok-word");
        const target = words[3] || words[0];
        target?.click();
      })()`);
      await sleep(450);
      await cdp.shot(`${v.slug}-reader-hebrew-rtl-1440x900.png`);
    }

    if (errors.length > 0) {
      throw new Error(`Console/Runtime errors captured:\n${errors.join("\n")}`);
    }
    console.log("ALL 15 PROTOTYPE CAPTURES PASSED WITH ZERO ERRORS.");
  } finally {
    try { cdp?.close(); } catch {}
    try { chrome?.kill("SIGKILL"); } catch {}
    try { vite?.kill("SIGTERM"); } catch {}
    await sleep(250);
    try { rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

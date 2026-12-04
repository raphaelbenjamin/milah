#!/usr/bin/env node
/**
 * Upgraded free CDP visual-diff harness for Milah.
 * Captures Light, Dark, 980x640 compact, Hebrew RTL, and all secondary views,
 * then builds a standalone zero-dependency <out>/compare.html diff viewer.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_DIR = fileURLToPath(new URL("..", import.meta.url));
const SAMPLE_DB = "/tmp/milah-sample-profile/milah-mock-db.json";
const PORT = 1429;
const CDP_PORT = 9231;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function arg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(`Milah Visual Diff Capture Harness

Usage:
  node scripts/capture-visuals.mjs [options]

Options:
  --out <dir>        Output directory (default: docs/milah/screenshots/latest)
  --baseline <dir>   Baseline directory for compare.html (default: docs/milah/screenshots/baseline)
  --update-baseline  Write captures directly to --baseline and skip compare.html
  --only <groups>    Comma-separated groups to capture: library,reader,secondary
  --skip-dark        Skip dark-theme captures
  --help, -h         Show this help message
`);
  process.exit(0);
}

const UPDATE_BASELINE = process.argv.includes("--update-baseline");
const BASELINE_DIR = resolve(REPO_DIR, arg("--baseline", "docs/milah/screenshots/baseline"));
const OUT_DIR = UPDATE_BASELINE ? BASELINE_DIR : resolve(REPO_DIR, arg("--out", "docs/milah/screenshots/latest"));
const ONLY_RAW = arg("--only", "");
const ONLY = ONLY_RAW ? new Set(ONLY_RAW.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) : null;
const SKIP_DARK = process.argv.includes("--skip-dark");
const wants = (group) => !ONLY || ONLY.has(group);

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
  async shot(filename, group, captured) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(OUT_DIR, filename), Buffer.from(data, "base64"));
    captured.push({ filename, group });
    console.log("captured:", filename);
  }
  close() {
    this.ws.close();
  }
}

function buildCompareHtml(captured) {
  const relBaseline = relative(OUT_DIR, BASELINE_DIR).replace(/\\/g, "/");
  const rows = captured.map((item) => ({
    filename: item.filename,
    group: item.group,
    hasBaseline: existsSync(join(BASELINE_DIR, item.filename)),
    baselineSrc: `${relBaseline}/${item.filename}`,
  }));

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Milah Visual Diff — ${new Date().toISOString().slice(0, 16)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0f1115; color: #f4f4f5; }
  header { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 20px; background: rgba(20, 22, 28, 0.94); backdrop-filter: blur(12px); border-bottom: 1px solid rgba(255,255,255,0.1); }
  .controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  button { height: 30px; padding: 0 12px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); color: #e4e4e7; cursor: pointer; font-size: 12px; }
  button.on { background: #3b82f6; border-color: #3b82f6; color: #fff; }
  main { padding: 20px; display: flex; flex-direction: column; gap: 24px; max-width: 1680px; margin: 0 auto; }
  .card { background: #171920; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 14px; }
  .card-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; font-size: 13px; }
  .badge { padding: 2px 8px; border-radius: 999px; font-size: 11px; background: rgba(255,255,255,0.08); color: #a1a1aa; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .pane { display: flex; flex-direction: column; gap: 6px; }
  .pane span { font-size: 11px; color: #a1a1aa; text-transform: uppercase; letter-spacing: 0.05em; }
  img { width: 100%; height: auto; border-radius: 8px; border: 1px solid rgba(255,255,255,0.1); display: block; background: #090a0d; }
  .onion { position: relative; max-width: 100%; }
  .onion .top { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .missing { display: grid; place-items: center; min-height: 220px; border-radius: 8px; border: 1px dashed rgba(255,255,255,0.16); color: #71717a; font-size: 12px; }
</style>
</head>
<body>
<header>
  <div><strong>Milah Visual Diff</strong> <span class="badge">${rows.length} captures</span></div>
  <div class="controls">
    <button class="on" data-filter="all">All</button>
    <button data-filter="library">Library</button>
    <button data-filter="reader">Reader</button>
    <button data-filter="secondary">Secondary</button>
    <span style="width:1px;height:18px;background:rgba(255,255,255,0.14);margin:0 4px"></span>
    <button id="modeSide" class="on">Side-by-Side</button>
    <button id="modeOnion">Onion Skin</button>
    <label id="opacityWrap" style="display:none;align-items:center;gap:6px;font-size:12px;">
      New Opacity <input id="opacitySlider" type="range" min="0" max="100" value="50" />
    </label>
  </div>
</header>
<main id="root"></main>
<script>
  const ITEMS = ${JSON.stringify(rows)};
  let filter = "all";
  let mode = "side";
  let opacity = 0.5;
  const root = document.getElementById("root");
  function render() {
    const shown = ITEMS.filter(x => filter === "all" || x.group === filter);
    root.innerHTML = shown.map(item => {
      const head = '<div class="card-head"><strong>' + item.filename + '</strong><span class="badge">' + item.group + '</span></div>';
      if (mode === "onion" && item.hasBaseline) {
        return '<section class="card">' + head + '<div class="onion"><img src="' + item.baselineSrc + '" alt="Baseline" /><img class="top" style="opacity:' + opacity + '" src="./' + item.filename + '" alt="Latest" /></div></section>';
      }
      const left = item.hasBaseline
        ? '<div class="pane"><span>Baseline</span><img src="' + item.baselineSrc + '" alt="Baseline" /></div>'
        : '<div class="pane"><span>Baseline</span><div class="missing">New capture (no baseline yet)</div></div>';
      const right = '<div class="pane"><span>Latest</span><img src="./' + item.filename + '" alt="Latest" /></div>';
      return '<section class="card">' + head + '<div class="grid-2">' + left + right + '</div></section>';
    }).join("");
  }
  document.querySelectorAll("[data-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      filter = btn.dataset.filter;
      document.querySelectorAll("[data-filter]").forEach(b => b.classList.toggle("on", b === btn));
      render();
    });
  });
  document.getElementById("modeSide").addEventListener("click", () => {
    mode = "side";
    document.getElementById("modeSide").classList.add("on");
    document.getElementById("modeOnion").classList.remove("on");
    document.getElementById("opacityWrap").style.display = "none";
    render();
  });
  document.getElementById("modeOnion").addEventListener("click", () => {
    mode = "onion";
    document.getElementById("modeOnion").classList.add("on");
    document.getElementById("modeSide").classList.remove("on");
    document.getElementById("opacityWrap").style.display = "inline-flex";
    render();
  });
  document.getElementById("opacitySlider").addEventListener("input", (e) => {
    opacity = Number(e.target.value) / 100;
    document.querySelectorAll(".onion .top").forEach(img => { img.style.opacity = opacity; });
  });
  render();
</script>
</body>
</html>`;
}

async function main() {
  if (!existsSync(SAMPLE_DB)) {
    console.log("Sample DB missing, generating synthetic profile...");
    execFileSync(process.execPath, [join(REPO_DIR, "scripts", "create-sample-data.mjs")], { stdio: "inherit" });
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const sampleJson = readFileSync(SAMPLE_DB, "utf8");
  const chromeProfile = "/tmp/milah-cdp-visuals-profile";
  rmSync(chromeProfile, { recursive: true, force: true });

  const devUrl = `http://127.0.0.1:${PORT}/`;
  const alreadyRunning = await isHttpUp(devUrl);
  const vite = alreadyRunning ? null : spawn("npm", ["run", "dev"], { cwd: REPO_DIR, stdio: "ignore" });
  let chrome;
  let cdp;
  const captured = [];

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
        `http://127.0.0.1:${PORT}/?capture=1`,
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

    await cdp.eval(`
      localStorage.clear();
      localStorage.setItem("milah-mock-db", ${JSON.stringify(sampleJson)});
      location.href = "http://127.0.0.1:${PORT}/?capture=1";
    `);
    await sleep(1400);

    const setTheme = async (theme) => {
      await cdp.eval(`window.__lumen?.useApp?.getState()?.setSetting("theme", ${JSON.stringify(theme)})`);
      await sleep(350);
    };
    const setLang = async (lang) => {
      await cdp.eval(`window.__lumen?.useApp?.getState()?.setSetting("lang", ${JSON.stringify(lang)})`);
      await sleep(600);
    };
    const goView = async (view) => {
      await cdp.eval(`window.__lumen?.useApp?.getState()?.go(${JSON.stringify(view)})`);
      await sleep(750);
    };

    if (wants("library")) {
      await setTheme("light");
      await setLang("fr");
      await goView("library");
      await cdp.setViewport(1440, 900);
      await cdp.shot("library-1440x900.png", "library", captured);
      await cdp.setViewport(980, 640);
      await cdp.shot("library-980x640.png", "library", captured);
      await cdp.setViewport(1440, 900);

      if (!SKIP_DARK) {
        await setTheme("dark");
        await cdp.shot("library-dark-1440x900.png", "library", captured);
        await setTheme("light");
      }

      await setLang("he");
      await goView("library");
      await cdp.shot("library-hebrew-1440x900.png", "library", captured);
    }

    if (wants("reader")) {
      await setTheme("light");
      await setLang("fr");
      await goView("library");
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
      await sleep(650);
      await cdp.shot("reader-panel-open-1440x900.png", "reader", captured);

      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await sleep(400);
      await cdp.shot("reader-panel-closed-1440x900.png", "reader", captured);
      await cdp.setViewport(980, 640);
      await cdp.shot("reader-980x640.png", "reader", captured);
      await cdp.setViewport(1440, 900);

      if (!SKIP_DARK) {
        await setTheme("dark");
        await cdp.shot("reader-dark-1440x900.png", "reader", captured);
        await setTheme("light");
      }

      await setLang("he");
      await goView("library");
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
      await cdp.shot("reader-hebrew-rtl-1440x900.png", "reader", captured);
    }

    if (wants("secondary")) {
      await setTheme("light");
      await setLang("fr");
      for (const [view, file] of [
        ["training", "training-1440x900.png"],
        ["vocab", "vocab-1440x900.png"],
        ["progress", "progress-1440x900.png"],
        ["discover", "discover-1440x900.png"],
        ["playlists", "playlists-1440x900.png"],
        ["settings", "settings-1440x900.png"],
      ]) {
        await goView(view);
        await cdp.shot(file, "secondary", captured);
      }
      await cdp.eval(`window.__lumen?.useApp?.getState()?.openImport()`);
      await sleep(600);
      await cdp.shot("import-1440x900.png", "secondary", captured);
    }

    if (UPDATE_BASELINE) {
      console.log(`Updated baseline screenshots in: ${OUT_DIR}`);
    } else {
      const comparePath = join(OUT_DIR, "compare.html");
      writeFileSync(comparePath, buildCompareHtml(captured), "utf8");
      console.log("generated:", comparePath);
    }
  } finally {
    cdp?.close();
    chrome?.kill("SIGTERM");
    vite?.kill("SIGTERM");
    await sleep(300);
    try { rmSync(chromeProfile, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

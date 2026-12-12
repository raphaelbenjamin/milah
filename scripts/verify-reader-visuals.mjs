/**
 * Headless Chromium visual verification for Milah's reconstructed Reader:
 * - Inter Small (16px) Ink/Dark reading room with auto-hiding bottom Liquid Glass pill
 * - Aa Display popover (3 fonts, 3 sizes, 3 spacings, 3 widths, paper themes)
 * - Milah-native docked inspector (empty state + word lookup)
 * - Readable non-clipping inline translations
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const OUT_DIR = path.resolve("/tmp/milah-reader-verify");
fs.mkdirSync(OUT_DIR, { recursive: true });

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = Number(process.env.MILAH_TEST_PORT || 1442);
const BASE_URL = `http://127.0.0.1:${PORT}/`;

function buildReaderDb(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const prose =
    "Hasta el instituto, Yeongju había sido una ávida lectora. Sus padres estaban siempre ocupados y la dejaban leyendo en un rincón de casa. Una vez que hubo devorado todos los libros de su colección, comenzó a ir a la biblioteca. Amaba los libros. Las novelas eran sus favoritos, pues la llevaban de expedición a través de distintas tierras y mares desde la comodidad del hogar.\n\n" +
    "Leer en la librería vacía le traía recuerdos de la infancia, y sonrió. Se le ocurrió, mientras se frotava los ojos con las palmas de las manos, que ya no tenía edad para participar en una maratón de lectura. No pasó mucho tiempo hasta que sanó su anhelada relación. Los libros la recibieron con los brazos abiertos sin juzgar el tipo de persona en que se había convertido.\n\n" +
    "«Necesito hacerlo mejor que esto.»\n\n" +
    "Yeongju buscó recomendaciones de libros y trabajó arduamente para llenar los estantes medio vacíos. Cada vez que leía un libro, anotaba sus pensamientos en una tarjeta que luego metía entre las páginas.";

  return {
    nextId: 100,
    settings: {
      onboarded: "1",
      ui_lang: "en",
      lang: "es",
      langs: "es,it,fr",
      theme: "dark",
      read_paper: "ink",
      read_font: "inter",
      font_size: "16",
      font_size_es: "16",
      line_height: "1.8",
      read_width: "normal",
      reader_layout: "scroll",
      word_panel: "float",
      reader_inline_translations: "0",
      word_style: "line",
      guide_seen: "1",
      ...overrides,
    },
    lessons: [
      {
        id: 1,
        lang: "es",
        title: "Bienvenidos a la librería Hyunam-Dong (Edición española)",
        text: prose,
        source: "",
        collection: "Bienvenidos a la librería Hyunam-Dong",
        kind: "book",
        hue: 210,
        page: 0,
        position: 42,
        duration: 1240,
        word_count: 165,
        completed: false,
        cover_path: null,
        media_path: "audio.mp3",
        video_path: null,
        timings: null,
        created_at: now - 5000,
        opened_at: now - 60,
      },
    ],
    playlists: [],
    terms: [
      { lang: "es", term: "ávida", status: 2, translation: "avid, eager", note: "", context: "", updated_at: now },
      { lang: "es", term: "rincón", status: 1, translation: "corner", note: "", context: "", updated_at: now },
      { lang: "es", term: "devorado", status: 2, translation: "devoured", note: "", context: "", updated_at: now },
      { lang: "es", term: "expedición", status: 3, translation: "expedition", note: "", context: "", updated_at: now },
      { lang: "es", term: "librería", status: 4, translation: "bookshop", note: "", context: "", updated_at: now },
      { lang: "es", term: "libros", status: 4, translation: "books", note: "", context: "", updated_at: now },
      { lang: "es", term: "infancia", status: 4, translation: "childhood", note: "", context: "", updated_at: now },
      { lang: "es", term: "estantes", status: 1, translation: "shelves", note: "", context: "", updated_at: now },
    ],
    chats: [],
    stats: [],
  };
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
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
    const res = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    return res.result?.value;
  }
  close() {
    this.ws.close();
  }
}

async function waitForUrl(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const server = spawn("npm", ["run", "dev", "--", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], {
  stdio: "ignore",
});
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "milah-reader-chrome-"));
const chrome = spawn(
  CHROME,
  ["--headless=new", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profileDir}`, "about:blank"],
  { stdio: ["ignore", "pipe", "pipe"] },
);

let cdp;
try {
  await waitForUrl(BASE_URL);
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome DevTools timeout")), 15000);
    chrome.stderr.on("data", (chunk) => {
      const m = String(chunk).match(/ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+/);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
  });

  const debugPort = new URL(wsUrl).port;
  const targets = await (await waitForUrl(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const pageTarget = targets.find((x) => x.type === "page");
  assert.ok(pageTarget?.webSocketDebuggerUrl, "CDP page target found");

  cdp = new CDP(pageTarget.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });

  async function openReader(overrides = {}) {
    await cdp.send("Page.navigate", { url: BASE_URL });
    await new Promise((r) => setTimeout(r, 500));
    const db = buildReaderDb(overrides);
    await cdp.eval(`localStorage.setItem("milah-mock-db", ${JSON.stringify(JSON.stringify(db))}); location.reload();`);
    await new Promise((r) => setTimeout(r, 900));
    await cdp.eval(`window.__milah.useApp.getState().openLesson(1);`);
    await new Promise((r) => setTimeout(r, 900));
  }

  // 1. Minimalist Ink Reader with margin-anchored WordFloat on clicked word (sidebar closed)
  await openReader();
  await cdp.eval(`document.querySelector('[data-i="12"]')?.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true })); window.dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true }));`);
  await new Promise((r) => setTimeout(r, 700));
  const shot1 = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT_DIR, "reader-margin-float.png"), Buffer.from(shot1.data, "base64"));

  // 2. AI tools popover open (verify stronger frosted blur — no prose bleed-through)
  await openReader();
  await cdp.eval(`document.querySelector('[aria-label="AI tools"]')?.click();`);
  await new Promise((r) => setTimeout(r, 400));
  const shot2 = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT_DIR, "reader-ai-tools.png"), Buffer.from(shot2.data, "base64"));

  // 3. Docked Liquid Glass Sidebar (Word tab) + centered bottom pill + Lavender/Gold/Violet colors
  await openReader({ word_panel: "side", reader_inline_translations: "1" });
  const shot3 = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT_DIR, "reader-docked-inspector.png"), Buffer.from(shot3.data, "base64"));

  // 4. Docked Timeline tab (Liquid Glass segmented control)
  await cdp.eval(`Array.from(document.querySelectorAll('.aside-tabs button')).find(b => b.textContent?.includes('Timeline'))?.click();`);
  await new Promise((r) => setTimeout(r, 350));
  const shot4 = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT_DIR, "reader-timeline.png"), Buffer.from(shot4.data, "base64"));

  console.log("Captured 4 Reader verification screenshots in", OUT_DIR);
} finally {
  cdp?.close();
  chrome.kill("SIGKILL");
  server.kill("SIGKILL");
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
}

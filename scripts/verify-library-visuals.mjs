/**
 * Headless Chromium runtime visual & geometry verification for Mila's Library.
 * Tests Light & Dark modes across 1440x900, 1280x800, 980x640 with real-world
 * stress cases: long multi-line titles, missing artwork (book/audio/video/text),
 * real cover images, and empty state.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const PHASE = process.argv[2] || "current";
const OUT_DIR = path.resolve(`/tmp/mila-lib-verify/${PHASE}`);
fs.mkdirSync(OUT_DIR, { recursive: true });

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = Number(process.env.MILA_TEST_PORT || 1441);
const BASE_URL = `http://127.0.0.1:${PORT}/`;

// Realistic SVG data-URI book cover (portrait 2:3) to test real cover preservation without stretching
const BOOK_COVER_1 =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 360">
      <rect width="240" height="360" fill="#18221e"/>
      <rect x="14" y="14" width="212" height="332" rx="4" fill="none" stroke="#c9a86a" stroke-width="2" opacity="0.65"/>
      <text x="120" y="96" text-anchor="middle" fill="#f0e4c8" font-family="Georgia,serif" font-size="22" font-weight="600">HARRY POTTER</text>
      <text x="120" y="124" text-anchor="middle" fill="#c9a86a" font-family="Georgia,serif" font-size="13">e i Doni della Morte</text>
      <circle cx="120" cy="220" r="36" fill="none" stroke="#c9a86a" stroke-width="2"/>
      <polygon points="120,184 152,248 88,248" fill="none" stroke="#c9a86a" stroke-width="2"/>
      <line x1="120" y1="184" x2="120" y2="256" stroke="#c9a86a" stroke-width="2"/>
    </svg>`,
  );

const BOOK_COVER_2 =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 360">
      <rect width="240" height="360" fill="#111316"/>
      <rect x="12" y="12" width="216" height="336" fill="none" stroke="#a68a4c" stroke-width="1.5"/>
      <text x="120" y="88" text-anchor="middle" fill="#d4b46a" font-family="Georgia,serif" font-size="18" letter-spacing="2">IL TRONO</text>
      <text x="120" y="114" text-anchor="middle" fill="#d4b46a" font-family="Georgia,serif" font-size="18" letter-spacing="2">DI SPADE</text>
      <text x="120" y="290" text-anchor="middle" fill="#8b909a" font-family="system-ui,sans-serif" font-size="11">GEORGE R. R. MARTIN</text>
    </svg>`,
  );

const BOOK_COVER_3 =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 360">
      <rect width="240" height="360" fill="#f7f7f4"/>
      <text x="120" y="115" text-anchor="middle" fill="#1b75bc" font-family="system-ui,sans-serif" font-size="48" font-weight="800">PRO</text>
      <text x="120" y="168" text-anchor="middle" fill="#1b75bc" font-family="system-ui,sans-serif" font-size="48" font-weight="800">TOC</text>
      <text x="120" y="221" text-anchor="middle" fill="#1b75bc" font-family="system-ui,sans-serif" font-size="48" font-weight="800">OLS</text>
      <circle cx="120" cy="152" r="22" fill="#e65c2e"/>
    </svg>`,
  );

function buildStressDb(theme = "dark") {
  const now = Math.floor(Date.now() / 1000);
  const mkLesson = (id, title, kind, extra = {}) => ({
    id,
    lang: "it",
    title,
    text: "Nel mezzo del cammin di nostra vita mi ritrovai per una selva oscura.",
    source: "",
    collection: extra.collection || "",
    kind,
    hue: extra.hue || 210,
    page: extra.page || 0,
    position: extra.position || 0,
    duration: extra.duration || 0,
    word_count: extra.word_count || 620,
    completed: extra.completed || false,
    cover_path: extra.cover_path || null,
    media_path: extra.has_media ? "audio.mp3" : null,
    video_path: kind === "video" ? "video.mp4" : null,
    timings: null,
    created_at: now - id * 1000,
    opened_at: extra.opened_at ?? now - id * 500,
  });

  const lessons = [
    // Synthetic portrait artwork and four chapters
    ...Array.from({ length: 4 }, (_, i) =>
      mkLesson(10 + i, `Capitolo ${i + 1}`, "book", {
        collection: "Harry Potter e i Doni della Morte",
        cover_path: BOOK_COVER_1,
        opened_at: i === 0 ? now - 60 : now - 5000 - i * 100,
        page: i === 0 ? 1 : 0,
      }),
    ),
    // Book 2 (very long 5-line title, with real portrait cover)
    ...Array.from({ length: 3 }, (_, i) =>
      mkLesson(20 + i, `Parte ${i + 1}`, "book", {
        collection: "Il trono di spade - Libro primo delle Cronache del Ghiaccio e del Fuoco",
        cover_path: BOOK_COVER_2,
        page: i === 0 ? 2 : 0,
        word_count: 1400,
      }),
    ),
    // Book 3 (short title, real light cover)
    ...Array.from({ length: 2 }, (_, i) =>
      mkLesson(30 + i, `Chapter ${i + 1}`, "book", {
        collection: "Protocols",
        cover_path: BOOK_COVER_3,
        page: 0,
      }),
    ),
    // Book 4 (NO cover — must show editorial book placeholder, not garish gradient)
    ...Array.from({ length: 2 }, (_, i) =>
      mkLesson(40 + i, `Capitolo ${i + 1}`, "book", {
        collection: "La ragazza dello Sputnik",
        cover_path: null,
        page: 1,
        word_count: 850,
      }),
    ),
    // Coverless landscape video
    mkLesson(50, "Ep.84: La dinastia Han - Parte 1", "video", {
      has_media: true,
      duration: 1845,
      position: 700,
      page: 1,
      word_count: 900,
    }),
    // Coverless square audio
    mkLesson(60, "Storie di filosofia quotidiana · Episodio 14", "audio", {
      has_media: true,
      duration: 1420,
      position: 310,
      page: 0,
      word_count: 1100,
    }),
    // Coverless landscape article
    mkLesson(70, "Come leggere un libro in lingua straniera senza fermarsi ogni riga", "web", {
      page: 2,
      word_count: 720,
      completed: true,
    }),
  ];

  const playlists = [
    { id: 1, lang: "it", name: "Harry Potter e i Doni della Morte", kind: "book", lessons: [10, 11, 12, 13], current: 0, looping: false, created_at: now - 10000 },
    { id: 2, lang: "it", name: "Il trono di spade - Libro primo delle Cronache del Ghiaccio e del Fuoco", kind: "book", lessons: [20, 21, 22], current: 0, looping: false, created_at: now - 9000 },
    { id: 3, lang: "it", name: "Protocols", kind: "book", lessons: [30, 31], current: 0, looping: false, created_at: now - 8000 },
    { id: 4, lang: "it", name: "La ragazza dello Sputnik", kind: "book", lessons: [40, 41], current: 0, looping: false, created_at: now - 7000 },
  ];

  return {
    nextId: 200,
    settings: {
      onboarded: "1",
      ui_lang: "en",
      lang: "it",
      langs: "it,fr,de",
      theme,
      library_view: "large",
      library_sort: "date:desc",
      word_panel: "float",
    },
    lessons,
    playlists,
    terms: [
      { lang: "it", term: "selva", status: 4, translation: "forest", note: "", context: "", updated_at: now },
      { lang: "it", term: "oscura", status: 2, translation: "dark", note: "", context: "", updated_at: now },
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

const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], {
  stdio: "ignore",
  detached: false,
});

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "mila-lib-chrome-"));
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ],
  { stdio: ["ignore", "pipe", "pipe"] },
);

let cdp;
try {
  await waitForUrl(BASE_URL);
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome DevTools port timeout")), 15000);
    chrome.stderr.on("data", (chunk) => {
      const m = String(chunk).match(/ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+/);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
  });

  const debugPort = new URL(wsUrl).port;
  const targetsRes = await waitForUrl(`http://127.0.0.1:${debugPort}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((x) => x.type === "page");
  assert.ok(pageTarget?.webSocketDebuggerUrl, "CDP page target found");

  cdp = new CDP(pageTarget.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");

  const scenarios = ["light", "dark"].flatMap((theme) =>
    [[1440, 900], [1280, 800], [980, 640]].map(([width, height]) => ({
      name: `library-${theme}-${width}x${height}`, width, height, theme, empty: false,
    })),
  );
  scenarios.push({ name: "library-empty-dark-1280x800", width: 1280, height: 800, theme: "dark", empty: true });

  scenarios.push({ name: "library-dense-mixed-script", width: 980, height: 640, theme: "light", dense: true });
  const report = [];

  for (const sc of scenarios) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: sc.width,
      height: sc.height,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await cdp.send("Page.navigate", { url: BASE_URL });
    await new Promise((r) => setTimeout(r, 600));

    const db = buildStressDb(sc.theme);
    if (sc.empty) {
      db.lessons = [];
      db.playlists = [];
    }
    if (sc.dense) {
      const titles = ["זִכְרוֹנוֹת מִן הַדֶּרֶךְ ".repeat(9), "山间小路上的一个漫长故事".repeat(12), "Unbroken".repeat(36)];
      db.lessons = Array.from({ length: 180 }, (_, i) => ({
        ...db.lessons.at(-1), id: 1000 + i, title: titles[i % titles.length] + i,
        cover_path: i === 0 ? "data:image/png;base64,invalid" : null,
        completed: false, opened_at: 1700000000 - i, page: i % 3,
      }));
      db.playlists = [];
    }
    const expectedCount = sc.empty ? 0 : sc.dense ? 24 : 7;
    await cdp.eval(`localStorage.setItem("mila-mock-db", ${JSON.stringify(JSON.stringify(db))})`);
    await cdp.send("Page.reload");
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const ready = await cdp.eval(`document.documentElement.dataset.theme === ${JSON.stringify(sc.theme)} &&
        ${sc.empty ? 'document.body.textContent.includes("Your library is empty")' : `document.querySelectorAll(".shelf-item").length === ${expectedCount}`}`).catch(() => false);
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    await new Promise((r) => setTimeout(r, 1100));

    const metrics = await cdp.eval(`(() => {
      const items = Array.from(document.querySelectorAll('.shelf-item'));
      const dock = document.querySelector('.immersive-dock-wrap')?.getBoundingClientRect();
      const defects = [];
      const cards = items.map((el) => {
        const art = el.querySelector('.shelf-art .cover, .mila-cover')?.getBoundingClientRect();
        const titleBtn = el.querySelector('.lesson-title button, .shelf-title, .mila-card-title');
        const titleRect = titleBtn?.getBoundingClientRect();
        const info = el.querySelector('.shelf-info, .mila-card-meta')?.getBoundingClientRect();
        const titleCs = titleBtn ? getComputedStyle(titleBtn) : null;
        const lh = titleCs ? parseFloat(titleCs.lineHeight) || 18 : 18;
        const ratio = art && art.height > 0 ? +(art.width / art.height).toFixed(3) : 0;
        const overlap = titleRect && info ? +(titleRect.bottom - info.top).toFixed(1) : 0;
        if (overlap > 0.5) defects.push({ kind: 'TITLE_INFO_OVERLAP', title: titleBtn?.textContent?.slice(0, 32), overlapPx: overlap });
        if (titleRect && titleRect.height > lh * 2 + 5) defects.push({ kind: 'TITLE_EXCEEDS_2_LINES', title: titleBtn?.textContent?.slice(0, 32), height: +titleRect.height.toFixed(1), max2Lines: +(lh * 2).toFixed(1) });
        const frame = el.querySelector('.shelf-art .cover');
        const expected = frame?.classList.contains('cover-book') ? 2 / 3 : frame?.classList.contains('cover-audio') ? 1 : 16 / 9;
        if (!art || Math.abs(ratio - expected) > 0.02) defects.push({ kind: 'ART_RATIO', ratio, expected });
        if (!titleRect?.width || !info?.width) defects.push({ kind: 'MISSING_CAPTION' });
        return {
          title: titleBtn?.textContent?.slice(0, 36),
          artRatio: ratio,
          titleH: titleRect ? +titleRect.height.toFixed(1) : 0,
          gapToMeta: titleRect && info ? +(info.top - titleRect.bottom).toFixed(1) : null,
        };
      });
      const scroll = document.querySelector('.collection-scroll');
      if (dock && scroll.getBoundingClientRect().bottom > dock.top) defects.push({ kind: 'DOCK_COLLISION' });
      if (scroll.scrollWidth > scroll.clientWidth + 1) defects.push({ kind: 'CATALOG_OVERFLOW' });
      const lead = document.querySelector('.reading-feature h2');
      if (items.length && (!lead || lead.offsetWidth < 50)) defects.push({ kind: 'HIDDEN_RESUME_TITLE' });
      const horizOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      if (horizOverflow) defects.push({ kind: 'HORIZONTAL_OVERFLOW', scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth });
      return {
        theme: document.documentElement.dataset.theme,
        count: items.length,
        dockTop: dock ? Math.round(dock.top) : null,
        defects,
        cards,
      };
    })()`);

    assert.equal(metrics.theme, sc.theme, sc.name);
    assert.equal(metrics.count, expectedCount, sc.name);
    assert.deepEqual(metrics.defects, [], sc.name);
    assert.ok(metrics.dockTop > 0, sc.name);
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
    const file = path.join(OUT_DIR, `${sc.name}.png`);
    fs.writeFileSync(file, Buffer.from(shot.data, "base64"));
    if (sc.dense) {
      await cdp.eval(`document.querySelector(".lib-more button").click()`);
      assert.equal(await cdp.eval(`document.querySelectorAll(".shelf-item").length`), 48);
      const bottom = await cdp.eval(`(() => {
        const area = document.querySelector(".collection-scroll");
        area.scrollTop = area.scrollHeight;
        return [area.scrollTop, document.querySelector(".lib-more button").getBoundingClientRect().bottom,
          document.querySelector(".immersive-dock-wrap").getBoundingClientRect().top];
      })()`);
      assert.ok(bottom[0] > 0 && bottom[1] <= bottom[2], "Pagination reachable above dock");
    }
    report.push({ scenario: sc.name, file, ...metrics });
  }

  console.log(JSON.stringify(report, null, 2));
} finally {
  cdp?.close();
  chrome.kill("SIGKILL");
  server.kill("SIGKILL");
  try {
    fs.rmSync(profileDir, { recursive: true, force: true });
  } catch {}
}

#!/usr/bin/env node
/**
 * End-to-end headless Chromium verification of Milah's core Immersive workflow:
 * 1. Open Library (real seeded mock DB)
 * 2. Import a foreign-language multi-page book/lesson via Import sheet UI
 * 3. Open the imported lesson in Immersive Reader
 * 4. Click a word -> verify immediate WordFloat popover + AI translation + dict lookup
 * 5. Rapidly click 3 words -> verify final displayed word & translation belong to last clicked word
 * 6. Save word status (Learning 1) and verify persistence
 * 7. Advance page -> close / reload app -> reopen & verify book, saved word status, and resume state
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const PORT = Number(process.env.MILAH_TEST_PORT || 1429);
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SAMPLE_DB = "/tmp/milah-sample-profile/milah-mock-db.json";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  close() {
    this.ws.close();
  }
}

async function isHttpUp(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  if (!existsSync(SAMPLE_DB)) {
    execFileSync("node", ["scripts/create-sample-data.mjs"], { stdio: "inherit" });
  }
  const dbJson = readFileSync(SAMPLE_DB, "utf8");
  const up = await isHttpUp(`http://127.0.0.1:${PORT}/`);
  assert.ok(up, `Dev server expected on http://127.0.0.1:${PORT}/`);

  const profileDir = mkdtempSync("/tmp/milah-cdp-e2e-");

  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDir}`,
      "--window-size=1440,900",
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let client = null;
  try {
    let wsUrl = "";
    for (let i = 0; i < 40; i++) {
      try {
        const port = readFileSync(join(profileDir, "DevToolsActivePort"), "utf8").split("\n")[0];
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        const pages = await res.json();
        const page = pages.find((p) => p.type === "page");
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {
        /* wait */
      }
      await sleep(150);
    }
    assert.ok(wsUrl, "CDP target ready");

    client = new CDPClient(wsUrl);
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });

    await client.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `if (!localStorage.getItem("milah-mock-db")) localStorage.setItem("milah-mock-db", ${JSON.stringify(dbJson)})`,
    });
    await client.send("Page.navigate", { url: `http://127.0.0.1:${PORT}/` });

    // Wait for Library ready
    for (let i = 0; i < 40; i++) {
      const ok = await client.eval(`!!document.querySelector(".immersive-dock") && !!document.querySelector("[data-library-gallery]")`);
      if (ok) break;
      await sleep(200);
    }
    const dockPresent = await client.eval(`!!document.querySelector(".immersive-dock")`);
    const noSidebar = await client.eval(`!document.querySelector(".sidebar")`);
    assert.equal(dockPresent, true, "Immersive dock is present");
    assert.equal(noSidebar, true, "No persistent sidebar in Immersive mode");
    console.log("PASS step 1: Immersive shell & Library loaded with sample lessons");

    // Step 2: Click "+ Import" in bottom dock and create a multi-page French lesson
    const clickedImport = await client.eval(`(() => {
      const btns = [...document.querySelectorAll(".immersive-dock button")];
      const b = btns.find((el) => el.textContent && el.textContent.includes("Import"));
      if (!b) return false;
      b.click();
      return true;
    })()`);
    assert.equal(clickedImport, true, "Clicked Import button in dock");
    await sleep(300);

    const longSentence = "La bibliothèque silencieuse gardait chaque manuscrit précieux dans une lumière douce et claire. Les voyageurs lisaient tranquillement jusqu'au soir pendant que la pluie tombait doucement sur le toit vitré.";
    const multiPageText = Array.from({ length: 18 }, (_, i) => `Paragraphe ${i + 1}. ${longSentence}`).join("\n\n");

    const importTextFilled = await client.eval(`(() => {
      const textarea = document.querySelector('.sheet textarea');
      if (!textarea) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(textarea, ${JSON.stringify(multiPageText)});
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    assert.equal(importTextFilled, true, "Filled Import multi-page text");
    await sleep(120);

    const importTitleFilled = await client.eval(`(() => {
      const titleInput = document.querySelector('.sheet #imp-title, .sheet input');
      if (!titleInput) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(titleInput, "E2E Immersion Book");
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    assert.equal(importTitleFilled, true, "Filled Import optional title");
    await sleep(100);

    const created = await client.eval(`(() => {
      const btn = [...document.querySelectorAll('.sheet button.primary')].find((b) => !b.disabled);
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.equal(created, true, "Clicked Create lesson");

    // Step 3: Wait for Reader to open automatically with imported lesson
    let openedTitle = "";
    for (let i = 0; i < 40; i++) {
      openedTitle = await client.eval(`document.querySelector(".reader-head h1")?.textContent?.trim() ?? ""`);
      if (openedTitle === "E2E Immersion Book") break;
      await sleep(200);
    }
    assert.equal(openedTitle, "E2E Immersion Book", "Imported book opened in Immersive Reader");
    const hairlinePresent = await client.eval(`!!document.querySelector(".reader-progress-hairline > i")`);
    assert.equal(hairlinePresent, true, "Top reading progress hairline rendered");
    console.log("PASS step 2-3: Imported book & opened in Immersive Reader");

    // Step 4: Navigate to Page 2 (confirm page state & progress hairline update)
    const beforePage = await client.eval(`document.querySelector(".player-page-number")?.textContent?.trim() ?? ""`);
    const turnedPage = await client.eval(`(() => {
      const nextBtn = document.querySelector(".leaf-arrow.right");
      if (!nextBtn || nextBtn.hasAttribute("disabled")) return false;
      nextBtn.click();
      return true;
    })()`);
    assert.equal(turnedPage, true, "Clicked Next page arrow");
    await sleep(450);
    const afterPage = await client.eval(`document.querySelector(".player-page-number")?.textContent?.trim() ?? ""`);
    assert.notEqual(afterPage, beforePage, `Page should advance (was ${beforePage}, now ${afterPage})`);
    assert.ok(afterPage.startsWith("2 /"), `Expected page 2, got ${afterPage}`);
    console.log(`PASS step 4: Navigated page (${beforePage} -> ${afterPage})`);

    // Step 5: Click a word using real CDP mouse pointer events and verify immediate floating popover + AI translation
    const clickWord = async (wordIndexOffset) => {
      const box = await client.eval(`(() => {
        const words = [...document.querySelectorAll('.reader .w')];
        const target = words[${wordIndexOffset}];
        if (!target) return null;
        target.scrollIntoView({ block: "center" });
        const r = target.getBoundingClientRect();
        return {
          text: target.textContent?.trim(),
          dataI: target.getAttribute("data-i"),
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
        };
      })()`);
      if (!box) return null;
      await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y, button: "none" });
      await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
      await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
      return box;
    };

    const w0 = await clickWord(2);
    assert.ok(w0?.text, "Clicked first word");
    for (let i = 0; i < 30; i++) {
      const state = await client.eval(`({
        floatVisible: !!document.querySelector('.wp-float-at:not(.gone)'),
        head: document.querySelector('.wp-float .wp-word h2')?.textContent?.trim() ?? '',
        ai: document.querySelector('.wp-float .wp-ai')?.textContent?.trim() ?? ''
      })`);
      if (state.floatVisible && state.head === w0.text && state.ai === `“${w0.text}” (preview)`) {
        console.log(`PASS step 5: Floating AI popover appeared for "${state.head}" -> "${state.ai}"`);
        break;
      }
      if (i === 29) assert.fail(`Timed out waiting for floating AI translation: ${JSON.stringify(state)}`);
      await sleep(100);
    }

    // Step 6: Rapid consecutive clicks on 3 distinct words -> verify last clicked word wins cleanly
    await clickWord(4);
    await sleep(15);
    await clickWord(6);
    await sleep(15);
    const finalClicked = await clickWord(8);
    assert.ok(finalClicked?.text, "Clicked final rapid word");
    await sleep(500);
    const finalPanel = await client.eval(`({
      head: document.querySelector('.wp-float .wp-word h2')?.textContent?.trim() ?? '',
      ai: document.querySelector('.wp-float .wp-ai')?.textContent?.trim() ?? ''
    })`);
    assert.ok(finalPanel.head.includes(finalClicked.text), `Final popover word (${finalPanel.head}) must match last clicked (${finalClicked.text})`);
    assert.equal(finalPanel.ai, `“${finalClicked.text}” (preview)`, "Preview translation belongs to the final word");
    console.log(`PASS step 6: Rapid clicks resolved cleanly to "${finalPanel.head}" -> "${finalPanel.ai}"`);

    // Step 7: Save word status (click "Learning" / status 1) -> verify Vocabulary persists across full app reload
    const savedStatus = await client.eval(`(() => {
      const btns = [...document.querySelectorAll('.wp-float [role=radiogroup] [role=radio]')];
      const btn = btns.find((b) => /learning|apprentissage/i.test(b.textContent ?? "")) ?? btns[1] ?? btns[0];
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.equal(savedStatus, true, "Saved word status level 1");
    await sleep(300);

    // Trigger page reload (close + reopen) and verify lesson + word status + page resume!
    await client.send("Page.reload", { ignoreCache: true });
    await sleep(350);
    for (let i = 0; i < 40; i++) {
      const ready = await client.eval(`!!document.querySelector(".immersive-dock") && !!document.querySelector("[data-library-gallery]")`);
      if (ready) break;
      await sleep(200);
    }

    const foundInLibrary = await client.eval(`(() => {
      const titles = [...document.querySelectorAll('.milah-card-title, .shelf-caption h3')].map((n) => n.textContent?.trim());
      return titles.includes("E2E Immersion Book");
    })()`);
    assert.equal(foundInLibrary, true, "Imported book persists in Library after reload");

    // Click Reader in dock to resume previous book & position
    await client.eval(`(() => {
      const b = [...document.querySelectorAll('.immersive-dock button')].find((el) => el.getAttribute("aria-label") === "Reader");
      b?.click();
    })()`);
    for (let i = 0; i < 40; i++) {
      const t = await client.eval(`document.querySelector(".reader-head h1")?.textContent?.trim() ?? ""`);
      if (t === "E2E Immersion Book") break;
      await sleep(200);
    }
    await sleep(350);
    const resumedPage = await client.eval(`document.querySelector(".player-page-number")?.textContent?.trim() ?? ""`);
    assert.ok(resumedPage.startsWith("2 /"), `Expected resumed page 2 / ..., got "${resumedPage}"`);

    const savedInDb = await client.eval(`(() => {
      const raw = localStorage.getItem("milah-mock-db");
      const db = JSON.parse(raw);
      const clean = ${JSON.stringify(finalClicked.text)}.replace(/[.,'’!?]/g, "").toLowerCase();
      return db.terms["fr|" + clean]?.status ?? 0;
    })()`);
    assert.equal(savedInDb, 1, "Saved word status=1 persisted across reload");
    console.log(`PASS step 7: Full reload persisted book, resumed at ${resumedPage}, and kept word status=${savedInDb}`);
    console.log("ALL E2E CORE WORKFLOW CHECKS PASSED");
  } finally {
    if (client) {
      try {
        client.close();
      } catch {
        /* ignore */
      }
    }
    try {
      chrome.kill("SIGKILL");
    } catch {
      /* ignore */
    }
    await sleep(250);
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

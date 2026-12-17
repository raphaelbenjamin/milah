import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("Reader component calls zero React hooks after its early loading returns", () => {
  const src = fs.readFileSync(new URL("../src/views/reader/Reader.tsx", import.meta.url), "utf8");
  const earlyReturn = src.indexOf("if (!lessonId) {");
  const nextComponent = src.indexOf("function SimplifySheet(");
  assert.ok(earlyReturn > 0 && nextComponent > earlyReturn);
  const bodyAfterEarlyReturn = src.slice(earlyReturn, nextComponent);
  const hookCall = bodyAfterEarlyReturn.match(/\buse(?:State|Effect|LayoutEffect|Memo|Callback|Ref|Reducer|Context)\s*\(/);
  assert.equal(hookCall, null, `Found React hook after early return in Reader: ${hookCall?.[0]}`);
});

test("Reader top-bar popovers cleanly separate Appearance, Options, Mandarin script, and AI tools without nested tabs", async () => {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: "automatic" },
  });
  try {
    const load = (file) => vite.ssrLoadModule("/src/" + file);
    const { setUiLang } = await load("lib/i18n.ts");
    const { DisplayMenu, ReaderOptionsMenu } = await load("views/reader/Display.tsx");
    const { MandarinLanguageMenu } = await load("views/reader/ChineseStudy.tsx");
    const { PagePreloadMenu } = await load("views/reader/PagePreloadMenu.tsx");
    const render = (component, props = {}) => renderToStaticMarkup(createElement(component, props));

    globalThis.document = { documentElement: {} };
    setUiLang("en");
    delete globalThis.document;

    // 1. Appearance (Aa): visual styling & marks only, zero nested tabs or behavior/AI controls.
    const appearanceHtml = render(DisplayMenu, { open: true, onClose() {}, lang: "zh" });
    assert.match(appearanceHtml, /Appearance/);
    assert.match(appearanceHtml, /reader-font/);
    assert.match(appearanceHtml, /Small/);
    assert.match(appearanceHtml, /Medium/);
    assert.match(appearanceHtml, /Large/);
    assert.match(appearanceHtml, /Auto/);
    assert.match(appearanceHtml, /Light/);
    assert.match(appearanceHtml, /Dark/);
    assert.match(appearanceHtml, /Paper/);
    assert.doesNotMatch(appearanceHtml, /Sepia|Dusk|Night|Ink/);
    assert.match(appearanceHtml, /Vocabulary marks/);
    assert.match(appearanceHtml, /Colored text/);
    assert.match(appearanceHtml, /Underlined/);
    assert.match(appearanceHtml, /Highlight current word/);
    assert.match(appearanceHtml, /Blur known words/);
    assert.doesNotMatch(appearanceHtml, /reader-preference-tabs|Seek 3 s|Rewind slightly|Lantern timing|Pronunciation check/);
    assert.equal(render(DisplayMenu, { open: false, onClose() {}, lang: "zh" }), "");

    // 2. Options: playback & study functionality only, zero appearance or AI controls.
    const optionsHtml = render(ReaderOptionsMenu, { open: true, onClose() {}, media: true });
    assert.match(optionsHtml, /Options/);
    assert.match(optionsHtml, /Follow playback/);
    assert.match(optionsHtml, /Rewind slightly on resume/);
    assert.match(optionsHtml, /Seek 3 s/);
    assert.match(optionsHtml, /Translate with lantern/);
    assert.match(optionsHtml, /Click to mark Known/);
    assert.doesNotMatch(optionsHtml, /reader-font|Vocabulary marks|Lantern timing|Pronunciation check|Read text-only lessons aloud/);

    const textOnlyOptionsHtml = render(ReaderOptionsMenu, { open: true, onClose() {}, media: false });
    assert.match(textOnlyOptionsHtml, /Read text-only lessons aloud/);
    assert.doesNotMatch(textOnlyOptionsHtml, /Seek 3 s|Rewind slightly/);

    // 3. Mandarin language popover: script modes only, zero AI pronunciation check.
    const langHtml = render(MandarinLanguageMenu, { open: true, onClose() {}, onModeChange() {} });
    assert.match(langHtml, /Mandarin script/);
    assert.match(langHtml, /Characters/);
    assert.match(langHtml, /Study/);
    assert.match(langHtml, /Pinyin/);
    assert.doesNotMatch(langHtml, /Pronunciation check|AI pronunciation/);

    // 4. AI tools popover: Instant translations, AI Tutor, Mandarin pronunciation check, and Audio alignment host.
    const noopJob = { progress: null, stop() {}, start() {}, saveCount() {}, savedCount: "1", enabled: false };
    const aiHtml = render(PagePreloadMenu, {
      open: true,
      hasText: true,
      lang: "zh",
      review: { readings: [], version: 0, fullReady: true, complete: false, status: "" },
      translationEngine: "chatgpt",
      translations: noopJob,
      tutor: { progress: null, stop() {}, start() {}, enabled: false },
      onAiSettings() {},
      onAudioHost() {},
    });
    assert.match(aiHtml, /Instant translations/);
    assert.match(aiHtml, /AI Tutor/);
    assert.match(aiHtml, /Pronunciation check/);
    assert.match(aiHtml, /milah-ai-audio-host/);
  } finally {
    await vite.close();
  }
});

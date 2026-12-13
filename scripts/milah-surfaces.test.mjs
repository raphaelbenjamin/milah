import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// No webview, network, native commands or real profiles. Effects don't run in SSR.
test("settings routes, reader controls, discovery and recall render independently", async () => {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: "automatic" },
  });
  try {
    const load = (file) => vite.ssrLoadModule("/src/" + file);
    const { useApp } = await load("lib/store.ts");
    const { setUiLang } = await load("lib/i18n.ts");
    const { Settings } = await load("views/Settings.tsx");
    const { Onboarding } = await load("views/Onboarding.tsx");
    const { DisplayMenu } = await load("views/reader/Display.tsx");
    const { DiscoverView } = await load("views/Discover.tsx");
    const { ChatThread } = await load("views/chat/ChatThread.tsx");
    const { useChat } = await load("lib/chat.ts");
    const { useDiscover } = await load("lib/discover.ts");
    const render = (view, props = {}) => renderToStaticMarkup(createElement(view, props));
    globalThis.document = { documentElement: {} };
    setUiLang("en");
    delete globalThis.document;
    // Zustand SSR reads the initial snapshot. Only mutate these test-local stores.
    Object.assign(useApp.getInitialState(), { settings: { ...useApp.getState().settings, ui_lang: "en", lang: "fr", langs: "fr,he,zh" } });
    const onboardingHtml = render(Onboarding);
    assert.match(onboardingHtml, /Get started/);
    assert.doesNotMatch(onboardingHtml, /Français|Interface language|\b(?:Lumen|Umbra)\b/i);
    for (const settingsTab of ["general", "reading", "langs", "voice", "discover", "podcasts", "videos", "lingq", "ai", "backup", "storage", "about", "profile"]) {
      Object.assign(useApp.getInitialState(), { settingsTab });
      const html = render(Settings);
      assert.equal(html.match(/role="tab"/g)?.length, 7, settingsTab);
      assert.doesNotMatch(html, /\b(?:Lumen|Umbra|Ulysse Rives)\b/i);
      if (settingsTab === "general") {
        assert.doesNotMatch(html, /Interface language|Français/);
      }
      if (settingsTab === "profile") {
        assert.match(html, /Monogram/);
        assert.match(html, /Glass/);
        assert.match(html, /Prism/);
        assert.match(html, /Mist/);
        assert.doesNotMatch(html, /Another light|\b(?:Dawn|Halo|Aurora|Night)\b/);
      }
      if (settingsTab === "reading") {
        assert.match(html, /Translate the sentence/);
        assert.doesNotMatch(html, /type="range"|Page color/);
      }
      if (settingsTab === "ai") {
        assert.match(html, /ChatGPT Plus or Pro/);
        assert.match(html, /Recommended/);
        assert.match(html, /Tutor · Insight/);
        assert.match(html, /Tutor · Explore/);
        assert.doesNotMatch(html, /Pages ahead/);
      }
    }
    const display = { open: true, onClose() {}, lang: "he", media: true, onPlaybackHost() {} };
    assert.match(render(DisplayMenu, display), /reader-font/);
    assert.equal(render(DisplayMenu, { ...display, open: false }), "");
    Object.assign(useDiscover.getInitialState(), { feeds: { fr: { refreshed_at: 1, items: [
      { id: "1", shelf: "music", kind: "audio", url: "https://example.invalid/", track: "Sample song", title: "Test", source_name: "Test", artist: "Sample" },
    ] } } });
    assert.match(render(DiscoverView), /Sample song/);
    const row = { key: "mer", word: "mer", sentence: "La mer est calme.", meaning: "sea", reading: "", note: "" };
    for (const prefix of ["milah", "umbra"]) {
      Object.assign(useChat.getInitialState(), { lang: "fr", thread: { chat: { id: 1 }, messages: [
        { id: 1, role: "assistant", content: "```" + prefix + "-practice\n" + JSON.stringify([row]) + "\n```" },
      ] } });
      const round = render(ChatThread);
      assert.match(round, /La ＿＿＿ est calme/);
      assert.match(round, /Copy for ChatGPT/);
    }
  } finally {
    await vite.close();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

test("local models preload serially, skipping known words and counting usable glosses only", async () => {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const load = file => vite.ssrLoadModule("/src/" + file);
    const { recommendedProfile, PROFILES } = await load("lib/profiles.ts");
    assert.deepEqual([0, 4, 8, 16, 24, 64].map(gb => recommendedProfile(gb * 1024 ** 3)),
      ["balanced", "light", "balanced", "balanced", "max", "max"]);
    const { initApi } = await load("lib/api.ts");
    const api = await initApi();
    const { useApp } = await load("lib/store.ts");
    const { preloadChapterTranslations } = await load("views/reader/pagePreload.ts");
    const models = (await api.modelsList()).filter(m => m.kind === "llm");
    for (const p of PROFILES) assert.ok(models.some(m => m.id === p.llm));
    api.lessonOpen = async () => ({
      lesson: { text: "El gato duerme", lang: "es" },
      tokens: ["El", "gato", "duerme"].map((t, i) => ({
        t, k: t.toLowerCase(), w: true, s: [0, 3, 8][i], e: [2, 7, 14][i],
      })),
      terms: { el: { status: 4 }, gato: { status: 1 } },
    });
    api.preloadWordBatch = () => assert.fail("local chapter requested a cloud batch");
    for (const m of models) {
      useApp.setState({ settings: { llm_model: m.id, translation_preload_engine: "local" } });
      let running = false;
      const seen = [];
      api.aiWord = async (lang, word, sentence, _stream, preload, opts) => {
        assert.equal(running, false);
        running = true;
        assert.equal(lang, "es");
        assert.equal(sentence, "El gato duerme");
        assert.ok(preload && opts.localOnly && opts.shortGloss);
        seen.push(word);
        await Promise.resolve();
        running = false;
        return { translation: word === "gato" ? "cat" : "…" };
      };
      const progress = [];
      const result = await preloadChapterTranslations(1, "local", n => progress.push(n));
      assert.deepEqual(result, { done: 1, total: 2 });
      assert.deepEqual(progress, [0, 1, 1]);
      assert.deepEqual(seen, ["gato", "duerme"]);
    }
  } finally {
    await vite.close();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("unified Tutor separates occurrences, shares in-flight batches and renders three sections", async () => {
  const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, logLevel: "silent" });
  try {
    const { WordPanel } = await vite.ssrLoadModule("/src/views/reader/WordPanel.tsx");
    const { useApp } = await vite.ssrLoadModule("/src/lib/store.ts");
    const { initApi } = await vite.ssrLoadModule("/src/lib/api.ts");
    const { requestExplanationBatch, requestExplanation, cachedExplanationMemory, collectPreloadTargets } =
      await vite.ssrLoadModule("/src/views/reader/pagePreload.ts");
    const mock = await initApi();
    const sentence = "很方便，方便吗？";
    const word = "方便";
    const line = (text, reading, translation) => ({ text, reading, translation });
    const answer = { reading: "fāngbiàn", meaning: "must never replace the gloss", compact: true,
      vocabulary: { chunks: [line("很方便", "hěn fāngbiàn", "very convenient")], relatives: [], forms: [] },
      examples: [line("不方便", "bù fāngbiàn", "inconvenient")],
      parts: [line("方", "fāng", "way"), line("便", "biàn", "convenient")] };
    let s = 0;
    const tokens = ["很", word, "，", word, "吗", "？"].map(t => ({ s, t, k: t, w: !/[，？]/.test(t), e: s += t.length }));
    const targets = [...collectPreloadTargets(sentence, tokens, 0, tokens.length, {}, false).values()].filter(t => t.selection === word);
    assert.deepEqual(targets.map(t => t.offset), [1, 4]);
    let calls = 0;
    mock.explainPageBatch = async (lang, rows, mode) => {
      calls++;
      assert.equal(mode, "unified");
      assert.equal(rows.length, 2);
      return [answer, { ...answer, reading: "second" }];
    };
    mock.explainSelection = () => assert.fail("Unnecessary single request");
    const batch = requestExplanationBatch("zh", targets, "unified");
    const first = await requestExplanation("zh", word, sentence, "convenient", "unified", 1);
    await batch;
    assert.equal(first, answer);
    assert.equal(cachedExplanationMemory("zh", word, sentence, "unified", 4).reading, "second");
    await requestExplanationBatch("zh", targets, "unified");
    assert.equal(calls, 1);
    const render = () => renderToStaticMarkup(createElement(WordPanel, { lang: "zh", terms: {}, encounters: 2,
      sel: { surface: word, sentence, before: "很", after: "，方便吗？", key: word, tokenIndex: 1, words: 1, isPhrase: false } }));
    const html = render();
    for (const text of ["In this context", "Common patterns", "Word structure", "hěn fāngbiàn", "inconvenient", "way", "2 encounters"]) assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /must never replace|>Insight<|>Explore</);
    // Zustand server rendering reads the initial snapshot.
    useApp.getInitialState().settings.reader_show_tutor = "0";
    assert.doesNotMatch(render(), /Common patterns|Word structure|data-tutor-word-btn/);
  } finally { await vite.close(); }
});

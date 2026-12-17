import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { setTimeout as delay } from "node:timers/promises";
import { runTutorQueue } from "../src/views/reader/tutorQueue.ts";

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
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const published = [];
    mock.explainPageBatch = async (lang, rows, mode, signal, onRow) => {
      calls++;
      assert.equal(mode, "unified");
      assert.equal(rows.length, 2);
      onRow(0, answer);
      await gate;
      return [answer, { ...answer, reading: "second" }];
    };
    mock.explainSelection = () => assert.fail("Unnecessary single request");
    const batch = requestExplanationBatch("zh", targets, "unified", undefined, index => published.push(index));
    let first;
    const click = requestExplanation("zh", word, sentence, "convenient", "unified", 1).then(row => { first = row; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(first, answer);
    assert.deepEqual(published, [0]);
    release();
    await Promise.all([batch, click]);
    assert.deepEqual(published, [0, 1]);
    assert.equal(cachedExplanationMemory("zh", word, sentence, "unified", 4).reading, "second");
    await requestExplanationBatch("zh", targets, "unified");
    assert.equal(calls, 1);
    const interrupted = targets.map(row => ({ ...row, sentence: sentence + "！" }));
    mock.explainPageBatch = async (_, rows, mode, signal, onRow) => {
      onRow(0, answer);
      throw new Error("offline");
    };
    await assert.rejects(requestExplanationBatch("zh", interrupted, "unified"), /offline/);
    mock.explainPageBatch = async (_, rows) => {
      assert.deepEqual(rows, [interrupted[1]]);
      return [answer];
    };
    assert.deepEqual(await requestExplanationBatch("zh", interrupted, "unified"), [answer, answer]);
    const render = () => renderToStaticMarkup(createElement(WordPanel, { lang: "zh", terms: {}, encounters: 2,
      sel: { surface: word, sentence, before: "很", after: "，方便吗？", key: word, tokenIndex: 1, words: 1, isPhrase: false } }));
    const html = render();
    for (const text of ["In this context", "Common patterns", "Word structure", "hěn fāngbiàn", "inconvenient", "way", "2 encounters"]) assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /must never replace|>Insight<|>Explore</);

    // Rich Mandarin breakdown: expression + nested constituent breakdown + context note + productive patterns + compound structure.
    const rich = {
      reading: "bùnéng",
      meaning: "must never overwrite",
      compact: true,
      vocabulary: { chunks: [line("不能用了", "bùnéng yòng le", "can no longer be used")], relatives: [], forms: [] },
      context_parts: [line("不能", "bùnéng", "cannot"), line("用", "yòng", "use"), line("了", "le", "change of state")],
      insight: "了 signals a new state: usable before, no longer usable now.",
      examples: [
        line("能不能", "néng bu néng", "can you…?"),
        line("不能……了", "bùnéng … le", "can no longer…"),
        line("能够", "nénggòu", "be able to"),
      ],
      parts: [line("不", "bù", "not"), line("能", "néng", "be able to")],
      usage: "不 negates 能.",
    };
    const richHtml = renderToStaticMarkup(createElement(WordPanel, {
      lang: "zh",
      terms: { 用: { lang: "zh", term: "用", status: 1, translation: "use", note: "", lemma: "", context: "", created_at: 0, updated_at: 0 } },
      encounters: 3,
      preparedTranslation: { translation: "cannot", note: "", cached: true, preloaded: true },
      preparedTutor: rich,
      sel: { surface: "不能", sentence: "这台空调不能用了。", before: "这台空调", after: "用了。", key: "不能", tokenIndex: 2, words: 1, isPhrase: false },
    }));
    for (const text of [
      "word-context-breakdown", "不能用了", "can no longer be used", "change of state",
      "signals a new state", "能不能", "不能……了", "能够", "be able to", "不 negates 能.",
      "data-status=\"learning\"", "data-status=\"new\"",
    ]) {
      assert.ok(richHtml.includes(text), `missing in rich sidebar: ${text}`);
    }
    assert.doesNotMatch(richHtml, /must never overwrite/);
    // Zustand server rendering reads the initial snapshot.
    useApp.getInitialState().settings.reader_show_tutor = "0";
    assert.doesNotMatch(render(), /Common patterns|Word structure|data-tutor-word-btn/);
  } finally { await vite.close(); }
});

test("48-word preload publishes early and bounds parallel generation at six requests", async () => {
  const words = Array.from({ length: 48 }, (_, index) => index);
  let active = 0, peak = 0;
  async function generate(group, publish) {
    peak = Math.max(peak, ++active);
    await delay(4);
    for (const word of group) {
      await delay(8);
      publish(word);
    }
    active--;
  }
  const start = performance.now();
  // Previously there was one request and the first word waited for the whole batch.
  await generate(words, () => {});
  const split = performance.now();
  const seen = [], starts = [];
  let first;
  await runTutorQueue(words, true, new AbortController(), group => {
    assert.equal(group.length, 8);
    starts.push(group[0]);
    return generate(group, word => {
      first ??= performance.now();
      seen.push(word);
    });
  });
  const end = performance.now();
  console.log("Mock 48 words (ms), previous first/all", Math.round(split - start),
    "streamed first", Math.round(first - split), "all", Math.round(end - split));
  assert.deepEqual(starts, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(seen.sort((a, b) => a - b), words);
  assert.equal(peak, 6);
});

test("Tutor drains uneven windows exactly once and keeps local inference serial", async () => {
  const words = Array.from({ length: 103 }, (_, i) => i);
  for (const online of [true, false]) {
    const seen = [];
    let active = 0;
    await runTutorQueue(words, online, new AbortController(), async group => {
      assert.ok(++active <= (online ? 6 : 1));
      assert.ok(group.length <= (online ? 8 : 3));
      await Promise.resolve();
      seen.push(...group);
      active--;
    });
    assert.deepEqual(seen.sort((a, b) => a - b), words);
  }
});

test("Tutor stops outstanding requests on user cancellation or provider failure", async () => {
  for (const failed of [false, true]) {
    const controller = new AbortController();
    let started = 0, stopped = 0;
    const job = runTutorQueue(Array.from({ length: 96 }, (_, i) => i), true, controller, async group => {
      started++;
      if (failed && group[0] === 0) throw new Error("rate limit");
      await new Promise(resolve => controller.signal.addEventListener("abort", resolve, { once: true }));
      stopped++;
      controller.signal.throwIfAborted();
    });
    if (failed) await assert.rejects(job, /rate limit/);
    else {
      controller.abort();
      await job;
    }
    assert.equal(started, 6);
    assert.equal(stopped, failed ? 5 : 6);
  }
});

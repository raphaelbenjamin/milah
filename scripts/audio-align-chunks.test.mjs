import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

async function loadChunksModule() {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: "automatic" },
  });
  const mod = await vite.ssrLoadModule("/src/views/reader/audioAlignChunks.ts");
  return { mod, close: () => vite.close() };
}

function makeTimedSentences(count, secsPerSentence = 8, script = "latin") {
  const tokens = [];
  const timings = [];
  let pos = 0;
  let t = 0;
  for (let s = 0; s < count; s++) {
    const words = script === "zh"
      ? ["今天", "天气", "真的", "很好", "我们", "去", "公园"]
      : ["The", "quick", "brown", "fox", "jumps", "over", "fence"];
    const step = secsPerSentence / words.length;
    for (let w = 0; w < words.length; w++) {
      const text = words[w];
      const start = pos;
      const end = pos + text.length;
      tokens.push({ t: text, w: true, k: text.toLowerCase(), s: start, e: end });
      timings.push([start, end, Number(t.toFixed(2)), Number((t + step * 0.9).toFixed(2))]);
      pos = end;
      t += step;
      if (script !== "zh" && w < words.length - 1) {
        tokens.push({ t: " ", w: false, k: "", s: pos, e: pos + 1 });
        pos += 1;
      }
    }
    const punct = script === "zh" ? "。" : ". ";
    tokens.push({ t: punct, w: false, k: "", s: pos, e: pos + punct.length });
    pos += punct.length;
  }
  return { tokens, timings, totalChars: pos };
}

test("buildAlignChunks partitions Latin and Mandarin lessons into ~22 s sentence-aligned chunks", async () => {
  const { mod, close } = await loadChunksModule();
  try {
    for (const script of ["latin", "zh"]) {
      const { tokens, timings } = makeTimedSentences(12, 8, script); // 96 s total
      const chunks = mod.buildAlignChunks(tokens, timings, 22);
      assert.ok(chunks.length >= 3 && chunks.length <= 5, `${script}: expected 3-5 chunks, got ${chunks.length}`);
      for (let i = 0; i < chunks.length; i++) {
        assert.equal(chunks[i].index, i);
        assert.ok(chunks[i].endChar > chunks[i].startChar);
        assert.ok(chunks[i].approxEndSec > chunks[i].approxStartSec);
        if (i > 0) {
          assert.ok(chunks[i].startChar >= chunks[i - 1].endChar, "chunks must not overlap in UTF-16 offsets");
          assert.ok(chunks[i].startToken === chunks[i - 1].endToken, "chunks must partition sentence spans seamlessly");
        }
      }
    }
  } finally {
    await close();
  }
});

test("pickNextAlignChunk enforces Minecraft render-distance priority [C, C+1, C+2] and skips failed chunks", async () => {
  const { mod, close } = await loadChunksModule();
  try {
    const { tokens, timings } = makeTimedSentences(20, 8, "zh");
    const chunks = mod.buildAlignChunks(tokens, timings, 22);
    assert.ok(chunks.length >= 6);

    const aligned = new Set();
    const failed = new Set();

    // At chunk 1: prioritizes 1 -> 2 -> 3, then stops (does NOT touch 4).
    assert.equal(mod.pickNextAlignChunk(chunks, 1, aligned, failed, 2)?.index, 1);
    aligned.add(1);
    assert.equal(mod.pickNextAlignChunk(chunks, 1, aligned, failed, 2)?.index, 2);
    failed.add(2); // backoff on failed chunk 2
    assert.equal(mod.pickNextAlignChunk(chunks, 1, aligned, failed, 2)?.index, 3);
    aligned.add(3);
    assert.equal(mod.pickNextAlignChunk(chunks, 1, aligned, failed, 2), null);

    // Seeking ("teleporting") to chunk 5 immediately prioritizes chunk 5.
    assert.equal(mod.pickNextAlignChunk(chunks, 5, aligned, failed, 2)?.index, 5);
  } finally {
    await close();
  }
});

test("computeChunkClipHint chains measured drift from previous aligned chunk and uses wider search on cold seek", async () => {
  const { mod, close } = await loadChunksModule();
  try {
    const { tokens, timings } = makeTimedSentences(15, 8, "zh");
    const chunks = mod.buildAlignChunks(tokens, timings, 22);
    const anchors = new Map();

    // Cold unanchored chunk 2: generous +/-10 s window around approxStart..approxEnd.
    const cold = mod.computeChunkClipHint(chunks, 2, anchors, 200);
    assert.ok(cold);
    assert.equal(cold[0], Math.max(0, Number((chunks[2].approxStartSec - 10).toFixed(2))));
    assert.equal(cold[1], Number((chunks[2].approxEndSec + 10).toFixed(2)));

    // After chunk 2 aligns with +14 s drift, chunk 3 chains directly from chunk 2's alignedEnd - 2.5 s.
    anchors.set(2, {
      alignedStart: chunks[2].approxStartSec + 14,
      alignedEnd: chunks[2].approxEndSec + 14,
      driftSec: 14,
    });
    const chained = mod.computeChunkClipHint(chunks, 3, anchors, 200);
    assert.ok(chained);
    assert.equal(chained[0], Number((chunks[2].approxEndSec + 14 - 2.5).toFixed(2)));
    assert.ok(chained[1] > chained[0] + 20 && chained[1] <= 200);
  } finally {
    await close();
  }
});

test("aligned chunk ledger round-trips compact ranges and invalidates on fingerprint change", async () => {
  const { mod, close } = await loadChunksModule();
  try {
    const fp = mod.alignLessonFingerprint(12345, 42);
    const encoded = mod.encodeAlignedChunks(fp, new Set([0, 1, 2, 3, 7, 10, 11]));
    assert.equal(encoded, "v1:12345:42|0-3,7,10-11");
    const decoded = mod.decodeAlignedChunks(encoded, fp);
    assert.deepEqual([...decoded].sort((a, b) => a - b), [0, 1, 2, 3, 7, 10, 11]);
    // Different lesson length invalidates cache cleanly.
    assert.equal(mod.decodeAlignedChunks(encoded, mod.alignLessonFingerprint(99999, 42)).size, 0);
  } finally {
    await close();
  }
});

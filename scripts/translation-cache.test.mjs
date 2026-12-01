import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSentenceCacheKey,
  buildWordCacheKey,
  createTranslationCache,
} from "../src/views/reader/translationCache.ts";

test("cache hit skips duplicate AI requests", async () => {
  const cache = createTranslationCache(10);
  const key = buildWordCacheKey({
    lang: "fr",
    surface: "lumière",
    sentence: "La lumière éclaire la pièce.",
    engineKey: "fr:local",
  });
  let calls = 0;
  const first = await cache.dedupeWord(key, async () => {
    calls++;
    return { translation: "light", note: "noun", cached: false };
  });
  const second = await cache.dedupeWord(key, async () => {
    calls++;
    return { translation: "should not run", note: "", cached: false };
  });
  assert.equal(calls, 1);
  assert.equal(first.translation, "light");
  assert.equal(second.translation, "light");
});

test("in-flight requests are deduplicated across rapid duplicate triggers", async () => {
  const cache = createTranslationCache(10);
  const key = buildSentenceCacheKey({
    lang: "he",
    selection: "זהו משפט ארוך מאוד לבדיקה",
    engineKey: "en:gpt",
  });
  const deferred = Promise.withResolvers();
  let calls = 0;
  const loader = () => {
    calls++;
    return deferred.promise;
  };
  const p1 = cache.dedupeSentence(key, loader);
  const p2 = cache.dedupeSentence(key, loader);
  assert.equal(calls, 1);
  assert.equal(cache.stats().pendingSentences, 1);
  deferred.resolve("This is a very long sentence for testing");
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1, "This is a very long sentence for testing");
  assert.equal(r2, "This is a very long sentence for testing");
  assert.equal(cache.stats().pendingSentences, 0);
  assert.equal(cache.stats().sentences, 1);
});

test("failed AI request is neither cached nor stuck in-flight", async () => {
  const cache = createTranslationCache(10);
  const key = buildWordCacheKey({
    lang: "zh",
    surface: "书",
    sentence: "我喜欢看书。",
    engineKey: "en:local",
  });
  let attempt = 0;
  await assert.rejects(() =>
    cache.dedupeWord(key, async () => {
      attempt++;
      throw new Error("network timeout");
    }),
  );
  assert.equal(cache.getCachedWord(key), undefined);
  assert.equal(cache.stats().pendingWords, 0);

  const retried = await cache.dedupeWord(key, async () => {
    attempt++;
    return { translation: "book", note: "noun", cached: false };
  });
  assert.equal(attempt, 2);
  assert.equal(retried.translation, "book");
});

test("LRU capacity evicts the oldest entry", () => {
  const cache = createTranslationCache(2);
  const k1 = buildWordCacheKey({ lang: "fr", surface: "un", sentence: "un", engineKey: "e" });
  const k2 = buildWordCacheKey({ lang: "fr", surface: "deux", sentence: "deux", engineKey: "e" });
  const k3 = buildWordCacheKey({ lang: "fr", surface: "trois", sentence: "trois", engineKey: "e" });
  cache.setCachedWord(k1, { translation: "one", note: "", cached: false });
  cache.setCachedWord(k2, { translation: "two", note: "", cached: false });
  // Touch k1 so k2 becomes least-recently-used
  assert.equal(cache.getCachedWord(k1)?.translation, "one");
  cache.setCachedWord(k3, { translation: "three", note: "", cached: false });
  assert.equal(cache.getCachedWord(k2), undefined);
  assert.equal(cache.getCachedWord(k1)?.translation, "one");
  assert.equal(cache.getCachedWord(k3)?.translation, "three");
});

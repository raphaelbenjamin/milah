import type { WordAnswer } from "../../lib/types";

const DEFAULT_MAX_ENTRIES = 500;

class BoundedLru<T> {
  private map = new Map<string, T>();
  private readonly max: number;

  constructor(max = DEFAULT_MAX_ENTRIES) {
    this.max = max;
  }

  get(key: string): T | undefined {
    const val = this.map.get(key);
    if (val === undefined) return undefined;
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, value: T): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

export function createTranslationCache(maxEntries = DEFAULT_MAX_ENTRIES) {
  const wordCache = new BoundedLru<WordAnswer>(maxEntries);
  const sentenceCache = new BoundedLru<string>(maxEntries);
  const pendingWords = new Map<string, Promise<WordAnswer>>();
  const pendingSentences = new Map<string, Promise<string>>();

  function getCachedWord(key: string): WordAnswer | undefined {
    return wordCache.get(key);
  }

  function setCachedWord(key: string, value: WordAnswer): void {
    if (!value.translation?.trim()) return;
    wordCache.set(key, value);
  }

  function getCachedSentence(key: string): string | undefined {
    return sentenceCache.get(key);
  }

  function setCachedSentence(key: string, value: string): void {
    if (!value.trim()) return;
    sentenceCache.set(key, value);
  }

  function dedupeWord(key: string, load: () => Promise<WordAnswer>): Promise<WordAnswer> {
    const hit = getCachedWord(key);
    if (hit) return Promise.resolve(hit);
    const active = pendingWords.get(key);
    if (active) return active;
    const req = load()
      .then((res) => {
        setCachedWord(key, res);
        return res;
      })
      .finally(() => {
        pendingWords.delete(key);
      });
    pendingWords.set(key, req);
    return req;
  }

  function dedupeSentence(key: string, load: () => Promise<string>): Promise<string> {
    const hit = getCachedSentence(key);
    if (hit !== undefined) return Promise.resolve(hit);
    const active = pendingSentences.get(key);
    if (active) return active;
    const req = load()
      .then((res) => {
        setCachedSentence(key, res);
        return res;
      })
      .finally(() => {
        pendingSentences.delete(key);
      });
    pendingSentences.set(key, req);
    return req;
  }

  function clear(): void {
    wordCache.clear();
    sentenceCache.clear();
    pendingWords.clear();
    pendingSentences.clear();
  }

  function stats() {
    return {
      words: wordCache.size,
      sentences: sentenceCache.size,
      pendingWords: pendingWords.size,
      pendingSentences: pendingSentences.size,
    };
  }

  return {
    getCachedWord,
    setCachedWord,
    getCachedSentence,
    setCachedSentence,
    dedupeWord,
    dedupeSentence,
    clear,
    stats,
  };
}

export const readerTranslationCache = createTranslationCache();

export function buildWordCacheKey(parts: {
  lang: string;
  surface: string;
  sentence: string;
  engineKey: string;
  batchOffset?: number;
}): string {
  return JSON.stringify([
    parts.lang,
    parts.surface.trim(),
    parts.sentence.trim(),
    parts.engineKey,
    parts.batchOffset ?? null,
  ]);
}

export function buildSentenceCacheKey(parts: {
  lang: string;
  selection: string;
  engineKey: string;
}): string {
  return JSON.stringify([parts.lang, parts.selection.trim(), parts.engineKey]);
}

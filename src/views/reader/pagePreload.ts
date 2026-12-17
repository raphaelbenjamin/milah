import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { onlineState } from "../../lib/online";
import { useApp } from "../../lib/store";
import { sentenceBounds } from "../../lib/tokenize";
import type { Explanation, LangCode, SentenceTutor, Term, Token, TutorDepth, WordAnswer } from "../../lib/types";
import { compactWordGloss } from "./wordGloss";

export function pageWordKey(selection: string, sentence: string, offset?: number) {
  return JSON.stringify(offset === undefined ? [selection.trim(), sentence] : [selection.trim(), sentence, offset]);
}

export function selectionContext(text: string, tokens: Token[], first: number, last: number) {
  const [start, end] = sentenceBounds(tokens, first);
  const sentenceStart = tokens[start]?.s ?? 0;
  const sentenceEnd = tokens[Math.max(end, sentenceBounds(tokens, last)[1]) - 1]?.e ?? 0;
  return {
    sentenceStart, sentenceEnd, sentence: text.slice(sentenceStart, sentenceEnd).replace(/\s+/g, " ").trim(),
    offset: text.slice(sentenceStart, tokens[first]?.s ?? sentenceStart).replace(/\s+/g, " ").trimStart().length,
  };
}

const pending = new Map<string, Promise<Explanation>>();
const explanationCache = new Map<string, Explanation>();
const pendingSentence = new Map<string, Promise<SentenceTutor>>();
const sentenceCache = new Map<string, SentenceTutor>();
type Target = { selection: string; sentence: string; offset: number; requireReading?: boolean };
export type WordLookupOptions = { localOnly?: boolean; batchOffset?: number; shortGloss?: boolean };
export type TranslationPreloadEngine = "local" | "chatgpt";

export function translationPreloadCount(settings: Record<string, string>) {
  return settings.translation_preload_ahead ?? (settings.translation_preload_engine === "chatgpt" ? "20" : "5");
}

const tutorKeys = {
  quick: { engine: "online_explain_engine", model: "online_model_chatgpt_explain", scope: "tutor_preload_ahead", auto: "tutor_preload_on_open" },
  deep: { engine: "online_deep_explain_engine", model: "online_model_chatgpt_deep_explain", scope: "tutor_deep_preload_scope", auto: "tutor_deep_preload_on_open" },
};

export function tutorDepthLabel(depth: TutorDepth) {
  return depth === "quick" ? t("Éclairage", "Insight") : t("Explorer", "Explore");
}

export function tutorPreferences(settings: Record<string, string>, depth: TutorDepth) {
  const keys = tutorKeys[depth];
  const engine: TranslationPreloadEngine = (settings[keys.engine] ?? settings.online_explain_engine) === "chatgpt" ? "chatgpt" : "local";
  return {
    keys, engine,
    model: settings[keys.model] || settings.online_model_chatgpt_explain || settings.online_model_chatgpt,
    scope: settings[keys.scope] ?? (depth === "deep" ? "0" : engine === "chatgpt" ? "3" : "1"),
    auto: settings[keys.auto] === "1",
  };
}

export function tutorSettingsKey(settings: Record<string, string>, lang: LangCode, depth: TutorDepth = "quick") {
  const { engine, model } = tutorPreferences(settings, depth);
  return JSON.stringify([depth, settings.ui_lang, engine, engine === "chatgpt" ? model : settings.llm_model, settings[`level_${lang}`]]);
}

function sentenceTutorKey(lang: LangCode, sentence: string) {
  return JSON.stringify([lang, sentence.trim(), tutorSettingsKey(useApp.getState().settings, lang)]);
}

function remember<T>(cache: Map<string, T>, key: string, value: T) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > 768) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return value;
}

export function cachedSentenceTutor(lang: LangCode, sentence: string): SentenceTutor | null {
  return sentenceCache.get(sentenceTutorKey(lang, sentence)) ?? null;
}

export function requestSentenceTutor(lang: LangCode, sentence: string): Promise<SentenceTutor> {
  const key = sentenceTutorKey(lang, sentence);
  const hit = sentenceCache.get(key);
  if (hit) return Promise.resolve(hit);
  const current = pendingSentence.get(key);
  if (current) return current;
  const request = api().tutorSentence(lang, sentence).then((res) => {
    if (!res) throw new Error(t("L’analyse de la phrase est incomplète.", "The sentence breakdown is incomplete."));
    return remember(sentenceCache, key, res);
  }).finally(() => pendingSentence.delete(key));
  pendingSentence.set(key, request);
  return request;
}

function explanationKey(lang: LangCode, selection: string, sentence: string, depth?: TutorDepth) {
  return JSON.stringify([lang, pageWordKey(selection, sentence), depth, tutorSettingsKey(useApp.getState().settings, lang, depth)]);
}

export function cachedExplanationMemory(lang: LangCode, selection: string, sentence: string, depth?: TutorDepth): Explanation | null {
  return explanationCache.get(explanationKey(lang, selection, sentence, depth)) ?? null;
}

const explanationPeeks = new Map<string, Promise<Explanation | null>>();

export function readCachedExplanation(lang: LangCode, selection: string, sentence: string, depth?: TutorDepth) {
  const key = explanationKey(lang, selection, sentence, depth);
  const hit = explanationCache.get(key);
  if (hit) return Promise.resolve(hit);
  const current = explanationPeeks.get(key);
  if (current) return current;
  const request = api().cachedExplanation(lang, selection, sentence, depth).then((row) =>
    explanationCache.get(key) ?? (row && remember(explanationCache, key, row)),
  ).finally(() => explanationPeeks.delete(key));
  explanationPeeks.set(key, request);
  return request;
}

export function requestExplanation(lang: LangCode, selection: string, sentence: string, contextualTranslation?: string, depth?: TutorDepth, offset?: number): Promise<Explanation> {
  const key = explanationKey(lang, selection, sentence, depth);
  const hit = explanationCache.get(key);
  if (hit && (depth || hit.expanded)) return Promise.resolve(hit);
  const current = pending.get(key);
  if (current) return current.then((answer) =>
    !depth && answer.compact && explanationKey(lang, selection, sentence, depth) === key ? requestExplanation(lang, selection, sentence, contextualTranslation, depth, offset) : answer,
  );
  const request = api().explainSelection(lang, selection, sentence, contextualTranslation, depth, offset)
    .then((res) => remember(explanationCache, key, res))
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

export async function requestExplanationBatch(lang: LangCode, targets: (Omit<Target, "offset"> & { offset?: number })[], depth?: TutorDepth, signal?: AbortSignal) {
  const keys = targets.map(({ selection, sentence, requireReading }) =>
    explanationKey(lang, selection, sentence, depth) + (requireReading ? ":quiz" : ""));
  const missing = new Map<string, (typeof targets)[number]>();
  const slots = keys.map((key, index) => {
    const hit = explanationCache.get(key);
    if (hit && (!targets[index].requireReading || hit.reading)) return Promise.resolve(hit);
    return pending.get(key);
  });
  targets.forEach((target, index) => {
    if (!slots[index]) missing.set(keys[index], target);
  });
  const batch = missing.size ? api().explainPageBatch(lang, [...missing.values()], depth, signal) : null;
  if (batch) {
    [...missing.keys()].forEach((key, slot) => {
      const promise = batch.then((rows) => {
        const row = rows[slot];
        if (!row) throw new Error(t("Cette explication est incomplète. Réessayez.", "This explanation was incomplete. Try again."));
        return remember(explanationCache, key, row);
      }).finally(() => pending.delete(key));
      pending.set(key, promise);
    });
  }
  const answers = Promise.all(keys.map((key, index) => (slots[index] ?? pending.get(key))?.catch(() => null) ?? null));
  if (batch) await batch;
  return answers;
}

export function translationSettingsKey(settings: Record<string, string>) {
  const online = onlineState(settings);
  return JSON.stringify([settings.ui_lang, settings.llm_model, online.words, online.provider.id, online.model, online.ready]);
}

const pendingTranslations = new Map<string, Promise<WordAnswer>>();
function translationKey(lang: LangCode, word: string, sentence: string, options: WordLookupOptions) {
  const settings = useApp.getState().settings;
  const local = options.localOnly || !onlineState(settings).words;
  const engine = local ? [settings.ui_lang, settings.llm_model] : translationSettingsKey(settings);
  const model = options.batchOffset === undefined ? undefined
    : settings.online_model_chatgpt_preload || settings.online_model_chatgpt;
  return JSON.stringify([lang, pageWordKey(word, sentence, options.batchOffset), engine, model, options.shortGloss === true]);
}

export function pendingTranslation(lang: LangCode, word: string, sentence: string, options: WordLookupOptions = {}) {
  return pendingTranslations.get(translationKey(lang, word, sentence, options))
    ?? (options.localOnly && options.batchOffset !== undefined
      ? pendingTranslations.get(translationKey(lang, word, sentence, { localOnly: true, shortGloss: options.shortGloss })) : undefined);
}

export function requestWordPreload(lang: LangCode, word: string, sentence: string, options: WordLookupOptions = {}) {
  const key = translationKey(lang, word, sentence, options);
  const current = pendingTranslations.get(key);
  if (current) return current;
  const request = api().aiWord(lang, word, sentence, () => {}, true, options).finally(() => pendingTranslations.delete(key));
  pendingTranslations.set(key, request);
  return request;
}

export async function readPreloadedWord(lang: LangCode, word: string, sentence: string, batchOffset?: number) {
  const answer = await api().aiWord(lang, word, sentence, () => {}, true, {
    localOnly: true, batchOffset, cachedOnly: true, shortGloss: true,
  }).catch(() => undefined);
  return compactWordGloss(answer?.translation) ? answer : undefined;
}

const requestLocalPreload = (lang: LangCode, word: string, sentence: string) =>
  requestWordPreload(lang, word, sentence, { localOnly: true });
const requestChatGptPreload = (lang: LangCode, targets: Target[]) => api().preloadWordBatch(lang, targets);

export function collectPreloadTargets(text: string, tokens: Token[], start: number, end: number,
  terms: Record<string, Term>, translation: boolean, cached?: { has(key: string): boolean }, learningOnly = false,
  onOccurrence?: (index: number, key: string) => void) {
  const targets = new Map<string, Target>();
  let sentence = "";
  let sentenceEnd = start;
  let previousStart = 0;
  let offset = 0;
  for (let index = start; index < end; index++) {
    const token = tokens[index];
    if (!token?.w) continue;
    const status = terms[token.k]?.status;
    if ((status ?? 0) >= 4 || (learningOnly && !status)) continue;
    const selection = text.slice(token.s, token.e).replace(/\s+/g, " ");
    if (index >= sentenceEnd) {
      const [first, last] = sentenceBounds(tokens, index);
      const sentenceStart = tokens[first]?.s ?? 0;
      sentenceEnd = last;
      sentence = text.slice(sentenceStart, tokens[last - 1]?.e ?? token.e).replace(/\s+/g, " ").trim();
      offset = text.slice(sentenceStart, token.s).replace(/\s+/g, " ").trimStart().length;
    } else if (!translation || sentence.length <= 16_000) {
      // The previous slice ended at the start of a word, so whitespace never spans both slices.
      offset += text.slice(previousStart, token.s).replace(/\s+/g, " ").length;
    }
    previousStart = token.s;
    if (translation && (Array.from(selection).length > 160 || sentence.length > 16_000)) continue;
    const key = pageWordKey(selection, sentence, translation ? offset : undefined);
    onOccurrence?.(index, key);
    if (!cached?.has(key)) targets.set(key, { selection, sentence, offset });
  }
  return targets;
}

export async function preloadChapterTranslations(
  lessonId: number,
  engine: TranslationPreloadEngine,
  onProgress?: (done: number, total: number) => void,
) {
  const { lesson, tokens, terms } = await api().lessonOpen(lessonId, true);
  const targets = [...collectPreloadTargets(lesson.text, tokens, 0, tokens.length, terms, true).values()];
  const batchSize = engine === "chatgpt" ? 300 : 1;
  let done = 0;
  onProgress?.(0, targets.length);
  for (let start = 0; start < targets.length; start += batchSize) {
    const group = targets.slice(start, start + batchSize);
    const results = engine === "chatgpt" ? await requestChatGptPreload(lesson.lang, group)
      : [await requestLocalPreload(lesson.lang, group[0].selection, group[0].sentence)];
    done += results.filter((result) => result?.translation.trim()).length;
    onProgress?.(done, targets.length);
  }
  return { done, total: targets.length };
}

export function usePagePreload<T>(scopeKey: string, load: (lang: LangCode, selection: string, sentence: string) => Promise<T>,
  loadBatch?: (lang: LangCode, targets: Target[], signal: AbortSignal) => Promise<(T | null)[]>,
  translation = false, batchSize = 300, learningOnly = false) {
  const active = useRef<AbortController | null>(null);
  const cached = useRef(new Set<string>());
  const [progress, setProgress] = useState<{ done: number; total: number; running: boolean; stopping?: boolean } | null>(null);
  const [answers, setAnswers] = useState<Record<string, T>>({});
  const toast = useApp((s) => s.toast);

  useLayoutEffect(() => {
    cached.current.clear();
    setProgress(null);
    setAnswers({});
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [scopeKey]);

  function stop() {
    if (!active.current) return;
    active.current?.abort();
    setProgress((previous) => previous && { ...previous, stopping: true });
  }

  const prepare = useCallback(async (lang: LangCode, text: string, tokens: Token[], start: number, end: number, terms: Record<string, Term>) => {
    if (active.current) return;
    const targets = collectPreloadTargets(text, tokens, start, end, terms, translation, cached.current, learningOnly);
    if (!targets.size) {
      setProgress(learningOnly ? { done: 0, total: 0, running: false } : null);
      return true;
    }
    const batch = new AbortController();
    active.current = batch;
    let done = 0;
    setProgress({ done, total: targets.size, running: true });
    try {
      const entries = [...targets];
      const size = loadBatch ? batchSize : 1;
      for (let i = 0; i < entries.length; i += size) {
        if (batch.signal.aborted) break;
        const group = entries.slice(i, i + size);
        const results = loadBatch ? await loadBatch(lang, group.map(([, target]) => target), batch.signal)
          : [await load(lang, group[0][1].selection, group[0][1].sentence)];
        if (active.current !== batch || (translation && batch.signal.aborted)) break;
        const ready: Record<string, T> = {};
        group.forEach(([key], slot) => {
          const answer = results[slot];
          if (answer == null) return;
          done++;
          cached.current.add(key);
          ready[key] = answer;
        });
        setAnswers((previous) => ({ ...previous, ...ready }));
        setProgress({ done, total: targets.size, running: true });
      }
      if (loadBatch && !batch.signal.aborted && done < targets.size) {
        const missing = targets.size - done;
        toast(translation
          ? t(`${missing} traductions manquent. Relancez le préchargement pour réessayer.`, `${missing} translations are missing. Run preload again to retry them.`)
          : t(`${missing} explications restent à préparer.`, `${missing} explanations still need preparation.`));
      }
      return true;
    } catch (error) {
      if (!batch.signal.aborted) toast(errorText(error), "error");
      return batch.signal.aborted;
    } finally {
      if (active.current === batch) {
        active.current = null;
        setProgress({ done, total: targets.size, running: false });
      }
    }
  }, [load, loadBatch, toast, translation, batchSize, learningOnly]);

  return { answers, progress, prepare, stop };
}

export function useTranslationLookahead({ scope, lessonId, engine, auto, defaultCount, lang, text, tokens, terms, pages, page, ready, blocked }: {
  scope: string;
  lessonId: number | null;
  engine: TranslationPreloadEngine;
  auto: boolean;
  defaultCount: number;
  lang: LangCode;
  text: string | undefined;
  tokens: Token[];
  terms: Record<string, Term>;
  pages: { start: number; end: number }[];
  page: number;
  ready: boolean;
  blocked: boolean;
}) {
  const batch = engine === "chatgpt";
  const job = usePagePreload(scope, requestLocalPreload, batch ? requestChatGptPreload : undefined, true);
  const [plan, setPlan] = useState<{ scope: string; count: number | null; from: number } | null>(null);
  const currentPlan = plan?.scope === scope ? plan : null;
  const attempted = useRef<string | null>(null);
  const autoStarted = useRef<number | null>(null);
  const generation = useRef(0);
  const startPlan = useCallback((count: number | null) => {
    generation.current++;
    attempted.current = null;
    setPlan({ scope, count, from: page });
  }, [scope, page]);

  useLayoutEffect(() => {
    setPlan(null);
    attempted.current = null;
    return () => { generation.current++; };
  }, [scope]);

  useEffect(() => {
    if (autoStarted.current !== lessonId) autoStarted.current = null;
    if (!auto || !ready || blocked || !text || lessonId === null || autoStarted.current === lessonId || currentPlan) return;
    autoStarted.current = lessonId;
    startPlan(defaultCount);
  }, [auto, ready, blocked, text, lessonId, currentPlan, startPlan, defaultCount]);

  const wholeLesson = currentPlan?.count === null;
  const from = batch ? currentPlan?.from ?? page : page;
  const start = wholeLesson ? 0 : pages[from]?.start;
  const end = wholeLesson ? tokens.length : pages[Math.min(from + (currentPlan?.count ?? 0), pages.length - 1)]?.end;
  useEffect(() => {
    if (!currentPlan || (!ready && !wholeLesson) || blocked || job.progress?.running || text === undefined ||
        start === undefined || end === undefined || start >= end) return;
    const window = `${start}:${end}`;
    if (attempted.current === window) return;
    attempted.current = window;
    const current = generation.current;
    void job.prepare(lang, text, tokens, start, end, terms).then((ok) => {
      if ((wholeLesson || batch || ok === false) && generation.current === current) setPlan(null);
    });
  }, [currentPlan, ready, blocked, job.progress?.running, job.prepare, lang, text, tokens, terms, start, end, batch, wholeLesson]);

  return {
    answers: job.answers,
    progress: job.progress,
    enabled: !!currentPlan,
    wholeLesson,
    startWholeLesson: () => {
      autoStarted.current = lessonId;
      startPlan(null);
    },
    start: (count: number) => {
      autoStarted.current = lessonId;
      startPlan(count);
    },
    stop: () => {
      generation.current++;
      setPlan(null);
      job.stop();
    },
  };
}

export function useTutorLookahead({ scope, lessonId, auto, count, depth, engine, acquire, lang, text, tokens, terms, pages, page, ready, blocked }: {
  scope: string;
  lessonId: number | null;
  auto: boolean;
  count: number | null;
  depth: TutorDepth;
  engine: TranslationPreloadEngine;
  acquire(depth: TutorDepth): (() => void) | null;
  lang: LangCode;
  text: string | undefined;
  tokens: Token[];
  terms: Record<string, Term>;
  pages: { start: number; end: number }[];
  page: number;
  ready: boolean;
  blocked: boolean;
}) {
  const loadBatch = useCallback((lang: LangCode, targets: Target[], signal: AbortSignal) =>
    requestExplanationBatch(lang, targets, depth, signal), [depth]);
  const batchSize = engine === "local" ? 3 : depth === "quick" ? 150 : 8;
  const job = usePagePreload(scope, requestExplanation, loadBatch, false, batchSize, depth === "deep");
  const [plan, setPlan] = useState<{ scope: string; count: number | null; from: number } | null>(null);
  const currentPlan = plan?.scope === scope ? plan : null;
  const attempted = useRef<string | null>(null);
  const autoStarted = useRef<number | null>(null);
  const generation = useRef(0);
  const startPlan = useCallback((count: number | null) => {
    generation.current++;
    attempted.current = null;
    setPlan({ scope, count, from: page });
  }, [scope, page]);

  useLayoutEffect(() => {
    setPlan(null);
    attempted.current = null;
    return () => { generation.current++; };
  }, [scope]);

  useEffect(() => {
    if (autoStarted.current !== lessonId) autoStarted.current = null;
    if (!auto || !ready || blocked || !text || lessonId === null || autoStarted.current === lessonId || currentPlan) return;
    autoStarted.current = lessonId;
    startPlan(count);
  }, [auto, ready, blocked, text, lessonId, currentPlan, startPlan, count]);

  const from = currentPlan?.from ?? page;
  const wholeLesson = currentPlan?.count === null;
  const start = wholeLesson ? 0 : pages[from]?.start;
  const end = wholeLesson ? tokens.length : pages[Math.min(from + (currentPlan?.count ?? 0), pages.length - 1)]?.end;
  useEffect(() => {
    if (!currentPlan || (!ready && !wholeLesson) || blocked || job.progress?.running || text === undefined ||
        start === undefined || end === undefined || start >= end) return;
    const window = `${start}:${end}`;
    if (attempted.current === window) return;
    const release = acquire(depth);
    if (!release) return;
    attempted.current = window;
    const current = generation.current;
    void job.prepare(lang, text, tokens, start, end, terms).then(() => {
      if (generation.current === current) setPlan(null);
    }).finally(release);
  }, [currentPlan, ready, blocked, acquire, depth, job.progress?.running, job.prepare, lang, text, tokens, terms, start, end, wholeLesson]);

  return {
    answers: job.answers,
    progress: job.progress,
    enabled: !!currentPlan,
    start: (count: number | null) => {
      autoStarted.current = lessonId;
      startPlan(count);
    },
    stop: () => {
      generation.current++;
      setPlan(null);
      job.stop();
    },
  };
}

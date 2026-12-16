import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { applyReview, type Batch, type Reading, type Review } from "../../lib/pinyinFormat";
import type { Token } from "../../lib/types";

export interface PinyinReview {
  readings: (Reading | undefined)[];
  fullReady: boolean;
  version: number;
  complete?: boolean;
  reviewedCount?: number;
  totalBatches?: number;
  status?: string;
  runUpcoming?: () => void;
  run?: () => void;
  stop?: () => void;
}

const empty: PinyinReview = { readings: [], fullReady: false, version: 0 };

type LessonPinyinStore = {
  lessonKey: number;
  readings: (Reading | undefined)[];
  fullReady: boolean;
  batches?: Batch[];
  batchesPromise?: Promise<Batch[]>;
  loadedInWorker: boolean;
  inFlightRanges: Set<string>;
  version: number;
  byModel: Map<string, { done: Set<number>; cacheChecked: boolean }>;
};

const lessonStores = new WeakMap<Token[], LessonPinyinStore>();
let nextLessonKey = 1;

function getLessonStore(tokens: Token[]): LessonPinyinStore {
  let store = lessonStores.get(tokens);
  if (!store) {
    store = {
      lessonKey: nextLessonKey++,
      readings: new Array<Reading | undefined>(tokens.length),
      fullReady: false,
      loadedInWorker: false,
      inFlightRanges: new Set(),
      version: 0,
      byModel: new Map(),
    };
    lessonStores.set(tokens, store);
  }
  return store;
}

function getModelProgress(store: LessonPinyinStore, model: string) {
  let entry = store.byModel.get(model);
  if (!entry) {
    entry = { done: new Set(), cacheChecked: false };
    store.byModel.set(model, entry);
  }
  return entry;
}

let sharedWorkerPromise: Promise<Worker> | null = null;
let workerReqId = 0;
const workerWaiters = new Map<number, {
  resolve: (data: { start?: number; end?: number; readings: Reading[]; batches?: Batch[] }) => void;
  reject: (err: unknown) => void;
}>();

function getSharedWorker(): Promise<Worker> {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = import("../../lib/pinyin.worker?worker&inline").then(({ default: PinyinWorker }) => {
      const worker = new PinyinWorker();
      worker.onmessage = ({ data }: MessageEvent<{ id: number; start?: number; end?: number; readings: Reading[]; batches?: Batch[] }>) => {
        const waiter = workerWaiters.get(data.id);
        if (waiter) {
          workerWaiters.delete(data.id);
          waiter.resolve(data);
        }
      };
      worker.onerror = (err) => {
        for (const waiter of workerWaiters.values()) waiter.reject(err);
        workerWaiters.clear();
        sharedWorkerPromise = null;
      };
      return worker;
    }).catch((err) => {
      sharedWorkerPromise = null;
      throw err;
    });
  }
  return sharedWorkerPromise;
}

async function requestRange(tokens: Token[], store: LessonPinyinStore, start: number, end: number): Promise<boolean> {
  const safeStart = Math.max(0, start);
  const safeEnd = Math.min(tokens.length, end);
  if (safeEnd <= safeStart) return false;

  // Trim already-computed edges so we never duplicate work.
  let s = safeStart;
  while (s < safeEnd && store.readings[s] !== undefined) s++;
  let e = safeEnd;
  while (e > s && store.readings[e - 1] !== undefined) e--;
  if (e <= s) return false;

  const rangeKey = `${s}:${e}`;
  if (store.inFlightRanges.has(rangeKey)) return false;
  store.inFlightRanges.add(rangeKey);

  try {
    const worker = await getSharedWorker();
    const id = ++workerReqId;
    let res: { readings: Reading[] };

    if (store.loadedInWorker) {
      res = await new Promise<{ readings: Reading[] }>((resolve, reject) => {
        workerWaiters.set(id, { resolve, reject });
        worker.postMessage({ kind: "range", id, lessonKey: store.lessonKey, start: s, end: e });
      });
    } else {
      // First range sends ONLY the tiny padded slice (~1,500 tokens) so the visible viewport updates in <5ms!
      const pad = 12;
      const sliceStart = Math.max(0, s - pad);
      const sliceEnd = Math.min(tokens.length, e + pad);
      const localSlice = tokens.slice(sliceStart, sliceEnd);
      res = await new Promise<{ readings: Reading[] }>((resolve, reject) => {
        workerWaiters.set(id, { resolve, reject });
        worker.postMessage({
          kind: "range",
          id,
          tokens: localSlice,
          start: s - sliceStart,
          end: e - sliceStart,
        });
      });
      // Register full token array in the worker once after the first fast slice so future chunks cost 48 bytes.
      if (!store.loadedInWorker) {
        store.loadedInWorker = true;
        worker.postMessage({ kind: "load", lessonKey: store.lessonKey, tokens });
      }
    }

    if (res.readings.length === e - s) {
      for (let i = 0; i < res.readings.length; i++) {
        if (store.readings[s + i] === undefined) store.readings[s + i] = res.readings[i];
      }
      store.version++;
      return true;
    }
    return false;
  } finally {
    store.inFlightRanges.delete(rangeKey);
  }
}

async function ensureFullReadings(tokens: Token[], store: LessonPinyinStore): Promise<boolean> {
  if (store.fullReady) return false;
  const changed = await requestRange(tokens, store, 0, tokens.length);
  store.fullReady = true;
  return changed;
}

async function ensureBatches(tokens: Token[], store: LessonPinyinStore): Promise<Batch[]> {
  if (store.batches) return store.batches;
  if (!store.batchesPromise) {
    store.batchesPromise = (async () => {
      const worker = await getSharedWorker();
      if (!store.loadedInWorker) {
        store.loadedInWorker = true;
        worker.postMessage({ kind: "load", lessonKey: store.lessonKey, tokens });
      }
      const id = ++workerReqId;
      const res = await new Promise<{ readings: Reading[]; batches?: Batch[] }>((resolve, reject) => {
        workerWaiters.set(id, { resolve, reject });
        worker.postMessage({ kind: "full", id, lessonKey: store.lessonKey });
      });
      for (let i = 0; i < res.readings.length; i++) {
        if (store.readings[i] === undefined) store.readings[i] = res.readings[i];
      }
      store.fullReady = true;
      store.batches = res.batches ?? [];
      store.version++;
      return store.batches;
    })().finally(() => {
      store.batchesPromise = undefined;
    });
  }
  return store.batchesPromise;
}

function orderedPending(batches: Batch[], done: Set<number>, currentToken: number): number[] {
  let startBatch = batches.findIndex((b) => currentToken >= b.start && currentToken < b.end);
  if (startBatch < 0) startBatch = 0;
  const order: number[] = [];
  for (let offset = 0; offset < batches.length; offset++) {
    const index = (startBatch + offset) % batches.length;
    if (!done.has(index)) order.push(index);
  }
  return order;
}

function batchSummary(done: number, total: number): string {
  if (!done) return "";
  return `${done} of ${total} ${total === 1 ? "batch" : "batches"} verified`;
}

export function usePinyin(
  enabled: boolean,
  tokens: Token[],
  model: string,
  windowStart: number,
  windowEnd: number,
  needFull: boolean,
): PinyinReview {
  const currentTokenRef = useRef(windowStart);
  currentTokenRef.current = windowStart;
  const activeJob = useRef<{ stopped: boolean }>({ stopped: false });

  const [, bump] = useState(0);
  const [jobState, setJobState] = useState<{
    tokens?: Token[];
    model?: string;
    running: boolean;
    stopping: boolean;
    status: string;
  }>({ running: false, stopping: false, status: "" });

  const store = enabled && tokens.length ? getLessonStore(tokens) : null;

  const hydrateCachedReviews = useCallback(async (s: LessonPinyinStore, batches: Batch[], activeRef: { current: boolean }) => {
    const progress = getModelProgress(s, model);
    if (!model || !batches.length || progress.cacheChecked) return;
    progress.cacheChecked = true;
    try {
      const hits = await api().checkPinyinCache(batches.map((b) => b.annotated), model);
      if (!activeRef.current) return;
      let changed = false;
      for (let i = 0; i < hits.length; i++) {
        const rows = hits[i];
        if (rows !== null && !progress.done.has(i)) {
          progress.done.add(i);
          if (rows.length) {
            const applied = applyReview(s.readings as Reading[], rows);
            for (const [idx] of rows) s.readings[idx] = applied[idx];
            changed = true;
          }
        }
      }
      if (changed) {
        s.version++;
        bump((n) => n + 1);
      } else if (progress.done.size) {
        bump((n) => n + 1);
      }
    } catch {
      progress.cacheChecked = false;
    }
  }, [model]);

  // Minecraft-style chunk loader: compute ONLY the active viewport window + ahead buffer (~3ms)!
  useEffect(() => {
    if (!enabled || !tokens.length || !store) return;
    const activeRef = { current: true };

    const loadWindow = async () => {
      try {
        const changed = await requestRange(tokens, store, windowStart, windowEnd);
        if (changed && activeRef.current) bump((n) => n + 1);
        if (needFull && !store.fullReady && activeRef.current) {
          const fullChanged = await ensureFullReadings(tokens, store);
          if (fullChanged && activeRef.current) bump((n) => n + 1);
        }
      } catch {
        if (activeRef.current) {
          setJobState({ tokens, model, running: false, stopping: false, status: "Pinyin unavailable." });
        }
      }
    };
    void loadWindow();
    return () => { activeRef.current = false; };
  }, [enabled, tokens, store, model, windowStart, windowEnd, needFull]);

  // Stop any running AI job if disabled or lesson/model changes.
  useEffect(() => {
    return () => { activeJob.current.stopped = true; };
  }, [enabled, tokens, model]);

  const startReview = useCallback((maxBatches?: number) => {
    if (!enabled || !tokens.length || !store || !model) return;
    const job = { stopped: false };
    activeJob.current = job;
    const activeRef = { current: true };

    const runAsync = async () => {
      setJobState({ tokens, model, running: true, stopping: false, status: "Preparing verification batches…" });
      let error = "";
      try {
        const batches = await ensureBatches(tokens, store);
        await hydrateCachedReviews(store, batches, activeRef);
        const progress = getModelProgress(store, model);
        const queue = orderedPending(batches, progress.done, currentTokenRef.current);
        const slice = maxBatches ? queue.slice(0, maxBatches) : queue;
        let step = 0;

        for (const index of slice) {
          if (job.stopped) break;
          step++;
          setJobState({ tokens, model, running: true, stopping: false, status: `Verifying batch ${step} of ${slice.length}…` });
          const result: Review | null = await api().reviewPinyin(batches[index], model, false);
          if (result !== null) {
            progress.done.add(index);
            if (result.length) {
              const applied = applyReview(store.readings as Reading[], result);
              for (const [idx] of result) store.readings[idx] = applied[idx];
              store.version++;
            }
            bump((n) => n + 1);
          }
        }
      } catch (reason) {
        error = errorText(reason);
      }
      const total = store.batches?.length ?? 0;
      const done = getModelProgress(store, model).done.size;
      setJobState({
        tokens,
        model,
        running: false,
        stopping: false,
        status: error || batchSummary(done, total),
      });
    };

    void runAsync();
  }, [enabled, tokens, store, model, hydrateCachedReviews]);

  const stopReview = useCallback(() => {
    activeJob.current.stopped = true;
    setJobState((old) => ({ ...old, stopping: true, status: t("Arrêt après ce groupe…", "Stopping after this batch…") }));
  }, []);

  if (!enabled || !tokens.length || !store) return empty;

  const progress = getModelProgress(store, model);
  const totalBatches = store.batches?.length;
  const reviewedCount = progress.done.size;
  const remaining = totalBatches !== undefined ? totalBatches - reviewedCount : undefined;
  const complete = totalBatches !== undefined && totalBatches > 0 && remaining === 0;
  const isThisJob = jobState.tokens === tokens && jobState.model === model;
  const running = isThisJob && jobState.running;
  const status = isThisJob && jobState.status
    ? jobState.status
    : !model
      ? t("Choisissez un modèle dans Réglages › IA.", "Choose a model in Settings › AI.")
      : totalBatches !== undefined
        ? batchSummary(reviewedCount, totalBatches)
        : "";

  const canVerifyUpcoming = !!model && !running && !complete && (remaining === undefined || remaining > 4);
  const canVerifyAll = !!model && !running && !complete;

  return {
    readings: store.readings,
    fullReady: store.fullReady,
    version: store.version,
    complete,
    reviewedCount,
    totalBatches,
    status,
    stop: running && !jobState.stopping ? stopReview : undefined,
    runUpcoming: canVerifyUpcoming ? () => startReview(4) : undefined,
    run: canVerifyAll ? () => startReview() : undefined,
  };
}

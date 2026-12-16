import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { applyReview, type Batch, type Reading, type Review } from "../../lib/pinyinFormat";
import type { Token } from "../../lib/types";

export interface PinyinReview {
  readings: Reading[];
  ready?: boolean;
  version: number;
  complete?: boolean;
  reviewedCount?: number;
  totalBatches?: number;
  status?: string;
  runUpcoming?: () => void;
  run?: () => void;
  stop?: () => void;
}

const empty: PinyinReview = { readings: [], version: 0 };

type PreparedLesson = { baseReadings: Reading[]; batches: Batch[] };
type ReviewedState = { readings: Reading[]; done: Set<number>; version: number };

const preparedCache = new WeakMap<Token[], PreparedLesson>();
const reviewedCache = new WeakMap<Token[], Map<string, ReviewedState>>();

let sharedWorkerPromise: Promise<Worker> | null = null;
let workerReqId = 0;
const workerWaiters = new Map<number, {
  resolve: (data: { readings: Reading[]; batches: Batch[] }) => void;
  reject: (err: unknown) => void;
}>();

function getSharedWorker(): Promise<Worker> {
  if (!sharedWorkerPromise) {
    // Lazy-load a single inline blob worker once per session so WKWebView never reloads dictionaries on toggle.
    sharedWorkerPromise = import("../../lib/pinyin.worker?worker&inline").then(({ default: PinyinWorker }) => {
      const worker = new PinyinWorker();
      worker.onmessage = ({ data }: MessageEvent<{ id: number; readings: Reading[]; batches: Batch[] }>) => {
        const waiter = workerWaiters.get(data.id);
        if (waiter) {
          workerWaiters.delete(data.id);
          waiter.resolve({ readings: data.readings, batches: data.batches });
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

async function prepareInWorker(tokens: Token[]): Promise<PreparedLesson> {
  const cached = preparedCache.get(tokens);
  if (cached) return cached;
  const worker = await getSharedWorker();
  const id = ++workerReqId;
  const result = await new Promise<{ readings: Reading[]; batches: Batch[] }>((resolve, reject) => {
    workerWaiters.set(id, { resolve, reject });
    worker.postMessage({ id, tokens });
  });
  const prepared: PreparedLesson = { baseReadings: result.readings, batches: result.batches };
  preparedCache.set(tokens, prepared);
  return prepared;
}

function getReviewedEntry(tokens: Token[], model: string, baseReadings: Reading[]): ReviewedState {
  let byModel = reviewedCache.get(tokens);
  if (!byModel) {
    byModel = new Map();
    reviewedCache.set(tokens, byModel);
  }
  let entry = byModel.get(model);
  if (!entry) {
    entry = { readings: baseReadings, done: new Set(), version: 1 };
    byModel.set(model, entry);
  }
  return entry;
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

export function usePinyin(enabled: boolean, tokens: Token[], model: string, currentToken = 0): PinyinReview {
  const currentTokenRef = useRef(currentToken);
  currentTokenRef.current = currentToken;

  const [state, setState] = useState<PinyinReview & { tokens?: Token[]; model?: string }>(() => {
    if (!enabled || !tokens.length) return empty;
    const prepared = preparedCache.get(tokens);
    if (!prepared) return empty;
    const entry = getReviewedEntry(tokens, model, prepared.baseReadings);
    return {
      tokens,
      model,
      readings: entry.readings,
      ready: true,
      version: entry.version,
      reviewedCount: entry.done.size,
      totalBatches: prepared.batches.length,
      complete: prepared.batches.length > 0 && entry.done.size >= prepared.batches.length,
      status: batchSummary(entry.done.size, prepared.batches.length),
    };
  });

  const activeJob = useRef<{ stopped: boolean }>({ stopped: false });

  const startReview = useCallback((
    prepared: PreparedLesson,
    entry: ReviewedState,
    activeRef: { current: boolean },
    maxBatches?: number,
  ) => {
    const job = { stopped: false };
    activeJob.current = job;
    const { batches } = prepared;
    const queue = orderedPending(batches, entry.done, currentTokenRef.current);
    const slice = maxBatches ? queue.slice(0, maxBatches) : queue;
    if (!slice.length) return;

    const runAsync = async () => {
      let error = "";
      let step = 0;
      const stop = () => {
        job.stopped = true;
        if (activeRef.current) {
          setState((old) => ({ ...old, status: t("Arrêt après ce groupe…", "Stopping after this batch…"), stop: undefined }));
        }
      };

      if (activeRef.current) {
        setState((old) => ({ ...old, run: undefined, runUpcoming: undefined, stop }));
      }

      try {
        for (const index of slice) {
          if (!activeRef.current || job.stopped) break;
          step++;
          setState((old) => ({
            ...old,
            status: `Verifying batch ${step} of ${slice.length}…`,
          }));
          const result: Review | null = await api().reviewPinyin(batches[index], model, false);
          if (result !== null) {
            entry.done.add(index);
            if (result.length) {
              entry.readings = applyReview(entry.readings, result);
              entry.version++;
            }
            if (activeRef.current) {
              setState((old) => ({
                ...old,
                readings: entry.readings,
                version: entry.version,
                reviewedCount: entry.done.size,
                totalBatches: batches.length,
              }));
            }
          }
        }
      } catch (reason) {
        error = errorText(reason);
      }

      if (!activeRef.current) return;
      const remaining = batches.length - entry.done.size;
      setState((old) => ({
        ...old,
        readings: entry.readings,
        version: entry.version,
        reviewedCount: entry.done.size,
        totalBatches: batches.length,
        complete: batches.length > 0 && remaining === 0,
        stop: undefined,
        runUpcoming: remaining > 4 ? () => startReview(prepared, entry, activeRef, 4) : undefined,
        run: remaining > 0 ? () => startReview(prepared, entry, activeRef) : undefined,
        status: error || batchSummary(entry.done.size, batches.length),
      }));
    };

    void runAsync();
  }, [model]);

  useEffect(() => {
    if (!enabled || !tokens.length) {
      activeJob.current.stopped = true;
      return;
    }

    const activeRef = { current: true };
    const cached = preparedCache.get(tokens);

    const hydrateCache = async (prepared: PreparedLesson) => {
      const entry = getReviewedEntry(tokens, model, prepared.baseReadings);
      const { batches } = prepared;

      const publish = (status?: string) => {
        if (!activeRef.current) return;
        const remaining = batches.length - entry.done.size;
        setState({
          tokens,
          model,
          readings: entry.readings,
          ready: true,
          version: entry.version,
          reviewedCount: entry.done.size,
          totalBatches: batches.length,
          complete: batches.length > 0 && remaining === 0,
          runUpcoming: model && remaining > 4 ? () => startReview(prepared, entry, activeRef, 4) : undefined,
          run: model && remaining > 0 ? () => startReview(prepared, entry, activeRef) : undefined,
          status: status ?? (model ? batchSummary(entry.done.size, batches.length) : t("Choisissez un modèle dans Réglages › IA.", "Choose a model in Settings › AI.")),
        });
      };

      publish();
      if (!model || !batches.length || entry.done.size >= batches.length) return;

      try {
        // Single bulk IPC call checks all cached AI reviews for the entire lesson in <2ms.
        const hits = await api().checkPinyinCache(batches.map((b) => b.annotated), model);
        if (!activeRef.current) return;
        let changed = false;
        let merged = entry.readings;
        for (let i = 0; i < hits.length; i++) {
          const rows = hits[i];
          if (rows !== null && !entry.done.has(i)) {
            entry.done.add(i);
            if (rows.length) {
              merged = applyReview(merged, rows);
              changed = true;
            }
          }
        }
        if (changed) {
          entry.readings = merged;
          entry.version++;
        }
        publish();
      } catch {
        // Offline / cache check error never blocks instant local pinyin reading.
      }
    };

    if (cached) {
      void hydrateCache(cached);
    } else {
      setState({ tokens, model, readings: [], ready: false, version: 0, status: t("Préparation…", "Preparing pinyin…") });
      void prepareInWorker(tokens)
        .then((prepared) => {
          if (activeRef.current) void hydrateCache(prepared);
        })
        .catch(() => {
          if (activeRef.current) {
            setState({ tokens, model, readings: [], ready: false, version: 0, status: "Pinyin unavailable." });
          }
        });
    }

    return () => {
      activeRef.current = false;
      activeJob.current.stopped = true;
    };
  }, [enabled, tokens, model, startReview]);

  if (!enabled || !tokens.length) return empty;
  if (state.tokens === tokens && state.model === model) return state;

  // Synchronous hit on the very first render after toggling Pinyin ON!
  const cached = preparedCache.get(tokens);
  if (cached) {
    const entry = getReviewedEntry(tokens, model, cached.baseReadings);
    return {
      readings: entry.readings,
      ready: true,
      version: entry.version,
      reviewedCount: entry.done.size,
      totalBatches: cached.batches.length,
      complete: cached.batches.length > 0 && entry.done.size >= cached.batches.length,
      status: batchSummary(entry.done.size, cached.batches.length),
    };
  }
  return empty;
}

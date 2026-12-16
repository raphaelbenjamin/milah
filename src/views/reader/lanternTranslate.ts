import { useCallback, useEffect, useRef, useState } from "react";
import type { WordAnswer } from "../../lib/types";
import { compactWordGloss } from "./wordGloss.ts";

const AI_FALLBACK_DELAY_MS = 140;

/** Only New (0) and Learning (1..3) words enter the lantern translate flow. */
export function lanternWordEligible(status: number): boolean {
  return status >= 0 && status < 4;
}

/**
 * Z keybind in Translate-with-lantern mode:
 * - New (0) -> Learning (1)
 * - Learning (1..3) -> Known (4)
 * - Known (4) -> Learning (1)
 * - Ignored (5) -> Learning (1)
 */
export function resolveLanternZStatus(status: number): 1 | 4 {
  if (status >= 1 && status <= 3) return 4;
  return 1;
}

export interface LanternLookupTarget {
  index: number;
  key: string;
  word: string;
  sentence: string;
  reading?: string;
  immediateMeaning?: string;
  cached(): Promise<WordAnswer | undefined>;
  dictionary(): Promise<string | undefined>;
  translate(): Promise<WordAnswer>;
}

export interface LanternActiveWord {
  index: number;
  key: string;
  word: string;
  sentence: string;
  reading?: string;
  meaning?: string;
  pending: boolean;
}

/**
 * Instant, non-blocking word translator synced to the playback lantern:
 * - Tier 0 (0ms sync): saved/preloaded/dictionary/in-memory cache hit on the same frame
 * - Tier 1 (<2ms local IPC): SQLite translation cache or offline dictionary
 * - Tier 2 (debounced 140ms, single in-flight, latest-wins): AI translation fallback
 * Never clears on Known/Ignored words; retains the last eligible word when paused or over Known words.
 */
export function useLanternTranslate(enabled: boolean, scope: string) {
  const [active, setActive] = useState<LanternActiveWord | undefined>();
  const currentRef = useRef<{ token: number; target: LanternLookupTarget } | undefined>(undefined);
  const cacheRef = useRef(new Map<string, string>());
  const timerRef = useRef(0);
  const aiBusyRef = useRef(false);
  const aiNextRef = useRef<(() => void) | undefined>(undefined);

  const clear = useCallback(() => {
    window.clearTimeout(timerRef.current);
    currentRef.current = undefined;
    aiNextRef.current = undefined;
    setActive(undefined);
  }, []);

  useEffect(() => {
    clear();
    cacheRef.current.clear();
  }, [enabled, scope, clear]);

  useEffect(() => () => {
    window.clearTimeout(timerRef.current);
    currentRef.current = undefined;
    aiNextRef.current = undefined;
  }, []);

  const inspect = useCallback((target: LanternLookupTarget) => {
    if (!enabled) return;
    if (currentRef.current?.token === target.index) {
      // Refresh reading/meaning if it became available (e.g. pinyin loaded) without restarting lookup.
      setActive((prev) => prev && prev.index === target.index
        ? {
            ...prev,
            reading: target.reading ?? prev.reading,
            meaning: prev.meaning || (compactWordGloss(target.immediateMeaning) ? target.immediateMeaning : undefined),
          }
        : prev);
      return;
    }

    window.clearTimeout(timerRef.current);
    const entry = { token: target.index, target };
    currentRef.current = entry;

    const cacheKey = `${target.key}\u001f${target.sentence}`;
    const remember = (meaning: string) => {
      cacheRef.current.set(cacheKey, meaning);
      if (cacheRef.current.size > 512) {
        const oldest = cacheRef.current.keys().next().value;
        if (oldest !== undefined) cacheRef.current.delete(oldest);
      }
    };

    const publish = (meaning: string | undefined, pending: boolean) => {
      if (currentRef.current !== entry) return;
      if (meaning) remember(meaning);
      setActive({
        index: target.index,
        key: target.key,
        word: target.word,
        sentence: target.sentence,
        reading: target.reading,
        meaning,
        pending,
      });
    };

    // Tier 0: 0ms synchronous hit (saved term, preloaded translation, local cache, or Chinese annotation).
    const syncGloss = (compactWordGloss(target.immediateMeaning) ? target.immediateMeaning : undefined)
      ?? cacheRef.current.get(cacheKey);
    if (syncGloss) {
      publish(syncGloss, false);
      return;
    }

    // Show the word in the sidebar immediately with zero frame delay while Tier 1 resolves (<2ms).
    publish(undefined, true);

    const resolveLocal = async (): Promise<boolean> => {
      const cached = await target.cached().catch(() => undefined);
      if (currentRef.current !== entry) return true;
      if (cached && compactWordGloss(cached.translation)) {
        publish(cached.translation.trim(), false);
        return true;
      }
      const dictGloss = await target.dictionary().catch(() => undefined);
      if (currentRef.current !== entry) return true;
      if (compactWordGloss(dictGloss)) {
        publish(dictGloss!.trim(), false);
        return true;
      }
      return false;
    };

    const localPromise = resolveLocal();
    timerRef.current = window.setTimeout(async () => {
      if (await localPromise || currentRef.current !== entry) return;
      const runAi = () => {
        if (currentRef.current !== entry) return;
        aiBusyRef.current = true;
        void target.translate().then((answer) => {
          if (currentRef.current === entry) {
            publish(compactWordGloss(answer.translation) ? answer.translation.trim() : undefined, false);
          }
        }, () => {
          if (currentRef.current === entry) publish(undefined, false);
        }).finally(() => {
          aiBusyRef.current = false;
          const queued = aiNextRef.current;
          aiNextRef.current = undefined;
          queued?.();
        });
      };
      if (aiBusyRef.current) aiNextRef.current = runAi;
      else runAi();
    }, AI_FALLBACK_DELAY_MS);
  }, [enabled]);

  return { active, inspect, clear };
}

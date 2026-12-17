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

export interface InlineLabelBox {
  position: number;
  priority: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Given measured under-word translation boxes, keeps the newest/highest-priority label
 * in every collision and returns the older positions that would overlap it.
 */
export function resolveOverlappingPositions(items: InlineLabelBox[], padX = 6): number[] {
  const ordered = [...items]
    .filter((item) => item.right > item.left && item.bottom > item.top)
    .sort((a, b) => b.priority - a.priority);
  const kept: InlineLabelBox[] = [];
  const overlaps: number[] = [];
  for (const item of ordered) {
    const collides = kept.some((other) =>
      item.left - padX < other.right &&
      item.right + padX > other.left &&
      item.top < other.bottom &&
      item.bottom > other.top,
    );
    if (collides) overlaps.push(item.position);
    else kept.push(item);
  }
  return overlaps;
}

export interface LanternLookupTarget {
  index: number;
  key: string;
  word: string;
  sentence: string;
  reading?: string;
  /** Authoritative in-memory preloaded contextual AI gloss (0ms sync). */
  immediateMeaning?: string;
  /** Saved vocabulary gloss (used only if no preloaded contextual AI gloss exists in SQLite). */
  savedMeaning?: string;
  /** Provisional offline gloss (e.g. CC-CEDICT) shown only while AI refines; never short-circuits SQLite or AI. */
  fallbackMeaning?: string;
  cached(): Promise<WordAnswer | undefined>;
  dictionary(): Promise<string | undefined>;
  translate(): Promise<WordAnswer>;
  onReveal?(meaning: string): void;
}

export interface LanternActiveWord {
  index: number;
  key: string;
  word: string;
  sentence: string;
  reading?: string;
  /** Final authoritative preloaded or AI translation (rendered in sidebar AND under the word). */
  meaning?: string;
  /** Un-preloaded dictionary/saved fallback shown ONLY in the sidebar while live AI refines (never under the word). */
  provisionalMeaning?: string;
  pending: boolean;
}

/**
 * Instant, non-blocking word translator synced to the playback lantern:
 * - Tier 0 (0ms sync): in-memory preloaded contextual AI or session LRU cache
 * - Tier 1 (<1ms local IPC): SQLite preloaded AI cache (exact parity with WordPanel click)
 * - Tier 2 (if not preloaded): saved gloss or provisional dictionary gloss while debounced AI refines and snaps in
 * Never clears on Known/Ignored words; retains the last eligible word when paused or over Known words.
 */
export function useLanternTranslate(enabled: boolean, scope: string) {
  const [active, setActive] = useState<LanternActiveWord | undefined>();
  const currentRef = useRef<{ token: number; target: LanternLookupTarget } | undefined>(undefined);
  const scopeRef = useRef(scope);
  const enabledRef = useRef(enabled);
  scopeRef.current = scope;
  enabledRef.current = enabled;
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
      // Refresh reading/authoritative preloaded meaning if it arrived without restarting lookup.
      const freshPreload = compactWordGloss(target.immediateMeaning) ? target.immediateMeaning!.trim() : undefined;
      if (freshPreload) target.onReveal?.(freshPreload);
      setActive((prev) => prev && prev.index === target.index
        ? {
            ...prev,
            reading: target.reading ?? prev.reading,
            meaning: freshPreload || prev.meaning,
            pending: freshPreload ? false : prev.pending,
          }
        : prev);
      return;
    }

    window.clearTimeout(timerRef.current);
    const entry = { token: target.index, target };
    const activeScope = scopeRef.current;
    currentRef.current = entry;

    const cacheKey = `${target.index}\u001f${target.key}\u001f${target.sentence}`;
    const remember = (meaning: string) => {
      cacheRef.current.set(cacheKey, meaning);
      if (cacheRef.current.size > 512) {
        const oldest = cacheRef.current.keys().next().value;
        if (oldest !== undefined) cacheRef.current.delete(oldest);
      }
    };

    const publish = (
      meaning: string | undefined,
      pending: boolean,
      final = !pending,
      provisionalMeaning?: string,
    ) => {
      if (currentRef.current !== entry) return;
      if (meaning && final) {
        remember(meaning);
        target.onReveal?.(meaning);
      }
      setActive({
        index: target.index,
        key: target.key,
        word: target.word,
        sentence: target.sentence,
        reading: target.reading,
        meaning,
        provisionalMeaning: meaning ? undefined : provisionalMeaning,
        pending,
      });
    };

    // Tier 0: 0ms synchronous hit (authoritative in-memory preloaded AI or session cache).
    const syncGloss = (compactWordGloss(target.immediateMeaning) ? target.immediateMeaning!.trim() : undefined)
      ?? cacheRef.current.get(cacheKey);
    if (syncGloss) {
      publish(syncGloss, false, true);
      return;
    }

    // Show the word in the sidebar immediately while Tier 1 (<1ms SQLite preloaded AI cache) resolves.
    publish(undefined, true, false);

    let provisional: string | undefined;
    const resolveLocal = async (): Promise<boolean> => {
      // Tier 1: SQLite preloaded contextual AI cache (exact same source as clicking the word in WordPanel).
      const cached = await target.cached().catch(() => undefined);
      if (!enabledRef.current || scopeRef.current !== activeScope) return true;
      if (cached && compactWordGloss(cached.translation)) {
        const gloss = cached.translation.trim();
        remember(gloss);
        target.onReveal?.(gloss);
        if (currentRef.current === entry) publish(gloss, false, true);
        return true;
      }
      // Tier 2: Reveal saved vocabulary gloss or instant offline dictionary gloss immediately
      // under the word so fast playback never leaves New/Learning words blank while AI refines.
      const saved = compactWordGloss(target.savedMeaning) ? target.savedMeaning!.trim() : undefined;
      if (saved) {
        provisional = saved;
        target.onReveal?.(saved);
        if (currentRef.current === entry) publish(undefined, true, false, saved);
        return false;
      }
      const fallback = compactWordGloss(target.fallbackMeaning)
        ? target.fallbackMeaning!.trim()
        : (await target.dictionary().catch(() => undefined))?.trim();
      if (!enabledRef.current || scopeRef.current !== activeScope) return true;
      if (compactWordGloss(fallback)) {
        provisional = fallback;
        target.onReveal?.(fallback!);
        if (currentRef.current === entry) publish(undefined, true, false, fallback);
      }
      return false;
    };

    const localPromise = resolveLocal();
    timerRef.current = window.setTimeout(async () => {
      if (await localPromise || currentRef.current !== entry) return;
      const runAi = () => {
        if (!enabledRef.current || scopeRef.current !== activeScope) return;
        aiBusyRef.current = true;
        void target.translate().then((answer) => {
          if (!enabledRef.current || scopeRef.current !== activeScope) return;
          const aiGloss = compactWordGloss(answer.translation) ? answer.translation.trim() : undefined;
          if (aiGloss) {
            // Upgrade the under-word pin even if playback has moved on to the next word.
            remember(aiGloss);
            target.onReveal?.(aiGloss);
            if (currentRef.current === entry) publish(aiGloss, false, true);
          } else if (currentRef.current === entry) {
            publish(provisional, false, !!provisional);
          }
        }, () => {
          if (currentRef.current === entry) publish(provisional, false, !!provisional);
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

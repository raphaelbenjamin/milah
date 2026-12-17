import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { WordAnswer } from "../../lib/types";
import { compactWordGloss } from "./wordGloss";

const WORD_HOVER_DELAY = 65;
const SCROLL_SETTLE_MS = 220;

export function hoverWordEligible(status: number) {
  return status >= 0 && status < 4;
}

export function hoverClickStatus(status: number): 1 | 4 | undefined {
  if (status === 0 || status === 4) return 1;
  if (status >= 1 && status <= 3) return 4;
  return undefined;
}

export interface HoverLookup {
  index: number;
  word: string;
  saved?: string;
  prepared?: WordAnswer;
  cached(): Promise<WordAnswer | undefined>;
  dictionary(): Promise<string | undefined>;
  translate(): Promise<WordAnswer>;
  onReveal?(meaning: string): void;
}

interface Preview {
  target: HoverLookup;
  meaning?: string;
  answer?: WordAnswer;
  pending: boolean;
}

export function useWordHover(scope: string, source?: string) {
  const [preview, setPreview] = useState<Preview>();
  const current = useRef<{ target: HoverLookup; answer?: WordAnswer } | undefined>(undefined);
  const answers = useRef(new Map<number, WordAnswer>());
  const timer = useRef(0);
  const resumeAt = useRef(0);
  const busy = useRef(false);
  const next = useRef<(() => void) | undefined>(undefined);

  const clear = useCallback(() => {
    window.clearTimeout(timer.current);
    current.current = undefined;
    next.current = undefined;
    setPreview(undefined);
  }, []);

  useLayoutEffect(() => {
    clear();
    answers.current = new Map();
    window.addEventListener("resize", clear);
    return () => {
      window.removeEventListener("resize", clear);
      window.clearTimeout(timer.current);
      current.current = undefined;
      next.current = undefined;
    };
  }, [scope, source, clear]);

  const suspend = useCallback(() => {
    resumeAt.current = performance.now() + SCROLL_SETTLE_MS;
    if (current.current || next.current) clear();
  }, [clear]);

  const canMove = useCallback((index: number) => performance.now() >= resumeAt.current && current.current?.target.index !== index, []);
  const move = useCallback((target: HoverLookup) => {
    if (!canMove(target.index)) return;
    clear();
    const entry: NonNullable<typeof current.current> = { target };
    current.current = entry;
    const cache = answers.current;
    const show = (meaning: string | undefined, answer?: WordAnswer, pending = false) => {
      if (answer) {
        cache.set(target.index, answer);
        if (cache.size > 256) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
      }
      if (current.current !== entry) return;
      entry.answer = answer;
      setPreview({ target, meaning, answer, pending });
      if (meaning && !pending) target.onReveal?.(meaning);
    };

    const immediate = target.prepared ?? cache.get(target.index);
    if (immediate && compactWordGloss(immediate.translation)) {
      show(immediate.translation, immediate);
      return;
    }
    const cached = target.cached().then((answer) => {
      if (!answer || !compactWordGloss(answer.translation)) return false;
      show(answer.translation, answer);
      return true;
    }, () => false);

    timer.current = window.setTimeout(async () => {
      if (await cached || current.current !== entry) return;
      show(undefined, undefined, true);
      const fallback = async () => {
        if (current.current !== entry) return;
        const meaning = compactWordGloss(target.saved) ? target.saved : await target.dictionary().catch(() => undefined);
        if (current.current === entry) show(compactWordGloss(meaning) ? meaning : undefined);
      };
      const translate = () => {
        if (current.current !== entry) return;
        busy.current = true;
        void target.translate().then((answer) => {
          if (compactWordGloss(answer.translation)) show(answer.translation, answer);
          else return fallback();
        }, fallback).finally(() => {
          busy.current = false;
          const waiting = next.current;
          next.current = undefined;
          waiting?.();
        });
      };
      if (busy.current) next.current = translate;
      else translate();
    }, WORD_HOVER_DELAY);
  }, [canMove, clear]);

  const answerFor = useCallback((index: number) => {
    const active = current.current?.target.index === index ? current.current.answer : undefined;
    return active ?? answers.current.get(index);
  }, []);

  return { preview, move, clear, suspend, answerFor, canMove };
}

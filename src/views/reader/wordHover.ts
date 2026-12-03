import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { WordAnswer } from "../../lib/types";

export const WORD_HOVER_DELAY = 110;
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
  dictionary(): Promise<string | undefined>;
  translate(): Promise<WordAnswer>;
}

interface Preview {
  target: HoverLookup;
  meaning?: string;
  answer?: WordAnswer;
  pending: boolean;
}

export function useWordHover(scope: string) {
  const [preview, setPreview] = useState<Preview>();
  const current = useRef<{ target: HoverLookup; committed: boolean; preview?: Preview } | undefined>(undefined);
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
    window.addEventListener("resize", clear);
    return () => {
      window.removeEventListener("resize", clear);
      window.clearTimeout(timer.current);
      current.current = undefined;
      next.current = undefined;
    };
  }, [scope, clear]);

  const suspend = useCallback(() => {
    resumeAt.current = performance.now() + SCROLL_SETTLE_MS;
    clear();
  }, [clear]);

  const canMove = (index: number) => performance.now() >= resumeAt.current && current.current?.target.index !== index;
  const move = (target: HoverLookup) => {
    if (!canMove(target.index)) return;
    clear();
    const entry: NonNullable<typeof current.current> = { target, committed: false };
    current.current = entry;
    const show = (meaning: string | undefined, answer?: WordAnswer, pending = false) => {
      if (current.current !== entry) return;
      const result = { target, meaning, answer, pending };
      entry.preview = result;
      setPreview(result);
    };

    timer.current = window.setTimeout(() => {
      if (target.prepared?.translation) {
        show(target.prepared.translation, target.prepared);
        return;
      }
      show(target.saved, undefined, true);
      let fallback = target.saved;
      if (!fallback) {
        void target.dictionary().then((text) => {
          fallback = text;
          const result = entry.preview;
          if (!result?.answer) show(text, undefined, !!result?.pending);
        }, () => {});
      }
      const translate = () => {
        if (current.current !== entry) return;
        busy.current = true;
        void target.translate().then((answer) => {
          if (answer.translation.trim()) show(answer.translation, answer);
          else show(fallback);
        }, () => show(fallback)).finally(() => {
          busy.current = false;
          const waiting = next.current;
          next.current = undefined;
          waiting?.();
        });
      };
      if (busy.current) next.current = translate;
      else translate();
    }, WORD_HOVER_DELAY);
  };

  const commit = useCallback((index: number) => {
    const entry = current.current;
    if (entry?.target.index !== index || !entry.preview || entry.committed) return undefined;
    entry.committed = true;
    return entry.preview;
  }, []);

  return { preview, move, clear, suspend, commit, canMove };
}

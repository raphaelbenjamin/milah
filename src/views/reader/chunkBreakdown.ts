import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import type { LangCode, PassageChunk } from "../../lib/types";

export function useChunkBreakdown(lang: LangCode, text: string, nearby: string[], auto: boolean, scope: number | null,
  beforePaint: RefObject<(() => void) | null>) {
  const toast = useApp((s) => s.toast);
  const [saved, setSaved] = useState(() => new Map<string, PassageChunk[]>());
  const savedNow = useRef(saved);
  const [progress, setProgress] = useState<{ done: number; total: number; running: boolean; stopping?: boolean; error?: string; failed?: number } | null>(null);
  const [failures, setFailures] = useState(() => new Map<string, string>());
  const [stoppedPage, setStoppedPage] = useState<string>();
  const active = useRef<AbortController | null>(null);
  const checked = useRef(new Set<string>());

  useEffect(() => {
    savedNow.current = new Map();
    checked.current = new Set();
    setSaved(savedNow.current);
    setProgress(null);
    setFailures(new Map());
    setStoppedPage(undefined);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [scope, lang]);

  const remember = useCallback((source: string, chunks: PassageChunk[]) => {
    if (savedNow.current.has(source)) return;
    beforePaint.current?.();
    savedNow.current = new Map(savedNow.current).set(source, chunks);
    setSaved(savedNow.current);
  }, [beforePaint]);

  useEffect(() => {
    let stale = false;
    for (const source of new Set([text, ...nearby])) {
      if (!source.trim() || checked.current.has(source) || savedNow.current.has(source)) continue;
      void api().chunkBreakdown(lang, source, true).then((chunks) => {
        if (stale) return;
        checked.current.add(source);
        if (chunks) remember(source, chunks);
      }).catch(() => {});
    }
    return () => { stale = true; };
  }, [text, nearby, lang, scope, remember]);

  const chunks = saved.get(text);
  const prepare = useCallback(async (sections: string[], quiet = false) => {
    if (active.current || !sections.length) return;
    const batch = new AbortController();
    active.current = batch;
    const total = sections.length;
    let done = 0;
    let failed = 0;
    let error: string | undefined;
    let current = sections[0];
    setProgress({ done, total, running: true });
    setFailures((previous) => new Map([...previous].filter(([section]) => !sections.includes(section))));
    setStoppedPage(undefined);
    try {
      for (const section of sections) {
        if (batch.signal.aborted) break;
        current = section;
        const result = savedNow.current.get(section) ?? await api().chunkBreakdown(lang, section, false);
        if (batch.signal.aborted) break;
        if (result) {
          remember(section, result);
          done++;
        } else {
          const message = t("Découpage incomplet pour ce passage.", "This section’s breakdown was incomplete.");
          setFailures((previous) => new Map(previous).set(section, message));
          failed++;
        }
        setProgress({ done, total, running: true, failed });
      }
    } catch (cause) {
      if (!batch.signal.aborted) {
        error = errorText(cause);
        const message = error;
        setFailures((previous) => new Map(previous).set(current, message));
        if (!quiet) toast(error, "error");
      }
    } finally {
      if (active.current === batch) {
        active.current = null;
        setProgress({ done, total, running: false, error, failed });
      }
    }
  }, [lang, toast, remember]);

  const error = failures.get(text);
  const pending = progress?.running ?? false;
  useEffect(() => {
    if (!auto || !text.trim() || chunks || pending || error || stoppedPage === text) return;
    const timer = window.setTimeout(() => void prepare([text], true), 250);
    return () => window.clearTimeout(timer);
  }, [auto, chunks, pending, error, stoppedPage, text, prepare]);

  return {
    chunks, saved, get: (section: string) => saved.get(section), pending, progress, error, prepare,
    stopped: stoppedPage === text,
    stop: () => {
      if (!active.current) return;
      active.current.abort();
      setProgress((previous) => previous && { ...previous, stopping: true });
      setStoppedPage(text);
    },
  };
}

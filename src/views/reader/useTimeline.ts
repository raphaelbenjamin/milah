import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import type { TimelineEvent, TimelineLength } from "../../lib/types";
import { requestLongTimeline, useChapterPreparation } from "./chapterPreparation";

const pending = new Map<string, Promise<TimelineEvent[]>>();

export function useTimeline(lessonId: number | undefined, source: string | undefined, pageStarts: number[],
  selectedLength: TimelineLength | null, showPreviews: boolean) {
  const pages = useRef(pageStarts);
  pages.current = pageStarts;
  const [chapter, setChapter] = useState<{ lessonId: number; source: string; events: TimelineEvent[] }>();
  const [attempt, setAttempt] = useState<{ key: string; count: number }>();
  const [result, setResult] = useState<{ key: string; events?: TimelineEvent[]; error?: string }>();
  const [requestKey, setRequestKey] = useState<string>();
  const currentChapter = chapter?.lessonId === lessonId && chapter?.source === source ? chapter?.events : undefined;
  const length = selectedLength ?? (currentChapter?.length ? "long" : null);
  const key = useMemo(() => JSON.stringify([lessonId, source, length]), [lessonId, source, length]);
  const refresh = attempt?.key === key ? attempt.count : 0;
  const preloadStatus = useChapterPreparation((state) => lessonId === undefined ? undefined : state.jobs[lessonId]?.timeline?.status);

  useEffect(() => {
    if (lessonId === undefined || !source || (selectedLength && !showPreviews) || selectedLength === "long" || currentChapter) return;
    let active = true;
    void api().lessonTimeline(lessonId, "long", [], false, true).then((events) => {
      if (active && events.length) setChapter({ lessonId, source, events });
    }, () => {});
    return () => { active = false; };
  }, [lessonId, source, showPreviews, selectedLength, currentChapter, preloadStatus]);

  useEffect(() => {
    if (lessonId === undefined || !source || !length || (length === "long" && currentChapter && !refresh)) return;
    // Keep an explicit refresh scoped to this request even after saving its result.
    const request = `${key}:${refresh}`;
    if (request === requestKey) return;
    let task = pending.get(request);
    if (!task) {
      task = (length === "long" ? requestLongTimeline(lessonId, !!refresh)
        : api().lessonTimeline(lessonId, length, pages.current, !!refresh)).finally(() => pending.delete(request));
      pending.set(request, task);
    }
    let active = true;
    void task.then((events) => {
      if (!active) return;
      setRequestKey(request);
      setResult({ key, events });
      if (length === "long") setChapter({ lessonId, source, events });
    }, (error) => {
      if (!active) return;
      setRequestKey(request);
      setResult({ key, error: errorText(error) });
    });
    return () => { active = false; };
  }, [lessonId, source, length, currentChapter, key, refresh, requestKey]);

  const current = result?.key === key ? result
    : (!length || length === "long") && currentChapter && !refresh ? { events: currentChapter } : undefined;
  return {
    length,
    current,
    chapterEvents: currentChapter,
    regenerate: () => {
      setResult(undefined);
      setAttempt((previous) => ({ key, count: previous?.key === key ? previous.count + 1 : 1 }));
    },
  };
}

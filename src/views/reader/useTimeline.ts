import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import type { TimelineEvent, TimelineLength } from "../../lib/types";

const pending = new Map<string, Promise<TimelineEvent[]>>();

export function useTimeline(lessonId: number | undefined, source: string | undefined, pageStarts: number[],
  length: TimelineLength | null, showPreviews: boolean) {
  const pages = useRef(pageStarts);
  pages.current = pageStarts;
  const [chapter, setChapter] = useState<{ lessonId: number; source: string; events: TimelineEvent[] }>();
  const [attempt, setAttempt] = useState<{ key: string; count: number }>();
  const [result, setResult] = useState<{ key: string; events?: TimelineEvent[]; error?: string }>();
  const [requestKey, setRequestKey] = useState<string>();
  const key = useMemo(() => JSON.stringify([lessonId, source, length]), [lessonId, source, length]);
  const refresh = attempt?.key === key ? attempt.count : 0;
  const currentChapter = chapter?.lessonId === lessonId && chapter?.source === source ? chapter?.events : undefined;

  useEffect(() => {
    if (lessonId === undefined || !source || !showPreviews || length === "long" || currentChapter) return;
    let active = true;
    void api().lessonTimeline(lessonId, "long", [], false, true).then((events) => {
      if (active && events.length) setChapter({ lessonId, source, events });
    }, () => {});
    return () => { active = false; };
  }, [lessonId, source, showPreviews, length, currentChapter]);

  useEffect(() => {
    if (lessonId === undefined || !source || !length || (length === "long" && currentChapter && !refresh)) return;
    // Keep an explicit refresh scoped to this request even after saving its result.
    const request = `${key}:${refresh}`;
    if (request === requestKey) return;
    let task = pending.get(request);
    if (!task) {
      task = api().lessonTimeline(lessonId, length, pages.current, !!refresh).finally(() => pending.delete(request));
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
    : length === "long" && currentChapter && !refresh ? { events: currentChapter } : undefined;
  return {
    current,
    chapterEvents: currentChapter,
    regenerate: () => {
      setResult(undefined);
      setAttempt((previous) => ({ key, count: previous?.key === key ? previous.count + 1 : 1 }));
    },
  };
}

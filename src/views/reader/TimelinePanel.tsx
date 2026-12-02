import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { MilaSegmented } from "../../components/mila";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import type { TimelineEvent, TimelineLength } from "../../lib/types";

interface Props {
  lessonId: number;
  source: string;
  pageStarts: number[];
  page: number;
  length: TimelineLength | null;
  onLength(length: TimelineLength): void;
  onClose?(): void;
}

const pending = new Map<string, Promise<TimelineEvent[]>>();

export function TimelinePanel({ lessonId, source, pageStarts, page, length, onLength, onClose }: Props) {
  const pages = useRef(pageStarts);
  pages.current = pageStarts;
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ length: TimelineLength; events?: TimelineEvent[]; error?: string }>();
  const current = result?.length === length ? result : undefined;

  useEffect(() => {
    if (!length) return;
    let active = true;
    const key = JSON.stringify([lessonId, length, source]);
    let request = pending.get(key);
    if (!request) {
      request = api().lessonTimeline(lessonId, length, pages.current).finally(() => pending.delete(key));
      pending.set(key, request);
    }
    void request.then((events) => {
      if (active) setResult({ length, events });
    }, (error) => {
      if (active) setResult({ length, error: errorText(error) });
    });
    return () => { active = false; };
  }, [lessonId, source, length, attempt]);

  const start = pageStarts[page] ?? 0;
  const end = pageStarts[page + 1] ?? source.length;
  const live = (event: TimelineEvent) => event.start < end && start < event.end;
  const pageOf = (offset: number) => Math.max(1, pageStarts.findLastIndex((position) => position <= offset) + 1);
  const lengths = [
    { value: "short", label: t("Courte", "Short") },
    { value: "medium", label: t("Moyenne", "Medium") },
    { value: "long", label: t("Longue", "Long") },
  ] as const;

  return (
    <section className="reader-timeline">
      <header>
        <div>
          <h2>{t("Chronologie", "Timeline")}</h2>
          <span>{t("Page", "Page")} {page + 1} / {pageStarts.length}</span>
        </div>
        {onClose && <button className="icon-btn" type="button" onClick={onClose}
          aria-label={t("Fermer la chronologie", "Close timeline")}><Icon name="close" size={15} /></button>}
      </header>
      <MilaSegmented<TimelineLength>
        label={t("Longueur de la chronologie", "Timeline length")}
        value={length ?? ("__none__" as TimelineLength)}
        onChange={onLength}
        options={lengths.map(({ value, label }) => ({ value, label }))}
      />
      {!length && <p className="mila-timeline-hint">{t("Choisissez une longueur.", "Choose a length to summarize this lesson.")}</p>}
      {length && !current && <p role="status">{t("Préparation de la chronologie…", "Building your timeline…")}</p>}
      {current?.error && <p role="status">{current.error}{" "}
        <button type="button" className="btn sm ghost" onClick={() => { setResult(undefined); retry((n) => n + 1); }}>
          {t("Réessayer", "Retry")}
        </button>
      </p>}
      {current?.events && <ol aria-label={t("Événements de la leçon", "Lesson events")}>
        {current.events.map((event, index) => {
          const first = pageOf(event.start);
          const last = pageOf(event.end - 1);
          const label = first === last ? String(first) : `${first}–${last}`;
          return <li key={index} className={live(event) ? "on" : undefined} aria-current={live(event) ? "location" : undefined}>
            <span className="timeline-page" title={`${t("Page", "Page")} ${label}`}>{label}</span>
            <span>{event.text}</span>
          </li>;
        })}
      </ol>}
    </section>
  );
}

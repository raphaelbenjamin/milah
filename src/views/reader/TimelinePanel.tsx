import { Glass } from "open-glass-ui";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { MilaButton, MilaIconButton } from "../../components/mila";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import type { TimelineEvent, TimelineLength } from "../../lib/types";

interface Props {
  lessonId: number;
  source: string;
  pageStarts: number[];
  page: number;
  readingOffset: number;
  showPreviews: boolean;
  length: TimelineLength | null;
  onLength(length: TimelineLength): void;
  onShowPreviews(show: boolean): void;
  onJump(offset: number): void;
  onClose?(): void;
}

const pending = new Map<string, Promise<TimelineEvent[]>>();

export function TimelinePanel({
  lessonId, source, pageStarts, page, readingOffset, showPreviews, length, onLength, onShowPreviews, onJump, onClose,
}: Props) {
  const pages = useRef(pageStarts);
  pages.current = pageStarts;
  const previewId = useId();
  const [preview, setPreview] = useState<number>();
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ length: TimelineLength; events?: TimelineEvent[]; error?: string }>();
  const current = result?.length === length ? result : undefined;

  useEffect(() => {
    if (!length) return;
    let active = true;
    const key = JSON.stringify([lessonId, length, source, attempt]);
    let request = pending.get(key);
    if (!request) {
      request = api().lessonTimeline(lessonId, length, pages.current, attempt > 0).finally(() => pending.delete(key));
      pending.set(key, request);
    }
    void request.then(
      (events) => {
        if (active) setResult({ length, events });
      },
      (error) => {
        if (active) setResult({ length, error: errorText(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [lessonId, source, length, attempt]);

  const start = pageStarts[page] ?? 0;
  const end = pageStarts[page + 1] ?? source.length;
  const live = (event: TimelineEvent) => event.start < end && start < event.end;
  const pageOf = (offset: number) => Math.max(1, pageStarts.findLastIndex((position) => position <= offset) + 1);
  const next = length === "long" ? current?.events?.findIndex((event) => event.start > readingOffset) : undefined;
  const activeBeat = length === "long" ? current?.events?.findLastIndex((event) => event.start <= readingOffset) : undefined;
  const lengths = [
    { value: "short", label: t("Courte", "Short") },
    { value: "medium", label: t("Moyenne", "Medium") },
    { value: "long", label: t("Longue", "Long") },
  ] as const;

  const regenerate = () => {
    setPreview(undefined);
    setResult(undefined);
    retry((n) => n + 1);
  };

  return (
    <section className="reader-timeline" aria-label={t("Chronologie", "Timeline")}>
      <div className="mila-inspector-head">
        <div className="mila-inspector-head__meta">
          <span className="mila-inspector-head__title">{t("Chronologie", "Timeline")}</span>
          <span className="mila-inspector-page-pill num">
            {t("Page", "Page")} {page + 1} / {pageStarts.length}
          </span>
        </div>
        <div className="mila-inspector-head__actions">
          {length && current && (
            <MilaIconButton
              size="sm"
              onClick={regenerate}
              aria-label={t("Régénérer la chronologie", "Regenerate timeline")}
              title={t("Régénérer", "Regenerate")}
            >
              <Icon name="refresh" size={14} />
            </MilaIconButton>
          )}
          {onClose && (
            <MilaIconButton
              size="sm"
              onClick={onClose}
              aria-label={t("Fermer la chronologie", "Close timeline")}
              title={t("Fermer", "Close")}
            >
              <Icon name="close" size={14} />
            </MilaIconButton>
          )}
        </div>
      </div>

      <div className="mila-timeline-controls">
        <Glass material="frosted" className="mila-timeline-glass">
          <div className="mila-timeline-seg" role="radiogroup" aria-label={t("Longueur du résumé", "Summary length")}>
            {lengths.map((opt) => {
              const active = length === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    if (length === opt.value) return;
                    setPreview(undefined);
                    setResult(undefined);
                    retry(0);
                    onLength(opt.value);
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </Glass>
        <details className="mila-timeline-settings">
          <summary>{t("Réglages de la chronologie", "Timeline settings")}</summary>
          <label>
            <input type="checkbox" checked={showPreviews} onChange={(event) => {
              setPreview(undefined);
              onShowPreviews(event.currentTarget.checked);
            }} />
            {t("Aperçus des événements (chronologie longue)", "Event previews in Long")}
          </label>
        </details>
      </div>

      <div className="mila-timeline-body">
        {!length && (
          <div className="mila-inspector-empty mila-inspector-empty--compact">
            <p className="mila-inspector-empty__hint">
              {t("Choisissez une longueur pour résumer cette leçon.", "Choose a summary length for this lesson.")}
            </p>
          </div>
        )}

        {length && !current && (
          <div className="mila-timeline-loading" role="status">
            <div className="skeleton" style={{ height: 14, width: "78%" }} />
            <div className="skeleton" style={{ height: 14, width: "92%" }} />
            <div className="skeleton" style={{ height: 14, width: "64%" }} />
            <span className="muted">{t("Préparation de la chronologie…", "Building your timeline…")}</span>
          </div>
        )}

        {current?.error && (
          <div className="mila-timeline-error" role="status">
            <p>{current.error}</p>
            <MilaButton variant="secondary" size="sm" icon="refresh" onClick={regenerate}>
              {t("Réessayer", "Retry")}
            </MilaButton>
          </div>
        )}

        {current?.events && (
          <ol className="mila-timeline-list" aria-label={t("Événements de la leçon", "Lesson events")}>
            {current.events.map((event, index) => {
              const first = pageOf(event.start);
              const last = pageOf(event.end - 1);
              const label = first === last ? String(first) : `${first}–${last}`;
              const isLive = length === "long" ? index === activeBeat : live(event);
              const isNext = index === next;
              const canPreview = showPreviews && !!event.blurb;
              const open = canPreview && index === preview;
              const id = `${previewId}-${index}`;
              return (
                <li key={event.start + "-" + index} className={isLive ? "on" : undefined}
                  aria-current={isLive ? "location" : undefined}
                  onPointerLeave={() => setPreview((shown) => shown === index ? undefined : shown)}>
                  <span className="timeline-page num" title={`${t("Page", "Page")} ${label}`}>
                    {label}
                  </span>
                  {event.blurb ? (
                    <button className="timeline-text timeline-jump" type="button" onClick={() => onJump(event.start)}>
                      {event.text}
                      {isNext && <span className="timeline-next">{t("À suivre", "Next")}</span>}
                    </button>
                  ) : <span className="timeline-text">{event.text}</span>}
                  {canPreview && (
                    <>
                      <MilaIconButton size="sm" className="timeline-info"
                        aria-label={t(`Aperçu de l’événement « ${event.text} »`, `Preview ${event.text}`)}
                        aria-expanded={open} aria-controls={id} aria-describedby={open ? id : undefined}
                        onPointerEnter={(event) => { if (event.pointerType !== "touch") setPreview(index); }}
                        onFocus={() => setPreview(index)}
                        onBlur={() => setPreview((shown) => shown === index ? undefined : shown)}
                        onClick={() => setPreview(index)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape" && open) {
                            event.preventDefault();
                            setPreview(undefined);
                          }
                        }}>
                        <Icon name="info" size={15} />
                      </MilaIconButton>
                      <p id={id} className="timeline-blurb" hidden={!open}>{event.blurb}</p>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

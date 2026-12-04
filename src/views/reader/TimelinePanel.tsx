import { Glass } from "open-glass-ui";
import { Icon } from "../../components/Icon";
import { MilahButton, MilahIconButton } from "../../components/milah";
import { t } from "../../lib/i18n";
import type { TimelineEvent, TimelineLength } from "../../lib/types";

interface Props {
  source: string;
  pageStarts: number[];
  page: number;
  readingOffset: number;
  showPreviews: boolean;
  length: TimelineLength | null;
  current?: { events?: TimelineEvent[]; error?: string };
  onRegenerate(): void;
  onLength(length: TimelineLength): void;
  onShowPreviews(show: boolean): void;
  onJump(offset: number): void;
  onClose?(): void;
}

export function TimelinePanel({
  source, pageStarts, page, readingOffset, showPreviews, length, current, onLength, onShowPreviews, onJump, onRegenerate, onClose,
}: Props) {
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

  return (
    <section className="reader-timeline" aria-label={t("Chronologie", "Timeline")}>
      <div className="milah-inspector-head">
        <div className="milah-inspector-head__meta">
          <span className="milah-inspector-head__title">{t("Chronologie", "Timeline")}</span>
          <span className="milah-inspector-page-pill num">
            {t("Page", "Page")} {page + 1} / {pageStarts.length}
          </span>
        </div>
        <div className="milah-inspector-head__actions">
          {length && current && (
            <MilahIconButton
              size="sm"
              onClick={onRegenerate}
              aria-label={t("Régénérer la chronologie", "Regenerate timeline")}
              title={t("Régénérer", "Regenerate")}
            >
              <Icon name="refresh" size={14} />
            </MilahIconButton>
          )}
          {onClose && (
            <MilahIconButton
              size="sm"
              onClick={onClose}
              aria-label={t("Fermer la chronologie", "Close timeline")}
              title={t("Fermer", "Close")}
            >
              <Icon name="close" size={14} />
            </MilahIconButton>
          )}
        </div>
      </div>

      <div className="milah-timeline-controls">
        <Glass material="frosted" className="milah-timeline-glass">
          <div className="milah-timeline-seg" role="radiogroup" aria-label={t("Longueur du résumé", "Summary length")}>
            {lengths.map((opt) => {
              const active = length === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    if (length !== opt.value) onLength(opt.value);
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </Glass>
        <details className="milah-timeline-settings">
          <summary>{t("Réglages de la chronologie", "Timeline settings")}</summary>
          <label>
            <input type="checkbox" checked={showPreviews} onChange={(event) => {
              onShowPreviews(event.currentTarget.checked);
            }} />
            {t("Aperçus de la chronologie longue dans la marge", "Long event previews in the reading margin")}
          </label>
        </details>
      </div>

      <div className="milah-timeline-body">
        {!length && (
          <div className="milah-inspector-empty milah-inspector-empty--compact">
            <p className="milah-inspector-empty__hint">
              {t("Choisissez une longueur pour résumer cette leçon.", "Choose a summary length for this lesson.")}
            </p>
          </div>
        )}

        {length && !current && (
          <div className="milah-timeline-loading" role="status">
            <div className="skeleton" style={{ height: 14, width: "78%" }} />
            <div className="skeleton" style={{ height: 14, width: "92%" }} />
            <div className="skeleton" style={{ height: 14, width: "64%" }} />
            <span className="muted">{t("Préparation de la chronologie…", "Building your timeline…")}</span>
          </div>
        )}

        {current?.error && (
          <div className="milah-timeline-error" role="status">
            <p>{current.error}</p>
            <MilahButton variant="secondary" size="sm" icon="refresh" onClick={onRegenerate}>
              {t("Réessayer", "Retry")}
            </MilahButton>
          </div>
        )}

        {current?.events && (
          <ol className="milah-timeline-list" aria-label={t("Événements de la leçon", "Lesson events")}>
            {current.events.map((event, index) => {
              const first = pageOf(event.start);
              const last = pageOf(event.end - 1);
              const label = first === last ? String(first) : `${first}–${last}`;
              const isLive = length === "long" ? index === activeBeat : live(event);
              const isNext = index === next;
              return (
                <li key={event.start + "-" + index} className={isLive ? "on" : undefined}
                  aria-current={isLive ? "location" : undefined}>
                  <span className="timeline-page num" title={`${t("Page", "Page")} ${label}`}>
                    {label}
                  </span>
                  {event.blurb ? (
                    <button className="timeline-text timeline-jump" type="button" onClick={() => onJump(event.start)}>
                      {event.text}
                      {isNext && <span className="timeline-next">{t("À suivre", "Next")}</span>}
                    </button>
                  ) : <span className="timeline-text">{event.text}</span>}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

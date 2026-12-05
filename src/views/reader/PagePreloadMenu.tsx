import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Switch } from "../../components/ui";
import { t } from "../../lib/i18n";
import type { TranslationPreloadEngine } from "./pagePreload";

type Progress = { done: number; total: number; running: boolean; stopping?: boolean; error?: string; failed?: number } | null;
type Job = { progress: Progress; stop(): void };
type PageJob = Job & { start(count: number): void; startWholeLesson?(): void; savedCount: string; enabled?: boolean; ready?: boolean };

function PageJobRow({ icon, label, job, disabled, countLabel }: {
  icon: "bulb" | "layers"; label: string; job: PageJob; disabled: boolean; countLabel: string;
}) {
  const [count, setCount] = useState(job.savedCount);
  const validCount = /^\d+$/.test(count) && Number.isSafeInteger(Number(count));
  const active = !!(job.enabled || job.progress?.running);
  return (
    <form className="page-ai-row" onSubmit={(event) => {
      event.preventDefault();
      if (active && !job.progress?.stopping) job.stop();
      else if (!active && !disabled && validCount) job.start(Number(count));
    }}>
      <span className="page-ai-label"><Icon name={icon} size={15} /> {label}</span>
      <input className="page-ai-count" type="number" min="0" step="1" value={count} disabled={active}
        onChange={(event) => setCount(event.target.value)}
        aria-label={`${countLabel} · ${label}`} title={countLabel} />
      <button type={active ? "button" : "submit"} className="btn sm soft"
        disabled={active ? job.progress?.stopping : disabled || !validCount}
        onClick={active ? job.stop : undefined}
        aria-label={active ? t(`Arrêter · ${label}`, `Stop · ${label}`) : t(`Lancer · ${label}`, `Go · ${label}`)}>
        {active ? t("Arrêter", "Stop") : t("Lancer", "Go")}
      </button>
      <JobStatus progress={job.progress} ready={job.ready || Boolean(job.enabled && !job.progress?.running)} />
    </form>
  );
}

function JobStatus({ progress, ready }: { progress: Progress; ready?: boolean }) {
  const failed = progress?.failed ?? 0;
  const status = progress?.stopping ? t("Arrêt…", "Stopping…")
    : progress?.error ? progress.error
    : progress?.running ? t(`Préparation · ${progress.done}/${progress.total}`, `Preparing · ${progress.done}/${progress.total}`)
    : progress && failed ? t(`Prêt · ${progress.done}/${progress.total} · ${failed} à réessayer`, `Ready · ${progress.done}/${progress.total} · ${failed} to retry`)
    : progress?.done ? t(`Prêt · ${progress.done}/${progress.total}`, `Ready · ${progress.done}/${progress.total}`)
    : ready ? t("À jour", "Ready") : "";
  return <small className="page-ai-status" role="status">{status}</small>;
}

export function PagePreloadMenu({
  translations,
  tutor,
  hasText,
  hasChapterText,
  practice,
  simplify,
  paged,
  translationEngine,
  onTranslationEngine,
  translationModel,
  tutorEngine,
  onTutorEngine,
  tutorModel,
  tutorAuto,
  onTutorAuto,
  onAiSettings,
}: {
  translations: PageJob;
  tutor: PageJob;
  hasText: boolean;
  hasChapterText: boolean;
  paged: boolean;
  practice(): void;
  simplify(): void;
  translationEngine: TranslationPreloadEngine;
  onTranslationEngine(engine: TranslationPreloadEngine): void;
  translationModel?: string;
  tutorEngine: TranslationPreloadEngine;
  onTutorEngine(engine: TranslationPreloadEngine): void;
  tutorModel?: string;
  tutorAuto: boolean;
  onTutorAuto(on: boolean): void;
  onAiSettings(): void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const running = !!(translations.progress?.running || tutor.progress?.running);
  const label = t("Outils IA", "AI tools");
  const countLabel = paged ? t("Pages d’avance", "Pages ahead") : t("Passages suivants", "Sections ahead");
  const runAction = (run: () => void) => {
    setOpen(false);
    trigger.current?.focus();
    run();
  };

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  return (
    <div ref={anchor} className="look-anchor no-drag" data-page-ai={open ? "" : undefined}>
      <button
        ref={trigger}
        type="button"
        className={`icon-btn look-btn ${open || translations.enabled || tutor.enabled ? "on" : ""}`}
        onKeyDown={(event) => { if (event.key === " ") event.stopPropagation(); }}
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen(!open)}
      >
        <Icon name="sparkle" size={17} />
        {running && <span className="page-ai-busy" aria-hidden="true" />}
      </button>
      {open && (
        <div className="look-pop page-ai-pop milah-ai-pop" role="group" aria-label={label}>
          <div className="page-ai-heading" aria-hidden="true">
            <span>{t("Outils IA", "AI tools")}</span>
            <span>{countLabel}</span>
          </div>

          <div className="page-ai-row">
            <span className="page-ai-label"><Icon name="training" size={15} /> {t("Pratique i+1", "i+1 practice")}</span>
            <span />
            <button type="button" className="btn sm soft" disabled={!hasChapterText}
              onClick={() => runAction(practice)} aria-label={t("Ouvrir la pratique i+1", "Open i+1 practice")}>
              {t("Ouvrir", "Open")}
            </button>
          </div>

          <div className="milah-ai-preload-row">
            <PageJobRow
              key={`tr-${translationEngine}`}
              icon="layers"
              label={t("Traductions", "Translations")}
              job={translations}
              countLabel={countLabel}
              disabled={!hasText || running}
            />
            <div className="milah-ai-engine-row">
              <select
                className="milah-ai-engine-select"
                aria-label={t("Moteur de traduction", "Translation engine")}
                value={translationEngine}
                disabled={translations.enabled || running}
                onChange={(event) => onTranslationEngine(event.target.value === "chatgpt" ? "chatgpt" : "local")}
              >
                <option value="local">{t("IA locale", "Local AI")}</option>
                <option value="chatgpt">ChatGPT</option>
              </select>
              {translationEngine === "chatgpt" && (
                <button type="button" className="milah-ai-model-btn" onClick={() => runAction(onAiSettings)}>
                  {translationModel || t("Modèle…", "Model…")}
                </button>
              )}
            </div>
          </div>

          <div className="milah-ai-preload-row milah-ai-preload-row--sep">
            <PageJobRow
              key={`tutor-${tutorEngine}`}
              icon="bulb"
              label={t("Aides de lecture", "Word learning hints")}
              job={tutor}
              countLabel={t("Pages suivantes (0 = page actuelle)", "Pages ahead (0 = current page)")}
              disabled={!hasText || running}
            />
            <small className="muted">{t("Affiche des expressions utiles ou des astuces dans le panneau Mot.", "Adds useful phrases or quick tips to the Word inspector.")}</small>
            {tutor.startWholeLesson && (
              <button type="button" className="btn sm ghost" disabled={!hasText || running || tutor.enabled}
                onClick={tutor.startWholeLesson}>
                {t("Précharger les aides pour toute la leçon", "Preload hints for the whole lesson")}
              </button>
            )}
            <div className="milah-ai-engine-row">
              <select
                className="milah-ai-engine-select"
                aria-label={t("Moteur du tuteur", "Tutor engine")}
                value={tutorEngine}
                disabled={tutor.enabled || running}
                onChange={(event) => onTutorEngine(event.target.value === "chatgpt" ? "chatgpt" : "local")}
              >
                <option value="local">{t("IA locale", "Local AI")}</option>
                <option value="chatgpt">ChatGPT</option>
              </select>
              {tutorEngine === "chatgpt" && (
                <button type="button" className="milah-ai-model-btn" onClick={() => runAction(onAiSettings)}>
                  {tutorModel || t("Modèle…", "Model…")}
                </button>
              )}
            </div>
            <label className="milah-ai-auto-row">
              <span>{t("Précharger à l’ouverture", "Auto-preload on open")}</span>
              <Switch label={t("Précharger les fiches tuteur à l’ouverture", "Auto-preload tutor notes on open")} on={tutorAuto} onChange={onTutorAuto} />
            </label>
          </div>

          <div className="page-ai-row milah-ai-preload-row--sep">
            <span className="page-ai-label"><Icon name="sparkle" size={14} /> {t("Simplifier", "Simplify text")}</span>
            <span />
            <button
              type="button"
              className="btn sm soft"
              disabled={!hasText}
              onClick={() => runAction(simplify)}
              aria-label={t("Ouvrir la simplification", "Open text simplification")}
            >
              {t("Ouvrir", "Open")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Switch } from "../../components/ui";
import { errorText } from "../../lib/api";
import { useApp } from "../../lib/store";
import { t } from "../../lib/i18n";
import { tutorPreferences, type TranslationPreloadEngine } from "./pagePreload";
import { MandarinPronunciationAi } from "./ChineseStudy";
import type { PinyinReview } from "./usePinyin";

type Progress = { done: number; total: number; running: boolean; stopping?: boolean; error?: string; failed?: number } | null;
type Job = { progress: Progress; stop(): void };
type PageJob = Job & { start(count: number): void; saveCount(count: number): void; savedCount: string; enabled?: boolean; ready?: boolean };
type TutorJob = Job & { enabled: boolean; start(count: number | null): void };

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
      else if (!active && !disabled && validCount) {
        if (count !== job.savedCount) job.saveCount(Number(count));
        job.start(Number(count));
      }
    }}>
      <span className="page-ai-label"><Icon name={icon} size={15} /> {label}</span>
      <input className="page-ai-count" type="number" min="0" step="1" value={count} disabled={active}
        onChange={(event) => setCount(event.target.value)}
        onBlur={() => {
          if (!validCount) setCount(job.savedCount);
          else if (count !== job.savedCount) job.saveCount(Number(count));
        }}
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
  open: controlledOpen,
  onOpenChange,
  translations,
  tutor,
  hasText,
  lang,
  review,
  audioBusy,
  onAudioHost,
  translationEngine,
  translationModel,
  onAiSettings,
  hideTrigger = false,
}: {
  open?: boolean;
  onOpenChange?(open: boolean): void;
  translations: PageJob;
  tutor: TutorJob;
  hasText: boolean;
  paged?: boolean;
  lang?: string;
  review?: PinyinReview;
  audioBusy?: boolean;
  onAudioHost?(node: HTMLDivElement | null): void;
  translationEngine: TranslationPreloadEngine;
  translationModel?: string;
  onAiSettings(): void;
  hideTrigger?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
  };
  const auto = useApp((s) => s.settings.translation_preload_on_open === "1");
  const setSetting = useApp((s) => s.setSetting);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const tutorActive = tutor.enabled || !!tutor.progress?.running;
  const running = !!translations.progress?.running || !!tutor.progress?.running || !!audioBusy || !!review?.stop;
  const label = t("Outils IA", "AI tools");
  const countLabel = t("Pages d’avance", "Pages ahead");
  const runAction = (run: () => void) => {
    setOpen(false);
    trigger.current?.focus();
    run();
  };

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && (anchor.current?.contains(target) || target.closest("[data-reader-audio-tools]"))) return;
      setOpen(false);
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
    <div ref={anchor} className={`look-anchor no-drag${hideTrigger ? " er-hidden-anchor" : ""}`} data-page-ai={open ? "" : undefined}>
      {!hideTrigger && (
        <button
          ref={trigger}
          type="button"
          className={`icon-btn look-btn ${open || translations.enabled || tutorActive || audioBusy ? "on" : ""}`}
          onKeyDown={(event) => { if (event.key === " ") event.stopPropagation(); }}
          aria-expanded={open}
          aria-label={label}
          title={label}
          onClick={() => setOpen(!open)}
        >
          <Icon name="sparkle" size={17} />
          {running && <span className="page-ai-busy" aria-hidden="true" />}
        </button>
      )}
      {open && (
        <div className="look-pop page-ai-pop milah-ai-pop" role="dialog" aria-label={label}>
          <div className="look-head">
            <h3>{label}</h3>
            <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label={t("Fermer", "Close")}>
              <Icon name="close" size={16} />
            </button>
          </div>
          <div className="milah-ai-scroll">
            <div className="milah-ai-preload-row">
              <div className="page-ai-heading" aria-hidden="true">
                <span>{t("Traductions", "Translations")}</span>
                <span>{countLabel}</span>
              </div>
              <PageJobRow
                key={`tr-${translationEngine}`}
                icon="layers"
                label={t("Traductions", "Instant translations")}
                job={translations}
                countLabel={countLabel}
                disabled={!hasText || running}
              />
              <div className="milah-ai-auto-row">
                <span>{t("Précharger à l’ouverture", "Preload on open")}</span>
                <Switch label={t("Précharger les traductions à l’ouverture", "Preload translations on open")}
                  on={auto} onChange={(on) => void setSetting("translation_preload_on_open", on ? "1" : "0")} />
              </div>
              <ModelLink engine={translationEngine} model={translationModel} onClick={() => runAction(onAiSettings)} />
            </div>

            <TutorPreload tutor={tutor}
              disabled={!hasText || running} onAiSettings={() => runAction(onAiSettings)} />

            {lang === "zh" && review && (
              <MandarinPronunciationAi review={review} onAiSettings={() => runAction(onAiSettings)} />
            )}

            {onAudioHost && <div ref={onAudioHost} className="milah-ai-audio-host" />}
          </div>
        </div>
      )}
    </div>
  );
}


function ModelLink({ engine, model, onClick }: { engine: TranslationPreloadEngine; model?: string; onClick(): void }) {
  const name = engine === "chatgpt" ? ["ChatGPT", model].filter(Boolean).join(" · ") : t("IA locale", "Local AI");
  return (
    <button type="button" className="milah-ai-model-btn" onClick={onClick}>
      {name} · {t("Réglages IA", "AI settings")}
    </button>
  );
}

function TutorPreload({ tutor, disabled, onAiSettings }: {
  tutor: TutorJob;
  disabled: boolean;
  onAiSettings(): void;
}) {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const toast = useApp((s) => s.toast);
  const { keys, scope, engine, model, auto } = tutorPreferences(settings);
  const active = tutor.enabled || !!tutor.progress?.running;
  const save = (key: string, value: string) => {
    void setSetting(key, value).catch((error) => toast(errorText(error), "error"));
  };

  const counts = [...new Set(["0", "1", "3", "5", "10", scope].filter((value) => /^\d+$/.test(value)))]
    .sort((a, b) => Number(a) - Number(b));
  const visible = settings.reader_show_tutor !== "0";
  const preload = () => {
    if (!visible) save("reader_show_tutor", "1");
    tutor.start(scope === "lesson" ? null : Number(scope) || 0);
  };

  return (
    <section className="milah-ai-preload-row milah-ai-preload-row--sep" aria-label={t("Tuteur", "Tutor")}>
      <div className="milah-ai-engine-row">
        <span className="page-ai-label"><Icon name="bulb" size={15} /> {t("Tuteur IA", "AI Tutor")}</span>
      </div>
      <div className="milah-ai-engine-row">
        <select className="milah-ai-engine-select" aria-label={t("Portée du préchargement du tuteur", "Tutor preload scope")}
          value={scope} disabled={active} onChange={(event) => save(keys.scope, event.target.value)}>
          {counts.map((count) => (
            <option key={count} value={count}>{count === "0" ? t("Page actuelle", "Current page")
              : t(`Page actuelle + ${count}`, `Current page + ${count}`)}</option>
          ))}
          <option value="lesson">{t("Toute la leçon", "Whole lesson")}</option>
        </select>
        <button type="button" className="btn sm soft" disabled={active ? tutor.progress?.stopping : disabled}
          onClick={active ? tutor.stop : preload}>
          {active ? t("Arrêter", "Stop") : t("Précharger", "Preload")}
        </button>
      </div>
      <JobStatus progress={tutor.progress} />
      <div className="milah-ai-auto-row">
        <span>{t("Afficher le tuteur dans le panneau", "Show Tutor in sidebar")}</span>
        <Switch label={t("Afficher le tuteur dans le panneau", "Show Tutor in sidebar")} on={visible} onChange={(on) => {
          if (!on && active) tutor.stop();
          save("reader_show_tutor", on ? "1" : "0");
        }} />
      </div>
      <div className="milah-ai-auto-row">
        <span>{t("Précharger à l’ouverture", "Auto-preload on open")}</span>
        <Switch label={t("Précharger le tuteur à l’ouverture", "Auto-preload tutor on open")}
          on={auto} onChange={(on) => { if (on) save("reader_show_tutor", "1"); save(keys.auto, on ? "1" : "0"); }} />
      </div>
      <ModelLink engine={engine} model={model} onClick={onAiSettings} />
    </section>
  );
}

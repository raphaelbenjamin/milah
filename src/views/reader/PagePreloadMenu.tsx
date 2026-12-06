import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Switch } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { useApp } from "../../lib/store";
import type { ChatGptModelCatalog, TutorDepth } from "../../lib/types";
import { t } from "../../lib/i18n";
import { tutorDepthLabel, tutorPreferences, type TranslationPreloadEngine } from "./pagePreload";

type Progress = { done: number; total: number; running: boolean; stopping?: boolean; error?: string; failed?: number } | null;
type Job = { progress: Progress; stop(): void };
type PageJob = Job & { start(count: number): void; savedCount: string; enabled?: boolean; ready?: boolean };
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
  tutors,
  hasText,
  simplify,
  paged,
  translationEngine,
  onTranslationEngine,
  translationModel,
  onAiSettings,
}: {
  translations: PageJob;
  tutors: Record<TutorDepth, TutorJob>;
  hasText: boolean;
  paged: boolean;
  simplify(): void;
  translationEngine: TranslationPreloadEngine;
  onTranslationEngine(engine: TranslationPreloadEngine): void;
  translationModel?: string;
  onAiSettings(): void;
}) {
  const [open, setOpen] = useState(false);
  const [tutorDepth, setTutorDepth] = useState<TutorDepth>("quick");
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const tutorActive = tutors.quick.enabled || tutors.deep.enabled || !!tutors.quick.progress?.running || !!tutors.deep.progress?.running;
  const running = !!translations.progress?.running || !!tutors.quick.progress?.running || !!tutors.deep.progress?.running;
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
        className={`icon-btn look-btn ${open || translations.enabled || tutorActive ? "on" : ""}`}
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

          <TutorPreload tutors={tutors} depth={tutorDepth} onDepth={setTutorDepth}
            disabled={!hasText || running} tutorActive={tutorActive} onAiSettings={() => runAction(onAiSettings)} />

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


function TutorPreload({ tutors, depth, onDepth, disabled, tutorActive, onAiSettings }: {
  tutors: Record<TutorDepth, TutorJob>;
  depth: TutorDepth;
  onDepth(depth: TutorDepth): void;
  disabled: boolean;
  tutorActive: boolean;
  onAiSettings(): void;
}) {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const toast = useApp((s) => s.toast);
  const [catalog, setCatalog] = useState<ChatGptModelCatalog>();
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const { keys, scope, engine, model, auto } = tutorPreferences(settings, depth);
  const useChatGpt = engine === "chatgpt";
  const active = tutors[depth].enabled || !!tutors[depth].progress?.running;
  const otherDepth = depth === "quick" ? "deep" : "quick";
  const other = tutors[otherDepth];
  const otherActive = other.enabled || !!other.progress?.running;
  const save = (key: string, value: string) => {
    void setSetting(key, value).catch((error) => toast(errorText(error), "error"));
  };

  useEffect(() => {
    if (!useChatGpt || catalog) return;
    let current = true;
    setCatalogUnavailable(false);
    void api().chatgptModelCatalog().then((models) => {
      if (current) setCatalog(models);
    }).catch(() => {
      if (current) setCatalogUnavailable(true);
    });
    return () => { current = false; };
  }, [useChatGpt, catalog]);

  const counts = [...new Set(["0", "1", "3", "5", "10", scope].filter((value) => /^\d+$/.test(value)))]
    .sort((a, b) => Number(a) - Number(b));
  const models = catalog?.models ?? [];
  const selectedModel = settings[keys.model] || "";
  const defaultModel = depth === "deep" ? settings.online_model_chatgpt_explain || settings.online_model_chatgpt : settings.online_model_chatgpt;
  const defaultModelLabel = models.find((option) => option.id === defaultModel)?.name || defaultModel;
  const preload = () => tutors[depth].start(scope === "lesson" ? null : Number(scope) || 0);

  return (
    <section className="milah-ai-preload-row milah-ai-preload-row--sep" aria-label={t("Tuteur", "Tutor")}>
      <div className="milah-ai-engine-row">
        <span className="page-ai-label"><Icon name="bulb" size={15} />{t("Tuteur", "Tutor")}</span>
        <select className="milah-ai-engine-select" aria-label={t("Niveau du tuteur", "Tutor level")}
          value={depth} onChange={(event) => onDepth(event.target.value === "deep" ? "deep" : "quick")}>
          <option value="quick">{tutorDepthLabel("quick")}</option>
          <option value="deep">{tutorDepthLabel("deep")}</option>
        </select>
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
        <button type="button" className="btn sm soft" disabled={active ? tutors[depth].progress?.stopping : disabled || tutorActive}
          onClick={active ? tutors[depth].stop : preload}>
          {active ? t("Arrêter", "Stop") : t("Précharger", "Preload")}
        </button>
      </div>
      <JobStatus progress={tutors[depth].progress} />
      {otherActive && (
        <div className="milah-ai-engine-row">
          <button type="button" className="btn sm ghost" disabled={other.progress?.stopping} onClick={other.stop}>
            {t("Arrêter", "Stop")} {tutorDepthLabel(otherDepth)}
          </button>
          <JobStatus progress={other.progress} />
        </div>
      )}
      {depth === "deep" && (
        <small className="page-ai-hint" role={tutors.deep.progress?.total === 0 ? "status" : undefined}>
          {tutors.deep.progress?.total === 0
            ? t("Aucun mot en cours à préparer.", "No Learning words to prepare.")
            : t("Le préchargement Explorer couvre les mots en cours d’apprentissage.", "Explore preloads Learning words.")}
        </small>
      )}
      <div className="milah-ai-engine-row">
        <select className="milah-ai-engine-select" aria-label={t("Moteur du tuteur", "Tutor engine")}
          value={engine} disabled={active} onChange={(event) => save(keys.engine, event.target.value)}>
          <option value="local">{t("IA locale", "Local AI")}</option>
          <option value="chatgpt">ChatGPT</option>
        </select>
        {useChatGpt && (models.length ? (
          <select className="milah-ai-engine-select" aria-label={t("Modèle du tuteur", "Tutor model")}
            value={selectedModel} disabled={active} onChange={(event) => save(keys.model, event.target.value)}>
            <option value="">{defaultModelLabel || t("Modèle par défaut", "Default model")}</option>
            {selectedModel && !models.some((option) => option.id === selectedModel) && <option value={selectedModel}>{selectedModel}</option>}
            {models.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        ) : (
          <button type="button" className="milah-ai-model-btn" onClick={onAiSettings}>
            {catalogUnavailable ? t("Réglages IA", "AI settings") : model || t("Chargement des modèles…", "Loading models…")}
          </button>
        ))}
      </div>
      <div className="milah-ai-auto-row">
        <span>{t("Précharger à l’ouverture", "Auto-preload on open")}</span>
        <Switch label={t("Précharger ce niveau à l’ouverture", "Auto-preload this level on open")}
          on={auto} onChange={(on) => save(keys.auto, on ? "1" : "0")} />
      </div>
    </section>
  );
}

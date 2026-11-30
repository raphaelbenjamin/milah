import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { t } from "../../lib/i18n";
import type { TranslationPreloadEngine } from "./pagePreload";

type Progress = { done: number; total: number; running: boolean; stopping?: boolean; error?: string; failed?: number } | null;
type Job = { progress: Progress; stop(): void; };
type PageJob = Job & { start(count: number): void; savedCount: string; enabled?: boolean; ready?: boolean };

function PageJobRow({ icon, label, job, disabled, countLabel }: {
  icon: "chunks" | "layers"; label: string; job: PageJob; disabled: boolean; countLabel: string;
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

export function PagePreloadMenu({ translations, chunks, explanations, eligible, hasText, simplify, paged, translationEngine, onTranslationEngine, translationModel, onTranslationSettings }: {
  translations: PageJob;
  chunks: PageJob;
  explanations?: Job & { start(): void };
  eligible: boolean;
  hasText: boolean;
  paged: boolean;
  simplify(): void;
  translationEngine: TranslationPreloadEngine;
  onTranslationEngine(engine: TranslationPreloadEngine): void;
  translationModel?: string;
  onTranslationSettings(): void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const running = !!(translations.progress?.running || explanations?.progress?.running);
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
      <button ref={trigger} type="button" className={`icon-btn look-btn ${open || translations.enabled ? "on" : ""}`}
        onKeyDown={(event) => { if (event.key === " ") event.stopPropagation(); }}
        aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
        <Icon name="sparkle" size={17} />
        {(running || chunks.progress?.running) && <span className="page-ai-busy" aria-hidden="true" />}
      </button>
      {open && (
        <div className="look-pop page-ai-pop" role="group" aria-label={label}>
          <div className="page-ai-heading" aria-hidden="true"><span>{t("Outils IA", "AI tools")}</span><span>{countLabel}</span></div>
          <div className="page-ai-row">
            <span className="page-ai-label"><Icon name="sparkle" size={15} /> {t("Simplifier le texte", "Simplify text")}</span>
            <button type="button" className="btn sm soft" disabled={!hasText} onClick={() => runAction(simplify)} aria-label={t("Ouvrir la simplification", "Open text simplification")}>{t("Ouvrir", "Open")}</button>
          </div>
          <PageJobRow icon="chunks" label={t("Découpage en expressions", "Chunk breakdown")} job={chunks} countLabel={countLabel} disabled={!hasText} />
          <div className="page-ai-preload-provider">
            <label>
              {t("Modèle de préchargement", "Preload with")}
              <select className="select" value={translationEngine} disabled={translations.enabled || running}
                onChange={(event) => onTranslationEngine(event.target.value === "chatgpt" ? "chatgpt" : "local")}>
                <option value="local">{t("IA locale", "Local AI")}</option>
                <option value="chatgpt">ChatGPT</option>
              </select>
            </label>
            {translationEngine === "chatgpt" && <button type="button" className="btn sm ghost"
              onClick={() => runAction(onTranslationSettings)}>
              {translationModel || t("Choisir le modèle", "Choose model")}
            </button>}
          </div>
          <PageJobRow key={translationEngine} icon="layers" label={t("Précharger les traductions", "Preload translations")}
            job={translations} countLabel={countLabel} disabled={!hasText || running} />
          {explanations && (
            <div className="page-ai-row">
              <span className="page-ai-label"><Icon name="bulb" size={15} /> {t("Précharger les explications", "Preload explanations")}</span>
              <button type="button" className="btn sm soft"
                disabled={explanations.progress?.stopping || (!explanations.progress?.running && (!eligible || running))}
                onClick={explanations.progress?.running ? explanations.stop : explanations.start}
                aria-label={explanations.progress?.running ? t("Arrêter les explications", "Stop preloading explanations") : t("Lancer les explications", "Go · Preload explanations")}>
                {explanations.progress?.running ? t("Arrêter", "Stop") : t("Lancer", "Go")}
              </button>
              <JobStatus progress={explanations.progress} />
            </div>
          )}
          <p className="page-ai-hint">{paged
            ? t("0 = page actuelle. Le découpage active le mode Expressions.", "0 = current page. Chunk breakdown turns on Chunk Mode.")
            : t("0 = passage actuel. Les passages suivants sont préparés à la suite dans le texte.", "0 = current section. Sections ahead are passages farther down the same scroll.")}</p>
        </div>
      )}
    </div>
  );
}

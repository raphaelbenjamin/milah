import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowDownToLine, Clock, Languages, Loader2 } from "lucide-react";
import { Button, Popover } from "open-glass-ui";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { formatNumber, t } from "../lib/i18n";
import { stageText, useImports } from "../lib/imports";
import {
  chapterPreloadKindLabel,
  chapterPreloadVisible,
  dismissChapterPreload,
  retryChapterPreload,
  useChapterPreparation,
} from "../views/reader/chapterPreparation";
import { Icon } from "./Icon";

export interface UnifiedQueueItem {
  id: string;
  title: string;
  category: "import" | "translations" | "timeline";
  status: "running" | "waiting" | "error";
  subtitle: string;
  progress: number | null;
  onRetry?: () => void;
  onDismiss?: () => void;
}

export function useUnifiedQueue() {
  const importJobs = useImports((s) => s.jobs);
  const retryImport = useImports((s) => s.retry);
  const dismissImport = useImports((s) => s.dismiss);
  const preloadMap = useChapterPreparation((s) => s.jobs);

  const items = useMemo<UnifiedQueueItem[]>(() => {
    const list: UnifiedQueueItem[] = [];

    for (const job of importJobs) {
      if (job.status === "done") continue;
      list.push({
        id: `import:${job.spec.key}`,
        title: job.spec.title,
        category: "import",
        status: job.status === "error" ? "error" : job.status === "running" ? "running" : "waiting",
        subtitle:
          job.status === "error"
            ? (job.error ?? t("Échec de l’import", "Import failed"))
            : job.status === "model"
              ? t("En attente du modèle de transcription", "Waiting for the transcription model")
              : `${stageText(job.stage)}${job.progress === null ? "" : ` · ${Math.round(job.progress)}%`}`,
        progress: job.status === "running" ? job.progress : null,
        onRetry: job.status === "error" ? () => retryImport(job.spec.key) : undefined,
        onDismiss: job.status === "error" ? () => dismissImport(job.spec.key) : undefined,
      });
    }

    const preloads = Object.values(preloadMap)
      .flatMap((entry) => [entry.translations, entry.timeline])
      .filter((job): job is NonNullable<typeof job> => !!job && chapterPreloadVisible(job))
      .sort((a, b) => a.order - b.order);

    for (const job of preloads) {
      const kindLabel = chapterPreloadKindLabel(job.kind);
      const isError = job.status === "failed" || job.status === "partial";
      const isRunning = job.status === "running";
      const hasCount = job.kind === "translations" && typeof job.total === "number" && job.total > 0;
      const pct = isRunning && hasCount ? Math.round(((job.done ?? 0) / job.total!) * 100) : null;
      const subtitle = isError
        ? `${kindLabel} · ${job.detail ?? t("Échec", "Failed")}`
        : isRunning
          ? hasCount
            ? `${kindLabel} · ${formatNumber(job.done ?? 0)} / ${formatNumber(job.total!)}`
            : `${kindLabel} · ${t("En cours", "Running")}`
          : `${kindLabel} · ${t("En attente", "Queued")}`;

      list.push({
        id: `preload:${job.id}:${job.kind}`,
        title: job.title,
        category: job.kind,
        status: isError ? "error" : isRunning ? "running" : "waiting",
        subtitle,
        progress: pct,
        onRetry: isError ? () => retryChapterPreload(job.id, job.kind) : undefined,
        onDismiss: isError ? () => dismissChapterPreload(job.id, job.kind) : undefined,
      });
    }

    return list;
  }, [importJobs, preloadMap, retryImport, dismissImport]);

  const hasErrors = items.some((item) => item.status === "error");
  const hasRunning = items.some((item) => item.status === "running");

  return { items, hasErrors, hasRunning };
}

function CategoryGlyph({ category }: { category: UnifiedQueueItem["category"] }) {
  if (category === "translations") return <Languages size={13} strokeWidth={1.65} aria-hidden="true" />;
  if (category === "timeline") return <Clock size={13} strokeWidth={1.65} aria-hidden="true" />;
  return <ArrowDownToLine size={13} strokeWidth={1.65} aria-hidden="true" />;
}

function QueueList({ items }: { items: UnifiedQueueItem[] }) {
  return (
    <ul className="dock-queue-list">
      {items.map((item) => (
        <li key={item.id} className="dock-queue-item">
          <div className="dock-queue-item__head">
            <span className="dock-queue-item__icon">
              <CategoryGlyph category={item.category} />
            </span>
            <strong className="dock-queue-item__title" dir="auto">{item.title}</strong>
          </div>
          <span className={item.status === "error" ? "import-queue-error dock-queue-item__sub" : "muted dock-queue-item__sub"}>
            {item.subtitle}
          </span>
          {item.status === "running" && (
            <div className={`bar live ${item.progress === null ? "indeterminate" : ""}`} aria-hidden="true">
              <i style={{ width: `${item.progress ?? 30}%` }} />
            </div>
          )}
          {item.status === "error" && (item.onRetry || item.onDismiss) && (
            <div className="import-queue-actions">
              {item.onRetry && (
                <button type="button" className="btn sm soft" onClick={item.onRetry}>
                  {t("Réessayer", "Retry")}
                </button>
              )}
              {item.onDismiss && (
                <button type="button" className="btn sm ghost" onClick={item.onDismiss}>
                  {t("Retirer", "Dismiss")}
                </button>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Liquid Glass queue icon that extends the bottom dock to the right of + Import when active. */
export function DockQueueControl() {
  const { items, hasErrors, hasRunning } = useUnifiedQueue();
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion();
  const label = t("File d’attente", "Queue");

  useEffect(() => {
    if (!items.length) setOpen(false);
  }, [items.length]);

  return (
    <AnimatePresence initial={false}>
      {items.length > 0 ? (
        <motion.div
          key="dock-queue"
          className="immersive-dock-queue"
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
          transition={{ duration: reduced ? 0.01 : 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          <Popover
            label={label}
            material="frosted"
            placement="end"
            open={open}
            onOpenChange={setOpen}
            className="dock-queue-popover"
            trigger={
              <Button
                variant="secondary"
                size="small"
                className={`immersive-dock-queue-btn ${hasErrors ? "has-errors" : ""} ${hasRunning ? "is-running" : ""}`}
                aria-label={`${label} (${formatNumber(items.length)})`}
                title={label}
                leadingIcon={
                  hasRunning ? (
                    <Loader2 size={13} strokeWidth={1.8} className="immersive-dock-queue-spin" />
                  ) : (
                    <ArrowDownToLine size={13} strokeWidth={1.75} />
                  )
                }
              >
                <span className="num">{formatNumber(items.length)}</span>
              </Button>
            }
          >
            <section className="dock-queue-panel" aria-label={label}>
              <header className="dock-queue-panel__head">
                <strong>{label}</strong>
                <span className="dock-queue-panel__count num">{formatNumber(items.length)}</span>
              </header>
              <QueueList items={items} />
            </section>
          </Popover>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** Compact/mobile fallback queue trigger when ImmersiveDock is hidden. */
export function ImportQueueCard() {
  const { items, hasErrors } = useUnifiedQueue();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const label = t("File d’attente", "Queue");

  useEffect(() => {
    if (!items.length) setOpen(false);
  }, [items.length]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (e: PointerEvent) => {
      if (e.target instanceof Node && !anchor.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  if (!items.length) return null;
  return (
    <div
      ref={anchor}
      className="import-queue"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className={`import-queue-toggle ${hasErrors ? "has-errors" : ""}`}
        aria-label={`${label} (${formatNumber(items.length)})`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={label}
        onClick={() => setOpen(!open)}
      >
        <Icon name="download" size={16} />
        <span className="num">{formatNumber(items.length)}</span>
      </button>
      {open && (
        <section id={panelId} className="import-queue-panel" aria-label={label}>
          <header><strong>{label}</strong></header>
          <QueueList items={items} />
        </section>
      )}
    </div>
  );
}

import { Icon } from "./Icon";
import { t } from "../lib/i18n";
import type { LessonSummary } from "../lib/types";
import { chapterPreloadLabel, chapterPreloadPending, queueChapterPreloads, useChapterPreparation } from "../views/reader/chapterPreparation";

export function ChapterPreloadActions({ chapters, onClose }: {
  chapters: Pick<LessonSummary, "id" | "title">[];
  onClose(): void;
}) {
  const id = chapters.length === 1 ? chapters[0].id : undefined;
  const jobs = useChapterPreparation((state) => id === undefined ? undefined : state.jobs[id]);

  return <>
    {(["translations", "timeline"] as const).map((kind) => {
      const job = jobs?.[kind];
      const status = job?.status === "queued" ? t("En attente", "Queued")
        : job?.status === "running" ? t("En cours", "Running")
        : job?.status === "ready" ? t("Prêt", "Ready")
        : job?.status === "partial" ? t("Partiel", "Partial")
        : job?.status === "failed" ? t("Échec", "Failed") : undefined;
      return (
        <button key={kind} type="button" className="menu-item" disabled={!chapters.length || chapterPreloadPending(job)}
          title={job?.detail} onClick={() => { onClose(); queueChapterPreloads(chapters, kind); }}>
          <Icon name={kind === "translations" ? "layers" : "clock"} size={16} />
          <span>{chapterPreloadLabel(kind)}</span>
          {status && <small className="muted">{status}</small>}
        </button>
      );
    })}
  </>;
}

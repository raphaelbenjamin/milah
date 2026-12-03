import { create } from "zustand";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import type { LessonSummary, TimelineEvent } from "../../lib/types";
import { preloadChapterTranslations } from "./pagePreload";

export type ChapterPreloadKind = "translations" | "timeline";
type Chapter = Pick<LessonSummary, "id" | "title">;
type Job = { status: "queued" | "running" | "ready" | "partial" | "failed"; detail?: string };

export const useChapterPreparation = create<{ jobs: Record<number, Partial<Record<ChapterPreloadKind, Job>>> }>(() => ({ jobs: {} }));

export function chapterPreloadPending(job?: Job) {
  return job?.status === "queued" || job?.status === "running";
}

const pendingTimelines = new Map<number, Promise<TimelineEvent[]>>();

export function requestLongTimeline(id: number, refresh = false) {
  const pending = pendingTimelines.get(id);
  if (pending) return pending;
  const task = api().lessonTimeline(id, "long", [], refresh).finally(() => pendingTimelines.delete(id));
  pendingTimelines.set(id, task);
  return task;
}

const queue: { chapter: Chapter; kind: ChapterPreloadKind }[] = [];
let draining = false;

function setJob(id: number, kind: ChapterPreloadKind, job: Job) {
  useChapterPreparation.setState(({ jobs }) => ({ jobs: { ...jobs, [id]: { ...jobs[id], [kind]: job } } }));
}

export function chapterPreloadLabel(kind: ChapterPreloadKind) {
  return kind === "translations" ? t("Précharger les traductions", "Preload translations")
    : t("Précharger la chronologie longue", "Preload Long Timeline");
}

function resultLabel(kind: ChapterPreloadKind) {
  return kind === "translations" ? t("Traductions", "Translations") : t("Chronologie longue", "Long Timeline");
}

export function queueChapterPreloads(chapters: Chapter[], kind: ChapterPreloadKind) {
  let added = 0;
  for (const chapter of chapters) {
    if (chapterPreloadPending(useChapterPreparation.getState().jobs[chapter.id]?.[kind])) continue;
    setJob(chapter.id, kind, { status: "queued" });
    queue.push({ chapter, kind });
    added++;
  }
  if (!added) return;
  useApp.getState().toast(added === 1 && chapters.length === 1
    ? t(`Ajouté à la file · ${chapters[0].title}`, `Queued · ${chapters[0].title}`)
    : t(`${added} leçons ajoutées à la file`, `${added} lessons queued`));
  void drainQueue();
}

async function drainQueue() {
  if (draining) return;
  draining = true;
  try {
    let item: (typeof queue)[number] | undefined;
    while ((item = queue.shift())) {
      const { chapter, kind } = item;
      setJob(chapter.id, kind, { status: "running" });
      try {
        if (kind === "translations") {
          const engine = useApp.getState().settings.translation_preload_engine === "chatgpt" ? "chatgpt" : "local";
          const { done, total } = await preloadChapterTranslations(chapter.id, engine);
          if (done < total) {
            const detail = t(`${done} traductions prêtes sur ${total}. Relancez pour réessayer.`,
              `${done} of ${total} translations ready. Run preload again to retry.`);
            setJob(chapter.id, kind, { status: "partial", detail });
            useApp.getState().toast(`${chapter.title} · ${detail}`);
            continue;
          }
        } else {
          await requestLongTimeline(chapter.id);
        }
        setJob(chapter.id, kind, { status: "ready" });
        const label = resultLabel(kind);
        useApp.getState().toast(t(`${label} · prêt · ${chapter.title}`, `${label} ready · ${chapter.title}`), "light");
      } catch (error) {
        const detail = errorText(error);
        setJob(chapter.id, kind, { status: "failed", detail });
        useApp.getState().toast(`${chapter.title} · ${detail}`, "error");
      }
    }
  } finally {
    draining = false;
  }
}

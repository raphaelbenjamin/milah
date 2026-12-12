import { create } from "zustand";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import type { LessonSummary, TimelineEvent } from "../../lib/types";
import { preloadChapterTranslations } from "./pagePreload";

export type ChapterPreloadKind = "translations" | "timeline";
type Chapter = Pick<LessonSummary, "id" | "title">;
export type ChapterPreparationJob = {
  id: number;
  title: string;
  kind: ChapterPreloadKind;
  status: "queued" | "running" | "ready" | "partial" | "failed";
  detail?: string;
  done?: number;
  total?: number;
  order: number;
};

export const useChapterPreparation = create<{ jobs: Record<number, Partial<Record<ChapterPreloadKind, ChapterPreparationJob>>> }>(() => ({ jobs: {} }));

export function useChapterPreloadStatus() {
  return useChapterPreparation((state) => state.jobs);
}

export function parsePreloadedLessons(raw?: string): Record<number, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const id = Number(k);
      const count = Number(v);
      if (Number.isInteger(id) && count > 0) out[id] = count;
    }
    return out;
  } catch {
    return {};
  }
}

export function usePreloadedLessons(): Record<number, number> {
  const raw = useApp((s) => s.settings.preloaded_translation_lessons);
  return parsePreloadedLessons(raw);
}

async function markLessonPreloaded(lessonId: number, count: number) {
  if (count <= 0) return;
  const app = useApp.getState();
  const current = parsePreloadedLessons(app.settings.preloaded_translation_lessons);
  if ((current[lessonId] || 0) >= count) return;
  current[lessonId] = count;
  await app.setSetting("preloaded_translation_lessons", JSON.stringify(current)).catch(() => {});
}

export function chapterPreloadPending(job?: Pick<ChapterPreparationJob, "status">) {
  return job?.status === "queued" || job?.status === "running";
}

export function chapterPreloadVisible(job?: Pick<ChapterPreparationJob, "status">) {
  return job?.status === "queued" || job?.status === "running" || job?.status === "partial" || job?.status === "failed";
}

const pendingTimelines = new Map<number, Promise<TimelineEvent[]>>();

export function requestLongTimeline(id: number, refresh = false) {
  const pending = pendingTimelines.get(id);
  if (pending) return pending;
  const task = api().lessonTimeline(id, "long", [], refresh).finally(() => pendingTimelines.delete(id));
  pendingTimelines.set(id, task);
  return task;
}

const queue: { chapter: Chapter; kind: ChapterPreloadKind; order: number }[] = [];
let draining = false;
let nextOrder = 0;

function setJob(id: number, kind: ChapterPreloadKind, job: ChapterPreparationJob) {
  useChapterPreparation.setState(({ jobs }) => ({ jobs: { ...jobs, [id]: { ...jobs[id], [kind]: job } } }));
}

export function dismissChapterPreload(id: number, kind: ChapterPreloadKind) {
  useChapterPreparation.setState(({ jobs }) => {
    const entry = jobs[id];
    const current = entry?.[kind];
    if (!current || chapterPreloadPending(current)) return { jobs };
    const nextEntry = { ...entry };
    delete nextEntry[kind];
    const nextJobs = { ...jobs };
    if (Object.keys(nextEntry).length) nextJobs[id] = nextEntry;
    else delete nextJobs[id];
    return { jobs: nextJobs };
  });
}

export function retryChapterPreload(id: number, kind: ChapterPreloadKind) {
  const current = useChapterPreparation.getState().jobs[id]?.[kind];
  if (!current || chapterPreloadPending(current)) return;
  queueChapterPreloads([{ id: current.id, title: current.title }], kind);
}

export function chapterPreloadLabel(kind: ChapterPreloadKind) {
  return kind === "translations" ? t("Précharger les traductions", "Preload translations")
    : t("Précharger la chronologie longue", "Preload Long Timeline");
}

export function chapterPreloadKindLabel(kind: ChapterPreloadKind) {
  return kind === "translations" ? t("Traductions", "Translations") : t("Chronologie longue", "Long Timeline");
}

export function queueChapterPreloads(chapters: Chapter[], kind: ChapterPreloadKind) {
  let added = 0;
  for (const chapter of chapters) {
    if (chapterPreloadPending(useChapterPreparation.getState().jobs[chapter.id]?.[kind])) continue;
    const order = ++nextOrder;
    setJob(chapter.id, kind, { id: chapter.id, title: chapter.title, kind, status: "queued", order });
    queue.push({ chapter, kind, order });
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
      const { chapter, kind, order } = item;
      setJob(chapter.id, kind, { id: chapter.id, title: chapter.title, kind, status: "running", order });
      try {
        if (kind === "translations") {
          const engine = useApp.getState().settings.translation_preload_engine === "chatgpt" ? "chatgpt" : "local";
          const { done, total } = await preloadChapterTranslations(chapter.id, engine, (doneSoFar, totalCount) => {
            setJob(chapter.id, kind, {
              id: chapter.id,
              title: chapter.title,
              kind,
              status: "running",
              done: doneSoFar,
              total: totalCount,
              order,
            });
          });
          if (done < total) {
            if (done > 0) void markLessonPreloaded(chapter.id, done);
            const detail = t(`${done} traductions prêtes sur ${total}. Relancez pour réessayer.`,
              `${done} of ${total} translations ready. Run preload again to retry.`);
            setJob(chapter.id, kind, { id: chapter.id, title: chapter.title, kind, status: "partial", detail, done, total, order });
            useApp.getState().toast(`${chapter.title} · ${detail}`);
            continue;
          }
          void markLessonPreloaded(chapter.id, Math.max(done, 1));
        } else {
          await requestLongTimeline(chapter.id);
        }
        setJob(chapter.id, kind, { id: chapter.id, title: chapter.title, kind, status: "ready", order });
        const label = chapterPreloadKindLabel(kind);
        useApp.getState().toast(t(`${label} · prêt · ${chapter.title}`, `${label} ready · ${chapter.title}`), "light");
      } catch (error) {
        const detail = errorText(error);
        setJob(chapter.id, kind, { id: chapter.id, title: chapter.title, kind, status: "failed", detail, order });
        useApp.getState().toast(`${chapter.title} · ${detail}`, "error");
      }
    }
  } finally {
    draining = false;
  }
}

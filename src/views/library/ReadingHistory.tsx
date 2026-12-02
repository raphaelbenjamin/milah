import { BookCover, Cover, KIND } from "../../components/Cover";
import { Icon } from "../../components/Icon";
import { count, t } from "../../lib/i18n";
import { pagesOf, type BookView } from "../../lib/playlists";
import { formatDuration, useApp } from "../../lib/store";
import type { LessonSummary } from "../../lib/types";

interface HistoryItem {
  lesson: LessonSummary;
  book?: BookView;
}

/** Use the exact chapter last opened, even when the collection is sorted by title. */
export function readingHistory(lessons: LessonSummary[], bookOf: Map<number, BookView>) {
  const opened = lessons.filter(l => l.opened_at).sort((a, b) => b.opened_at! - a.opened_at!);
  const resume = opened.find(l => !l.completed);
  if (!resume) return null;
  const seen = new Set<BookView | number>([bookOf.get(resume.id) ?? resume.id]);
  const recent: HistoryItem[] = [];
  for (const lesson of opened) {
    const book = bookOf.get(lesson.id);
    const key = book ?? lesson.id;
    if (seen.has(key)) continue;
    recent.push({ lesson, book });
    seen.add(key);
    if (recent.length === 2) break;
  }
  return { current: { lesson: resume, book: bookOf.get(resume.id) }, recent };
}

function Artwork({ lesson, book }: HistoryItem) {
  return book ? <BookCover lesson={book.ls[0]} title={book.p.name} bare editorial /> : <Cover lesson={lesson} bare editorial />;
}

function position({ lesson }: HistoryItem) {
  if (lesson.completed) return t("Terminé", "Finished");
  if (lesson.has_media && lesson.position > 1) return formatDuration(lesson.position);
  const pages = pagesOf(lesson.word_count);
  const page = Math.min(lesson.page + 1, pages);
  return t(`Page ${page}`, `Page ${page}`);
}

export function ReadingHistory({ current, recent }: NonNullable<ReturnType<typeof readingHistory>>) {
  const openLesson = useApp(s => s.openLesson);
  const open = ({ lesson, book }: HistoryItem) => openLesson(lesson.id, book ? { playlist: book.p.id } : undefined);
  const { book, lesson } = current;
  const title = book?.p.name || lesson.title;
  const kind = book ? t("Livre", "Book") : (KIND[lesson.kind] ?? KIND.text).label;
  return (
    <section className="reading-history" aria-label={t("Lectures récentes", "Reading history")}>
      <div className="reading-feature">
        <div className="reading-feature-art"><Artwork {...current} /></div>
        <div className="reading-feature-copy">
          <span className="reading-feature-kind">{kind} · {book ? count(book.ls.length, "chapitre", "chapitres", "chapter", "chapters") : lesson.has_media && lesson.duration > 0 ? formatDuration(lesson.duration) : count(lesson.word_count, "mot", "mots", "word", "words")}</span>
          <h2 dir="auto" title={title}>{title}</h2>
          <p className="reading-position">
            {book && <bdi title={lesson.title}>{lesson.title}</bdi>}
            <span>{position(current)}</span>
          </p>
          <button className="reading-resume" onClick={() => open(current)}>
            {lesson.has_media && lesson.position > 1 ? t("Reprendre la leçon", "Continue lesson") : t("Reprendre la lecture", "Continue reading")}
            <Icon name="right" size={14} />
          </button>
        </div>
      </div>
      {recent.length > 0 && (
        <div className="reading-recents">
          <h2>{t("Ouverts récemment", "Recently opened")}</h2>
          {recent.map(item => {
            const name = item.book?.p.name || item.lesson.title;
            return (
              <button key={item.lesson.id} className="reading-recent" onClick={() => open(item)} title={name}>
                <span className="reading-recent-art"><Artwork {...item} /></span>
                <span className="reading-recent-copy">
                  <strong dir="auto">{name}</strong>
                  <small>{position(item)}</small>
                </span>
                <Icon name="right" size={13} />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

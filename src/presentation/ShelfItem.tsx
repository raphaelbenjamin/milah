import { BookCover, Cover } from "../components/Cover";
import { Icon } from "../components/Icon";
import { MilaProgressBar } from "../components/mila";
import { count, t } from "../lib/i18n";
import { readBook } from "../lib/playlists";
import { formatDuration, useApp } from "../lib/store";
import { EntryMenu, kindOf, progressOfEntry, titleOf, useEntryMenu, type Entry, type EntryActions } from "../views/library/entries";

interface Props {
  entry: Entry;
  query: string;
  actions: EntryActions;
  selecting: boolean;
  picked: boolean;
  onPick(range: boolean): void;
}

export function ShelfItem({ entry, query, actions, selecting, picked, onPick }: Props) {
  const { menu, setMenu, onContextMenu } = useEntryMenu();
  const openLesson = useApp((s) => s.openLesson);
  const title = titleOf(entry);
  const percent = Math.round(progressOfEntry(entry) * 100);
  const book = entry.b;
  const term = query.trim().toLowerCase();
  const matches = term && book && !selecting
    ? book.ls.filter(chapter => chapter.title.toLowerCase().includes(term))
    : [];
  const chapterLink = (chapter: NonNullable<typeof book>["ls"][number]) => (
    <button key={chapter.id} type="button" title={chapter.title} onClick={() => book && readBook(book, chapter.id)}>
      <Icon name="book" size={13} /><bdi>{chapter.title}</bdi>
    </button>
  );
  const open = (range: boolean) => {
    if (selecting) onPick(range);
    else if (entry.b) readBook(entry.b);
    else openLesson(entry.l.id);
  };

  const secondaryLabel = book
    ? count(book.ls.length, "chapitre", "chapitres", "chapter", "chapters")
    : entry.l.has_media && entry.l.duration > 0
      ? `${kindOf(entry)} · ${formatDuration(entry.l.duration)}`
      : kindOf(entry);

  return (
    <article
      className="shelf-item mila-card"
      data-selected={picked || undefined}
      onContextMenu={selecting ? undefined : onContextMenu}
    >
      <div className="shelf-art mila-card-art">
        {book ? (
          <BookCover
            lesson={book.ls[0]}
            title={title}
            editable={!selecting}
            also={book.ls.slice(1).map((l) => l.id)}
            bare
            editorial
          />
        ) : (
          <Cover lesson={entry.l!} editable={!selecting} bare editorial />
        )}
        <button
          type="button"
          className="shelf-open"
          aria-label={selecting ? t(`Sélectionner ${title}`, `Select ${title}`) : t(`Ouvrir ${title}`, `Open ${title}`)}
          aria-pressed={selecting ? picked : undefined}
          title={title}
          onClick={(event) => open(event.shiftKey)}
        />
        {selecting ? (
          <span className="shelf-check" aria-hidden="true">
            {picked ? <Icon name="check" size={13} stroke={2.4} /> : null}
          </span>
        ) : null}
      </div>

      <div className="mila-card-body">
        <div className="mila-card-title-row">
          <h3 className="mila-card-heading" dir="auto" title={title}>
            <button
              type="button"
              className="mila-card-title"
              tabIndex={-1}
              title={title}
              onClick={(event) => open(event.shiftKey)}
            >
              {title}
            </button>
          </h3>
          <EntryMenu e={entry} actions={actions} open={menu} setOpen={setMenu} />
        </div>

        <div className="mila-card-meta">
          {book ? (
            <button
              type="button"
              className="mila-card-meta-btn"
              onClick={actions.onChapters}
              disabled={selecting}
            >
              {secondaryLabel}
            </button>
          ) : (
            <span className="mila-card-meta-label">{secondaryLabel}</span>
          )}

          {percent >= 100 ? (
            <span className="mila-card-done" aria-label={t("Terminé", "Finished")}>
              <Icon name="check" size={11} stroke={2.4} />
              <span>100%</span>
            </span>
          ) : percent > 0 ? (
            <span className="mila-card-progress" aria-label={`${percent}%`}>
              <MilaProgressBar value={percent} max={100} className="mila-card-progress-bar" />
              <span className="num">{percent}%</span>
            </span>
          ) : null}
        </div>
        {matches.length > 0 && (
          <div className="chapter-match" aria-label={t("Chapitres correspondants", "Matching chapters")}>
            {matches.slice(0, 2).map(chapterLink)}
            {matches.length > 2 && <details key={term}>
              <summary>{count(matches.length - 2, "autre chapitre", "autres chapitres", "more chapter", "more chapters")}</summary>
              {matches.slice(2).map(chapterLink)}
            </details>}
          </div>
        )}
      </div>
    </article>
  );
}

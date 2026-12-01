import { BookCover, Cover } from "../components/Cover";
import { Icon } from "../components/Icon";
import { count, t } from "../lib/i18n";
import { readBook } from "../lib/playlists";
import { useApp } from "../lib/store";
import { EntryMenu, kindOf, progressOfEntry, titleOf, useEntryMenu, type Entry, type EntryActions } from "../views/library/entries";

interface Props {
  entry: Entry;
  actions: EntryActions;
  selecting: boolean;
  picked: boolean;
  onPick(range: boolean): void;
}

export function ShelfItem({ entry, actions, selecting, picked, onPick }: Props) {
  const { menu, setMenu, onContextMenu } = useEntryMenu();
  const openLesson = useApp(s => s.openLesson);
  const title = titleOf(entry);
  const percent = Math.round(progressOfEntry(entry) * 100);
  const book = entry.b;
  const open = (range: boolean) => {
    if (selecting) onPick(range);
    else if (entry.b) readBook(entry.b);
    else openLesson(entry.l.id);
  };
  return <article className="shelf-item" data-selected={picked || undefined} onContextMenu={selecting ? undefined : onContextMenu}>
    <div className="shelf-art">
      {book ? <BookCover lesson={book.ls[0]} title={title} editable={!selecting} also={book.ls.slice(1).map(l => l.id)} bare /> : <Cover lesson={entry.l!} editable={!selecting} bare />}
      <button className="shelf-open" aria-label={selecting ? t(`Sélectionner ${title}`, `Select ${title}`) : t(`Ouvrir ${title}`, `Open ${title}`)}
        aria-pressed={selecting ? picked : undefined}
        onClick={event => open(event.shiftKey)} />
      {selecting && <span className="shelf-check">{picked && <Icon name="check" size={14} />}</span>}
    </div>
    <div className="shelf-caption">
      <h3 className="lesson-title" dir="auto"><button tabIndex={-1} onClick={event => open(event.shiftKey)}>{title}</button></h3>
      <EntryMenu e={entry} actions={actions} open={menu} setOpen={setMenu} />
    </div>
    <div className="shelf-info">
      {book ? <button onClick={actions.onChapters} disabled={selecting}>{count(book.ls.length, "chapitre", "chapitres", "chapter", "chapters")}</button> : <span>{kindOf(entry)}</span>}
      {percent > 0 && <span className="shelf-progress"><progress value={percent} max={100} />{percent}%</span>}
    </div>
  </article>;
}

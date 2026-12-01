import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AddToPlaylist } from "../components/AddToPlaylist";
import { BookCover, Cover } from "../components/Cover";
import { WindowBar, SearchField, ToolButton } from "../presentation/WindowControls";
import { ShelfItem } from "../presentation/ShelfItem";
import { Icon } from "../components/Icon";
import { ScrollTop, Sheet } from "../components/ui";
import { api, errorText } from "../lib/api";
import { confirmAsk } from "../lib/dialogs";
import { count, t } from "../lib/i18n";
import { STARTERS, langInfo, starterCollection } from "../lib/langs";
import { bookView, isBook, markRead, pagesOf, planBook, readBook, type BookView } from "../lib/playlists";
import { formatDuration, useApp } from "../lib/store";
import { isWindows } from "../lib/platform";
import type { LessonSummary, Playlist } from "../lib/types";
import { LibraryList } from "./library/LibraryList";
import {

  completedOf,
  firstDesc,
  idsOf,
  lessonsIn,
  parseSort,
  sortEntries,
  sortText,

  viewOf,
  type Entry,
  type EntryActions,
  type LibraryView,
  type SortKey,
} from "./library/entries";

type Filter = "all" | "text" | "audio" | "book" | "done";

const BATCH: Record<LibraryView, number> = { large: 24, small: 48, list: 60 };

export function Library() {
  const lang = useApp((s) => s.lang)();
  const langSetting = useApp((s) => s.settings.lang);
  const version = useApp((s) => s.libraryVersion);
  const bump = useApp((s) => s.bumpLibrary);
  const openImport = useApp((s) => s.openImport);
  const openLesson = useApp((s) => s.openLesson);
  const openPlaylist = useApp((s) => s.openPlaylist);
  const go = useApp((s) => s.go);
  const toast = useApp((s) => s.toast);
  const known = useApp((s) => s.knownCount);
  const view = viewOf(useApp((s) => s.settings.library_view));
  const sort = parseSort(useApp((s) => s.settings.library_sort));
  const setSetting = useApp((s) => s.setSetting);
  const [lessons, setLessons] = useState<LessonSummary[] | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  // l'entrée en cascade ne vaut que pour la première apparition des leçons (et pour
  // une autre présentation) ; ensuite (recherche, filtre), les cartes apparaissent et glissent sans attendre
  const [intro, setIntro] = useState(true);
  useEffect(() => {
    if (!lessons || !intro) return;
    const timer = window.setTimeout(() => setIntro(false), 900);
    return () => window.clearTimeout(timer);
  }, [lessons, intro]);
  const firstView = useRef(view);
  useEffect(() => {
    if (firstView.current === view) return;
    firstView.current = view;
    setIntro(true);
  }, [view]);

  useEffect(() => {
    Promise.all([api().lessonsList(lang), api().playlistsList(lang)])
      .then(([ls, ps]) => {
        setLessons(ls);
        setPlaylists(ps);
      })
      .catch((e) => toast(errorText(e), "error"));
  }, [lang, langSetting, version, toast]);

  // « Voir plus » : nombre d'éléments affichés, et d'où se lèvent ceux qui viennent d'arriver
  const [limit, setLimit] = useState(BATCH[view]);
  const [risen, setRisen] = useState<number | null>(null);
  useEffect(() => {
    setLimit(BATCH[view]);
    setRisen(null);
  }, [lang, filter, query, view]);
  useEffect(() => {
    if (risen === null) return;
    const timer = window.setTimeout(() => setRisen(null), 900);
    return () => window.clearTimeout(timer);
  }, [risen]);
  const showMore = () => {
    setRisen(limit);
    setLimit((n) => n + BATCH[view]);
  };

  // livres : leurs chapitres ne font qu'une carte, à la place du plus récemment lu
  const books = useMemo(() => {
    if (!lessons) return [];
    const byId = new Map(lessons.map((l) => [l.id, l]));
    return playlists
      .filter(isBook)
      .map((p) => bookView(p, byId))
      .filter((b): b is BookView => !!b);
  }, [lessons, playlists]);
  const bookOf = useMemo(() => {
    const m = new Map<number, BookView>();
    for (const b of books) for (const l of b.ls) if (!m.has(l.id)) m.set(l.id, b);
    return m;
  }, [books]);
  const entries = useMemo<Entry[]>(() => {
    if (!lessons) return [];
    const out: Entry[] = [];
    const placed = new Set<number>();
    for (const l of lessons) {
      const b = bookOf.get(l.id);
      if (!b) out.push({ key: `l${l.id}`, l });
      else if (!placed.has(b.p.id)) {
        placed.add(b.p.id);
        out.push({ key: `b${b.p.id}`, b });
      }
    }
    return out;
  }, [lessons, bookOf]);

  const resume = useMemo(() => lessons?.find((l) => l.opened_at && !l.completed), [lessons]);
  const resumeBook = resume ? bookOf.get(resume.id) : undefined;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const has = (s: string) => s.toLowerCase().includes(q);
    const list = entries.filter((e) => {
      if (e.b) {
        if (q && !(has(e.b.p.name) || e.b.ls.some((l) => has(l.title)))) return false;
        if (filter === "text") return false;
        if (filter === "audio") return e.b.hasMedia;
        if (filter === "done") return e.b.completed;
        return true;
      }
      const l = e.l;
      if (q && !(has(l.title) || has(l.collection))) return false;
      if (filter === "text") return ["text", "web", "pdf", "subtitles", "simplified"].includes(l.kind);
      if (filter === "audio") return l.has_media;
      if (filter === "book") return l.kind === "book";
      if (filter === "done") return l.completed;
      return true;
    });
    // les cartes gardent l'ordre de lecture ; la liste se trie par colonne
    return sortEntries(list, sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, filter, query, view, sort.key, sort.desc]);

  const onSort = (key: SortKey) => {
    const desc = sort.key === key ? !sort.desc : firstDesc(key);
    void setSetting("library_sort", sortText({ key, desc }));
  };

  const addStarter = async () => {
    const s = STARTERS[lang];
    const id = await api().lessonCreate({ lang, title: s.title, text: s.text, collection: starterCollection(), kind: "text" });
    bump();
    openLesson(id);
  };

  /** Supprime des leçons et des livres (avec tous leurs chapitres), après confirmation. */
  const removeEntries = async (list: Entry[]) => {
    if (!list.length) return false;
    const lone = list.filter((e) => e.l).map((e) => e.l!);
    const bks = list.filter((e) => e.b).map((e) => e.b!);
    const ids = [...lone.map((l) => l.id), ...bks.flatMap((b) => b.ls.map((l) => l.id))];
    const what = [
      lone.length ? count(lone.length, "leçon", "leçons", "lesson", "lessons") : "",
      bks.length ? count(bks.length, "livre", "livres", "book", "books") : "",
    ]
      .filter(Boolean)
      .join(t(" et ", " and "));
    const ok = await confirmAsk(
      list.length === 1 && lone.length
        ? t(`Supprimer « ${lone[0].title} » ? Les mots appris sont conservés.`, `Delete “${lone[0].title}”? The words you learned are kept.`)
        : list.length === 1
          ? t(
              `Supprimer le livre « ${bks[0].p.name} » et ses ${count(bks[0].ls.length, "leçon", "leçons", "", "")} ? Les mots appris sont conservés.`,
              `Delete the book “${bks[0].p.name}” and its ${count(bks[0].ls.length, "", "", "lesson", "lessons")}? The words you learned are kept.`,
            )
          : t(`Supprimer ${what} ? Les mots appris sont conservés.`, `Delete ${what}? The words you learned are kept.`),
      list.length === 1 && bks.length ? t("Supprimer le livre", "Delete the book") : ids.length === 1 ? t("Supprimer la leçon", "Delete the lesson") : t("Supprimer", "Delete"),
      t("Supprimer", "Delete"),
    );
    if (!ok) return false;
    try {
      await api().lessonsDelete(ids);
      // un livre sans chapitre n'a plus de raison d'être dans les playlists
      for (const b of bks) await api().playlistDelete(b.p.id);
    } catch (e) {
      toast(errorText(e), "error");
      bump();
      return false;
    }
    const app = useApp.getState();
    for (const id of ids) app.forgetLesson(id);
    if (bks.some((b) => b.p.id === app.queue)) useApp.setState({ queue: null });
    toast(
      list.length === 1 && bks.length
        ? t("Livre supprimé", "Book deleted")
        : bks.length
          ? t(`${what} supprimé${list.length > 1 ? "s" : ""}`, `${what} deleted`)
          : count(ids.length, "leçon supprimée", "leçons supprimées", "lesson deleted", "lessons deleted"),
    );
    bump();
    return true;
  };

  /** Leçons et livres lus, ou de nouveau à lire ; un livre se reprend alors à son premier chapitre. */
  const markEntries = async (list: Entry[], read: boolean) => {
    await Promise.all(list.filter((e) => e.b).map((e) => api().playlistUpdate(e.b!.p.id, { current: 0 }).catch(() => {})));
    const b = list.length === 1 ? list[0].b : undefined;
    return markRead(
      list.flatMap(idsOf),
      read,
      b && (read ? t(`« ${b.p.name} » est marqué comme lu`, `“${b.p.name}” marked as read`) : t(`« ${b.p.name} » est marqué comme non lu`, `“${b.p.name}” marked as unread`)),
    );
  };

  // ---------- sélection de plusieurs éléments (pour les supprimer ou les marquer lus d'un coup) ----------
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [bookPlan, setBookPlan] = useState<ReturnType<typeof planBook> | null>(null);
  const [bookTitle, setBookTitle] = useState("");
  const [grouping, setGrouping] = useState(false);
  // dernier élément touché : Maj + clic coche tout l'intervalle jusqu'à lui
  const pickFrom = useRef<string | null>(null);
  const startSelect = (first?: string) => {
    setSelecting(true);
    setPicked(new Set(first === undefined ? [] : [first]));
    pickFrom.current = first ?? null;
  };
  const stopSelect = () => {
    setSelecting(false);
    setPicked(new Set());
    pickFrom.current = null;
  };
  const pick = (key: string, range: boolean) => {
    // lu avant la mise à jour : React l'applique plus tard, pickFrom aura déjà changé
    const fromKey = pickFrom.current;
    pickFrom.current = key;
    setPicked((now) => {
      const next = new Set(now);
      const from = fromKey === null ? -1 : shown.findIndex((x) => x.key === fromKey);
      const to = shown.findIndex((x) => x.key === key);
      if (range && from >= 0 && to >= 0) {
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) next.add(shown[i].key);
      } else if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };
  const allPicked = shown.length > 0 && shown.every((e) => picked.has(e.key));
  const pickAll = () => setPicked(allPicked ? new Set() : new Set(shown.map((e) => e.key)));
  // ce qui est coché reste visible : un filtre ou une recherche décoche ce qu'il cache
  useEffect(() => {
    setPicked((now) => {
      const keys = new Set(shown.map((e) => e.key));
      const kept = [...now].filter((k) => keys.has(k));
      return kept.length === now.size ? now : new Set(kept);
    });
  }, [shown]);
  const pickedEntries = shown.filter((e) => picked.has(e.key));
  const pickedLessons = pickedEntries.reduce((n, e) => n + lessonsIn(e), 0);
  const pickedRead = pickedEntries.length > 0 && pickedEntries.every(completedOf);
  const bookCandidates = pickedEntries.flatMap((e) => e.l ? [e.l] : []);
  const canGroup = bookCandidates.length >= 2 && bookCandidates.length === pickedEntries.length;
  const startGroup = () => {
    if (!canGroup) return;
    const plan = planBook(bookCandidates);
    setBookTitle(plan.title);
    setBookPlan(plan);
  };
  const saveGroup = async () => {
    if (!bookPlan || !bookTitle.trim() || grouping) return;
    setGrouping(true);
    try {
      await api().bookGroup(lang, bookTitle, bookPlan.chapters.map((l) => l.id));
      setBookPlan(null);
      stopSelect();
      if (filter === "text") setFilter("book");
      bump();
      toast(t("Livre créé", "Book created"));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setGrouping(false);
    }
  };
  const removePicked = async () => {
    if (await removeEntries(shown.filter((e) => picked.has(e.key)))) stopSelect();
  };
  useEffect(() => {
    if (!selecting || bookPlan) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const typing = e.target instanceof HTMLElement && !!e.target.closest("input, textarea, select, [contenteditable]");
      if (e.key === "Escape") {
        e.preventDefault();
        stopSelect();
      } else if (!typing && (isWindows ? e.ctrlKey : e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setPicked(new Set(shown.map((x) => x.key)));
      } else if (!typing && (e.key === "Backspace" || e.key === "Delete") && picked.size) {
        e.preventDefault();
        void removePicked();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // menu Édition › Sélectionner des leçons
  useEffect(() => {
    const onMenu = () => startSelect();
    window.addEventListener("lumen:select-lessons", onMenu);
    return () => window.removeEventListener("lumen:select-lessons", onMenu);
  }, []);

  const [adding, setAdding] = useState<LessonSummary | null>(null);
  const [renaming, setRenaming] = useState<Entry | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const rename = (e: Entry) => {
    setNewTitle(e.b ? e.b.p.name : e.l.title);
    setRenaming(e);
  };
  const saveRename = async () => {
    const title = newTitle.trim();
    if (!renaming || !title) return;
    try {
      if (renaming.b) {
        // le livre, et la collection de ses chapitres (affichée dans le lecteur)
        await api().playlistUpdate(renaming.b.p.id, { name: title });
        await Promise.all(renaming.b.ls.map((l) => api().lessonUpdate(l.id, { collection: title })));
      } else await api().lessonUpdate(renaming.l.id, { title });
    } catch (e) {
      toast(errorText(e), "error");
    }
    setRenaming(null);
    bump();
  };

  const actions = (e: Entry): EntryActions => ({
    onSelect: () => startSelect(e.key),
    onDelete: () => void removeEntries([e]),
    onRename: () => rename(e),
    onMark: () => void markEntries([e], !completedOf(e)),
    onPlaylist: e.l ? () => setAdding(e.l) : undefined,
    onRead: e.b ? () => readBook(e.b) : undefined,
    onChapters: e.b ? () => openPlaylist(e.b.p.id) : undefined,
  });

  const resumePage = resume ? Math.min(resume.page + 1, pagesOf(resume.word_count)) : 0;
  const galleryModes = [
    { mode: "large", label: t("Grande galerie", "Large gallery"), icon: "bigcards" },
    { mode: "small", label: t("Petite galerie", "Small gallery"), icon: "smallcards" },
    { mode: "list", label: t("Liste", "List"), icon: "rows" },
  ] as const;
  const rise = (i: number) => (intro ? i : risen !== null && i >= risen ? i - risen : undefined);
  const page = shown.slice(0, limit);
  const more = shown.slice(limit).reduce((n, e) => n + lessonsIn(e), 0);

  return (
    <>
      <WindowBar title="Mila">
        <SearchField label={t("Rechercher dans la bibliothèque", "Search library")} value={query} onChange={setQuery} />
      </WindowBar>
      <div className="collection-scroll" ref={scroller}>
        <div className="collection">
          <header className="collection-heading">
            <div><h1>{t("Bibliothèque", "Library")}</h1>
              <p>{langInfo(lang).name} · {count(entries.length, "titre", "titres", "title", "titles")} · {count(known, "mot connu", "mots connus", "known word", "known words")}</p>
            </div>
            {resume && <button className="resume-strip" onClick={() => openLesson(resume.id, resumeBook ? { playlist: resumeBook.p.id } : undefined)}>
              <span className="resume-thumb">{resumeBook ? <BookCover lesson={resumeBook.ls[0]} title={resumeBook.p.name} bare /> : <Cover lesson={resume} bare />}</span>
              <span><small>{t("Reprendre", "Continue reading")} · {resume.position > 1 && resume.has_media ? formatDuration(resume.position) : t(`Page ${resumePage}`, `Page ${resumePage}`)}</small>
              <strong dir="auto">{resumeBook?.p.name || resume.title}</strong></span><Icon name="right" size={15} />
            </button>}
          </header>
          {lessons && lessons.length > 0 && <div className="collection-tools">
            <select className="mila-picker collection-filter" aria-label={t("Filtrer", "Filter")} value={filter} onChange={e => setFilter(e.target.value as Filter)}>
              <option value="all">{t("Tous les titres", "All titles")}</option><option value="book">{t("Livres", "Books")}</option>
              <option value="audio">{t("Audio et vidéo", "Audio and video")}</option><option value="text">{t("Textes", "Texts")}</option><option value="done">{t("Terminés", "Finished")}</option>
            </select>
            <div className="collection-tools-end">
              <select className="mila-picker" aria-label={t("Trier par", "Sort by")} value={sort.key} onChange={e => onSort(e.target.value as SortKey)}>
                <option value="date">{t("Date de lecture", "Last opened")}</option><option value="title">{t("Titre", "Title")}</option><option value="kind">{t("Type", "Kind")}</option>
                <option value="length">{t("Longueur", "Length")}</option><option value="new">{t("Mots nouveaux", "New words")}</option><option value="progress">{t("Progression", "Progress")}</option>
              </select>
              <ToolButton aria-label={t("Inverser le tri", "Reverse sort order")} onClick={() => onSort(sort.key)}>{sort.desc ? "↓" : "↑"}</ToolButton>
              <div className="mila-segment" role="group" aria-label={t("Présentation", "View")}>
                {galleryModes.map(({ mode, label, icon }) => (
                  <ToolButton key={mode} aria-pressed={view === mode} aria-label={label} title={label}
                    onClick={() => void setSetting("library_view", mode)}>
                    <Icon name={icon} size={15} />
                  </ToolButton>
                ))}
              </div>
              <ToolButton aria-pressed={selecting} onClick={() => selecting ? stopSelect() : startSelect()}>{selecting ? t("Terminé","Done") : t("Sélectionner","Select")}</ToolButton>
            </div>
          </div>}
          {lessons && lessons.length === 0 && (
            <div className="empty">
              <Icon name="book" size={30} />
              <h3>{t("Votre bibliothèque est vide", "Your library is empty")}</h3>
              <p>
                {t(
                  "Importez un article, un livre, un podcast ou une vidéo, ou commencez par une courte histoire écrite pour vous.",
                  "Import an article, a book, a podcast or a video, or start with a short story written for you.",
                )}
              </p>
              <div className="empty-actions" style={{ display: "flex", gap: 10, marginTop: 8 }}>
                <button className="btn primary lg" onClick={addStarter}>
                  {t(`Lire « ${STARTERS[lang].title} »`, `Read “${STARTERS[lang].title}”`)}
                </button>
                <button className="btn outline lg" onClick={() => openImport()}>
                  <Icon name="import" size={16} /> {t("Importer", "Import")}
                </button>
              </div>
              <button className="btn ghost disc-invite" onClick={() => go("discover")}>
                <Icon name="sparkle" size={15} /> {t("Ou découvrez des vidéos, des podcasts et des articles à votre niveau", "Or discover videos, podcasts and articles at your level")}
              </button>
            </div>
          )}

          {view === "list" ? (
            shown.length > 0 && <LibraryList entries={page} sort={sort} onSort={onSort} query={query} selecting={selecting} picked={picked} onPick={pick} actions={actions} rise={rise} />
          ) : <div className={`collection-gallery density-${view}`} data-library-gallery>
            {page.map(entry => <ShelfItem key={entry.key} entry={entry} actions={actions(entry)} selecting={selecting} picked={picked.has(entry.key)} onPick={range => pick(entry.key, range)} />)}
          </div>}
          {more > 0 && (
            <div className="lib-more">
              <button className="btn outline lg" onClick={showMore}>
                <Icon name="chevron" size={17} /> {t("Voir plus", "Show more")}
              </button>
              <span className="muted num">{count(more, "autre leçon", "autres leçons", "more lesson", "more lessons")}</span>
            </div>
          )}
          {lessons && lessons.length > 0 && shown.length === 0 && <p className="muted" style={{ padding: "40px 0", textAlign: "center" }}>{t("Aucune leçon ne correspond.", "No lesson matches.")}</p>}
        </div>
      </div>
      <ScrollTop target={scroller} />
      <div className="lib-selbar-wrap">
        <AnimatePresence>
          {selecting && (
            <motion.div
              className="lib-selbar lib-book-selbar"
              role="toolbar"
              aria-label={t("Leçons sélectionnées", "Selected lessons")}
              initial={{ opacity: 0, y: 22, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 14, scale: 0.97, transition: { duration: 0.16, ease: "easeOut" } }}
              transition={{ type: "spring", stiffness: 380, damping: 30 }}
            >
              <span className="lib-selcount num" aria-live="polite">
                {picked.size
                  ? count(pickedLessons, "leçon sélectionnée", "leçons sélectionnées", "lesson selected", "lessons selected")
                  : t("Touchez les leçons à sélectionner", "Click the lessons to select")}
              </span>
              <button className="btn sm ghost" onClick={pickAll} disabled={!shown.length}>
                {allPicked ? t("Tout désélectionner", "Deselect all") : t("Tout sélectionner", "Select all")}
              </button>
              {canGroup && (
                <button className="btn sm ghost" onClick={startGroup}>
                  <Icon name="book" size={15} /> {t("Créer un livre", "Group as book")}
                </button>
              )}
              <button className="btn sm ghost" onClick={() => void markEntries(pickedEntries, !pickedRead)} disabled={!picked.size}>
                <Icon name={pickedRead ? "unread" : "read"} size={15} /> {pickedRead ? t("Marquer comme non lu", "Mark as unread") : t("Marquer comme lu", "Mark as read")}
              </button>
              <button className="btn sm danger" onClick={() => void removePicked()} disabled={!picked.size}>
                <Icon name="trash" size={15} /> {t("Supprimer", "Delete")}
              </button>
              <button className="icon-btn" onClick={stopSelect} aria-label={t("Terminer la sélection", "Done selecting")} title={t("Terminer la sélection (Échap)", "Done selecting (Esc)")}>
                <Icon name="close" size={16} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <Sheet
        open={!!bookPlan}
        onClose={() => { if (!grouping) setBookPlan(null); }}
        title={t("Créer un livre", "Group as book")}
        width={520}
        footer={
          <>
            <button className="btn ghost" disabled={grouping} onClick={() => setBookPlan(null)}>
              {t("Annuler", "Cancel")}
            </button>
            <button className="btn primary" disabled={grouping || !bookTitle.trim()} onClick={() => void saveGroup()}>
              {grouping ? t("Création…", "Creating…") : t("Créer le livre", "Create book")}
            </button>
          </>
        }
      >
        <input className="input" autoFocus maxLength={120} disabled={grouping}
          value={bookTitle} onChange={(e) => setBookTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void saveGroup(); }}
          aria-label={t("Titre du livre", "Book title")} placeholder={t("Titre du livre", "Book title")} />
        <ol className="book-group-chapters" aria-label={t("Ordre des chapitres", "Chapter order")}>
          {bookPlan?.chapters.map((chapter) => <li key={chapter.id}>{chapter.title}</li>)}
        </ol>
      </Sheet>
      <Sheet
        open={!!renaming}
        onClose={() => setRenaming(null)}
        title={renaming?.b ? t("Renommer le livre", "Rename the book") : t("Renommer la leçon", "Rename the lesson")}
        width={520}
        footer={
          <>
            <button className="btn ghost" onClick={() => setRenaming(null)}>
              {t("Annuler", "Cancel")}
            </button>
            <button className="btn primary" onClick={saveRename} disabled={!newTitle.trim()}>
              {t("Enregistrer", "Save")}
            </button>
          </>
        }
      >
        <input className="input" autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && saveRename()} aria-label={t("Titre", "Title")} />
      </Sheet>
      <AddToPlaylist lesson={adding} all={lessons ?? []} onClose={() => setAdding(null)} />
    </>
  );
}

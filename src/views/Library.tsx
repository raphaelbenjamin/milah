import { AnimatePresence, motion } from "motion/react";
import { Button, Dock, Glass, IconButton, Menu as GlassMenu, MenuItem as GlassMenuItem } from "open-glass-ui";
import { ArrowDown, ArrowUp, Check, ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AddToPlaylist } from "../components/AddToPlaylist";
import { BookCover, Cover } from "../components/Cover";
import {
  MilahButton,
  MilahDragBar,
  MilahEmptyState,
  MilahIconButton,
  MilahPageHeader,
  MilahSearchField,
  ScrollTop,
  Sheet,
} from "../components/milah";
import { ShelfItem } from "../presentation/ShelfItem";
import { Icon } from "../components/Icon";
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
  const lang = useApp((s) => s.lang());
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
    window.addEventListener("milah:select-lessons", onMenu);
    return () => window.removeEventListener("milah:select-lessons", onMenu);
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
  const filterOptions: { value: Filter; label: string }[] = [
    { value: "all", label: t("Tout", "All") },
    { value: "book", label: t("Livres", "Books") },
    { value: "audio", label: t("Audio et vidéo", "Audio & video") },
    { value: "text", label: t("Textes", "Texts") },
    { value: "done", label: t("Terminés", "Finished") },
  ];
  const sortOptions: { value: SortKey; label: string }[] = [
    { value: "date", label: t("Date de lecture", "Last opened") },
    { value: "title", label: t("Titre", "Title") },
    { value: "kind", label: t("Type", "Kind") },
    { value: "length", label: t("Longueur", "Length") },
    { value: "new", label: t("Mots nouveaux", "New words") },
    { value: "progress", label: t("Progression", "Progress") },
  ];
  const galleryModes: { value: LibraryView; title: string; label: React.ReactNode }[] = [
    { value: "large", title: t("Grande galerie", "Large gallery"), label: <Icon name="bigcards" size={14} /> },
    { value: "small", title: t("Petite galerie", "Small gallery"), label: <Icon name="smallcards" size={14} /> },
    { value: "list", title: t("Liste", "List"), label: <Icon name="rows" size={14} /> },
  ];
  const rise = (i: number) => (intro ? i : risen !== null && i >= risen ? i - risen : undefined);
  const page = shown.slice(0, limit);
  const more = shown.slice(limit).reduce((n, e) => n + lessonsIn(e), 0);

  return (
    <>
      <MilahDragBar>
        <MilahSearchField
          label={t("Rechercher dans la bibliothèque", "Search library")}
          value={query}
          onChange={setQuery}
        />
      </MilahDragBar>
      <div className="collection-scroll" ref={scroller}>
        <div className="milah-library-wrap">
          <MilahPageHeader
            title={t("Bibliothèque", "Library")}
            meta={`${langInfo(lang).name} · ${count(entries.length, "titre", "titres", "title", "titles")} · ${count(known, "mot connu", "mots connus", "known word", "known words")}`}
          >
            {resume && !query.trim() ? (
              <Glass material="frosted" className="milah-resume-glass">
                <button
                  type="button"
                  className="milah-resume-pill"
                  title={resumeBook?.p.name || resume.title}
                  aria-label={`${t("Reprendre", "Continue reading")}: ${resumeBook?.p.name || resume.title}`}
                  onClick={() => openLesson(resume.id, resumeBook ? { playlist: resumeBook.p.id } : undefined)}
                >
                  <span className="milah-resume-pill__thumb">
                    {resumeBook ? (
                      <BookCover lesson={resumeBook.ls[0]} title={resumeBook.p.name} bare editorial />
                    ) : (
                      <Cover lesson={resume} bare editorial />
                    )}
                  </span>
                  <span className="milah-resume-pill__copy">
                    <span className="milah-resume-pill__eyebrow num">
                      {t("Reprendre", "Continue reading")} ·{" "}
                      {resume.position > 1 && resume.has_media
                        ? formatDuration(resume.position)
                        : t(`Page ${resumePage}`, `Page ${resumePage}`)}
                    </span>
                    <span className="milah-resume-pill__title" dir="auto" title={resumeBook?.p.name || resume.title}>
                      {resumeBook?.p.name || resume.title}
                    </span>
                  </span>
                  <Icon name="right" size={14} className="milah-resume-pill__chevron" />
                </button>
              </Glass>
            ) : null}
          </MilahPageHeader>

          {lessons && lessons.length > 0 ? (
            <div className="milah-lib-dock-wrap">
              <Dock label={t("Filtres et affichage", "Library controls")} material="frosted" className="milah-lib-dock">
                <div className="milah-lib-dock__group" role="group" aria-label={t("Filtrer", "Filter")}>
                  {filterOptions.map((opt) => (
                    <Button
                      key={opt.value}
                      variant="quiet"
                      size="small"
                      aria-pressed={filter === opt.value}
                      onClick={() => setFilter(opt.value)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>

                <div className="immersive-dock-sep" aria-hidden="true" />

                <div className="milah-lib-dock__group">
                  <GlassMenu
                    label={t("Trier par", "Sort by")}
                    placement="end"
                    trigger={
                      <Button
                        variant="quiet"
                        size="small"
                        trailingIcon={<ChevronDown size={13} strokeWidth={1.6} />}
                        aria-label={t("Trier par", "Sort by")}
                      >
                        {sortOptions.find((o) => o.value === sort.key)?.label ?? t("Date de lecture", "Last opened")}
                      </Button>
                    }
                  >
                    {sortOptions.map((opt) => (
                      <GlassMenuItem key={opt.value} onClick={() => onSort(opt.value)}>
                        <span className="immersive-menu-row">
                          <span>{opt.label}</span>
                          {opt.value === sort.key ? <Check size={13} strokeWidth={1.8} /> : null}
                        </span>
                      </GlassMenuItem>
                    ))}
                  </GlassMenu>

                  <IconButton
                    variant="quiet"
                    size="small"
                    aria-label={t("Inverser le tri", "Reverse sort order")}
                    title={t("Inverser le tri", "Reverse sort order")}
                    onClick={() => onSort(sort.key)}
                  >
                    {sort.desc ? <ArrowDown size={13} strokeWidth={1.6} /> : <ArrowUp size={13} strokeWidth={1.6} />}
                  </IconButton>

                  <div className="immersive-dock-sep" aria-hidden="true" />

                  <div className="milah-lib-dock__views" role="radiogroup" aria-label={t("Présentation", "View")}>
                    {galleryModes.map((m) => (
                      <IconButton
                        key={m.value}
                        variant="quiet"
                        size="small"
                        role="radio"
                        aria-checked={view === m.value}
                        aria-pressed={view === m.value}
                        aria-label={m.title}
                        title={m.title}
                        onClick={() => void setSetting("library_view", m.value)}
                      >
                        {m.label}
                      </IconButton>
                    ))}
                  </div>

                  <div className="immersive-dock-sep" aria-hidden="true" />

                  <Button
                    variant={selecting ? "secondary" : "quiet"}
                    size="small"
                    aria-pressed={selecting}
                    onClick={() => (selecting ? stopSelect() : startSelect())}
                  >
                    {selecting ? t("Terminé", "Done") : t("Sélectionner", "Select")}
                  </Button>
                </div>
              </Dock>
            </div>
          ) : null}

          {lessons && lessons.length === 0 ? (
            <MilahEmptyState
              icon="book"
              title={t("Bibliothèque vide", "Your library is empty")}
              description={t(
                "Importez un livre, un article, un podcast ou une vidéo pour commencer.",
                "Import a book, article, podcast, or video to start reading.",
              )}
              actions={
                <>
                  <MilahButton variant="primary" onClick={addStarter}>
                    {t(`Lire « ${STARTERS[lang].title} »`, `Read “${STARTERS[lang].title}”`)}
                  </MilahButton>
                  <MilahButton variant="secondary" icon="import" onClick={() => openImport()}>
                    {t("Importer", "Import")}
                  </MilahButton>
                  <MilahButton variant="quiet" icon="sparkle" onClick={() => go("discover")}>
                    {t("Découvrir", "Discover")}
                  </MilahButton>
                </>
              }
            />
          ) : null}

          {view === "list" ? (
            shown.length > 0 && (
              <LibraryList
                entries={page}
                sort={sort}
                onSort={onSort}
                query={query}
                selecting={selecting}
                picked={picked}
                onPick={pick}
                actions={actions}
                rise={rise}
              />
            )
          ) : (
            <div className={`milah-shelf ${view === "small" ? "milah-shelf--compact" : ""}`} data-library-gallery data-searching={query.trim() ? true : undefined}>
              {page.map((entry) => (
                <ShelfItem
                  key={entry.key}
                  entry={entry}
                  query={query}
                  actions={actions(entry)}
                  selecting={selecting}
                  picked={picked.has(entry.key)}
                  onPick={(range) => pick(entry.key, range)}
                />
              ))}
            </div>
          )}

          {more > 0 ? (
            <div className="lib-more">
              <MilahButton variant="secondary" icon="chevron" onClick={showMore}>
                {t("Voir plus", "Show more")}
              </MilahButton>
              <span className="muted num">
                {count(more, "autre leçon", "autres leçons", "more lesson", "more lessons")}
              </span>
            </div>
          ) : null}

          {lessons && lessons.length > 0 && shown.length === 0 ? (
            <MilahEmptyState
              icon="search"
              title={t("Aucun résultat", "No matches")}
              description={t("Essayez un autre filtre ou terme de recherche.", "Try a different filter or search term.")}
              actions={
                <MilahButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                >
                  {t("Réinitialiser", "Reset filters")}
                </MilahButton>
              }
            />
          ) : null}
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
              initial={{ opacity: 0, y: 18, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98, transition: { duration: 0.14, ease: "easeOut" } }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <span className="lib-selcount num" aria-live="polite">
                {picked.size
                  ? count(pickedLessons, "sélectionnée", "sélectionnées", "selected", "selected")
                  : t("Sélectionnez des titres", "Select items")}
              </span>
              <MilahButton variant="quiet" size="sm" onClick={pickAll} disabled={!shown.length}>
                {allPicked ? t("Tout désélectionner", "Deselect all") : t("Tout sélectionner", "Select all")}
              </MilahButton>
              {canGroup ? (
                <MilahButton variant="quiet" size="sm" icon="book" onClick={startGroup}>
                  {t("Créer un livre", "Group as book")}
                </MilahButton>
              ) : null}
              <MilahButton
                variant="quiet"
                size="sm"
                icon={pickedRead ? "unread" : "read"}
                onClick={() => void markEntries(pickedEntries, !pickedRead)}
                disabled={!picked.size}
              >
                {pickedRead ? t("Non lu", "Mark unread") : t("Lu", "Mark read")}
              </MilahButton>
              <MilahButton
                variant="danger"
                size="sm"
                icon="trash"
                onClick={() => void removePicked()}
                disabled={!picked.size}
              >
                {t("Supprimer", "Delete")}
              </MilahButton>
              <MilahIconButton
                size="sm"
                onClick={stopSelect}
                aria-label={t("Terminer la sélection", "Done selecting")}
                title={t("Terminer la sélection (Échap)", "Done selecting (Esc)")}
              >
                <Icon name="close" size={15} />
              </MilahIconButton>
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
            <MilahButton variant="quiet" disabled={grouping} onClick={() => setBookPlan(null)}>
              {t("Annuler", "Cancel")}
            </MilahButton>
            <MilahButton variant="primary" disabled={grouping || !bookTitle.trim()} onClick={() => void saveGroup()}>
              {grouping ? t("Création…", "Creating…") : t("Créer le livre", "Create book")}
            </MilahButton>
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
        title={renaming?.b ? t("Renommer le livre", "Rename book") : t("Renommer le titre", "Rename title")}
        width={480}
        footer={
          <>
            <MilahButton variant="quiet" onClick={() => setRenaming(null)}>
              {t("Annuler", "Cancel")}
            </MilahButton>
            <MilahButton variant="primary" onClick={saveRename} disabled={!newTitle.trim()}>
              {t("Enregistrer", "Save")}
            </MilahButton>
          </>
        }
      >
        <input className="input" autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && saveRename()} aria-label={t("Titre", "Title")} />
      </Sheet>
      <AddToPlaylist lesson={adding} all={lessons ?? []} onClose={() => setAdding(null)} />
    </>
  );
}

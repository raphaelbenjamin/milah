import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { LANGS, langInfo, type LangInfo } from "../../lib/langs";
import { bookView, isBook, progressOf, type BookView } from "../../lib/playlists";
import { PAPERS, READ_FONTS, readFont, paper as resolvePaper } from "../../lib/reading";
import { formatDuration, formatNumber, useApp } from "../../lib/store";
import { displayText, normalize, paginate, tokenize, type PageRange } from "../../lib/tokenize";
import type {
  DictResult,
  LangCode,
  LessonSummary,
  OpenedLesson,
  Playlist,
  Stats,
  Status,
  Term,
  Token,
} from "../../lib/types";

export type ProtoScreen = "library" | "playlists" | "reader" | "vocab" | "training" | "progress";

export interface SelectedWord {
  token: Token;
  key: string;
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
}

export function coverSpec(lesson: Pick<LessonSummary, "kind" | "has_media" | "cover_path" | "hue" | "title">) {
  const kind = (lesson.kind || "").toLowerCase();
  let ratio: "2 / 3" | "1 / 1" | "16 / 9" = "16 / 9";
  let shape: "book" | "audio" | "video" = "video";
  if (kind === "book" || kind === "epub" || kind === "pdf") {
    ratio = "2 / 3";
    shape = "book";
  } else if (kind === "podcast" || kind === "audio" || kind === "song" || (lesson.has_media && kind !== "video" && kind !== "youtube")) {
    ratio = "1 / 1";
    shape = "audio";
  }
  const src = lesson.cover_path ? api().mediaUrl(lesson.cover_path) : null;
  const monogram = lesson.title.trim().slice(0, 2).toUpperCase() || "ML";
  return { ratio, shape, src, hue: lesson.hue || 215, monogram };
}

export function kindLabel(kind: string, hasMedia: boolean): string {
  const k = (kind || "").toLowerCase();
  if (k === "book" || k === "epub") return "Book";
  if (k === "pdf") return "PDF";
  if (k === "podcast") return "Podcast";
  if (k === "song") return "Song";
  if (k === "video" || k === "youtube") return "Video";
  if (hasMedia) return "Audio";
  return "Article";
}

export function useProtoData() {
  const ready = useApp((s) => s.ready);
  const info = useApp((s) => s.info);
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);

  const [booted, setBooted] = useState(false);
  const [screen, setScreen] = useState<ProtoScreen>("library");
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [termsTotal, setTermsTotal] = useState(0);
  const [stats, setStats] = useState<Stats | null>(null);
  const [opened, setOpened] = useState<OpenedLesson | null>(null);
  const [activeLessonId, setActiveLessonId] = useState<number | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [selectedWord, setSelectedWord] = useState<SelectedWord | null>(null);
  const [dictResult, setDictResult] = useState<DictResult | null>(null);
  const [dictLoading, setDictLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [audioPos, setAudioPos] = useState(0);
  const [playbackRate, setPlaybackRate] = useState("1");
  const [searchQuery, setSearchQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "reading" | "audio" | "video">("all");
  const [vocabFilter, setVocabFilter] = useState<"all" | "learning" | "known" | "ignored">("all");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void useApp.getState().init();
  }, []);

  useEffect(() => {
    if (!ready || booted) return;
    const applyDevOverrides = async () => {
      const params = new URLSearchParams(window.location.search);
      const st = useApp.getState();
      if (!st.settings.onboarded) {
        if (!st.settings.langs) await st.setSetting("langs", "fr,he,zh");
        await st.setSetting("onboarded", "1");
      }
      const devTheme = params.get("devTheme");
      if (devTheme === "light" || devTheme === "dark") {
        await useApp.getState().setSetting("theme", devTheme);
      }
      const devLang = params.get("devLang") as LangCode | null;
      if (devLang) {
        const curLangs = useApp.getState().langs();
        if (!curLangs.includes(devLang)) {
          await useApp.getState().setSetting("langs", [...curLangs, devLang].join(","));
        }
        await useApp.getState().setSetting("lang", devLang);
      }
      const devView = params.get("devView") as ProtoScreen | null;
      if (devView && ["library", "playlists", "reader", "vocab", "training", "progress"].includes(devView)) {
        setScreen(devView);
      }
      setBooted(true);
    };
    void applyDevOverrides();
  }, [ready, booted]);

  const activeLang: LangCode = useMemo(() => {
    const raw = settings.lang as LangCode | undefined;
    if (raw) return raw;
    const list = (settings.langs || "fr,he,zh").split(",").filter(Boolean) as LangCode[];
    return list[0] ?? "fr";
  }, [settings.lang, settings.langs]);

  const studyLangs: LangInfo[] = useMemo(() => {
    const codes = (settings.langs || "fr,he,zh").split(",").filter(Boolean);
    const unique = Array.from(new Set([...codes, activeLang]));
    return unique.map((c) => langInfo(c));
  }, [settings.langs, activeLang]);

  const currentLangInfo = useMemo(() => langInfo(activeLang), [activeLang]);
  const isRtl = Boolean(currentLangInfo.rtl);

  const appearance: "light" | "dark" = useMemo(() => {
    if (settings.theme === "dark") return "dark";
    if (settings.theme === "light") return "light";
    return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.dataset.theme = appearance;
    document.documentElement.dataset.reduceTransparency = info?.reduce_transparency ? "1" : "0";
  }, [appearance, info?.reduce_transparency]);

  const loadLangData = useCallback(async (lang: LangCode, openFirstLesson = false) => {
    setLoading(true);
    try {
      const [ls, pls, trms, st] = await Promise.all([
        api().lessonsList(lang),
        api().playlistsList(lang),
        api().termsList({ lang, filter: "all", limit: 150, offset: 0 }),
        api().stats(lang),
      ]);
      setLessons(ls);
      setPlaylists(pls);
      setTerms(trms.items);
      setTermsTotal(trms.total);
      setStats(st);
      if (ls.length > 0) {
        const targetId = openFirstLesson || !activeLessonId || !ls.some((l) => l.id === activeLessonId) ? ls[0].id : activeLessonId;
        setActiveLessonId(targetId);
        const doc = await api().lessonOpen(targetId);
        setOpened(doc);
        setPageIdx(Math.max(0, doc.lesson.page || 0));
        setAudioPos(doc.lesson.position || 0);
        setSelectedWord(null);
        setDictResult(null);
      } else {
        setOpened(null);
        setActiveLessonId(null);
      }
    } finally {
      setLoading(false);
    }
  }, [activeLessonId]);

  useEffect(() => {
    if (!booted) return;
    void loadLangData(activeLang, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booted, activeLang]);

  // Simulate gentle audio progress while playing
  useEffect(() => {
    if (!playing) return;
    const dur = opened?.lesson.duration || 180;
    const step = Number(playbackRate) || 1;
    const id = window.setInterval(() => {
      setAudioPos((prev) => {
        const next = prev + step;
        if (next >= dur) {
          setPlaying(false);
          return dur;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [playing, playbackRate, opened?.lesson.duration]);

  const openLesson = useCallback(async (id: number) => {
    setActiveLessonId(id);
    setScreen("reader");
    setSelectedWord(null);
    setDictResult(null);
    setPlaying(false);
    const doc = await api().lessonOpen(id);
    setOpened(doc);
    setPageIdx(Math.max(0, doc.lesson.page || 0));
    setAudioPos(doc.lesson.position || 0);
  }, []);

  const switchLang = useCallback(
    async (code: LangCode) => {
      const cur = (settings.langs || "fr,he,zh").split(",").filter(Boolean);
      if (!cur.includes(code)) {
        await setSetting("langs", [...cur, code].join(","));
      }
      await setSetting("lang", code);
    },
    [settings.langs, setSetting],
  );

  const toggleAppearance = useCallback(async () => {
    await setSetting("theme", appearance === "dark" ? "light" : "dark");
  }, [appearance, setSetting]);

  const selectWord = useCallback(
    async (tok: Token, rect: SelectedWord["rect"]) => {
      if (!tok.w) return;
      const key = tok.k || normalize(tok.t, activeLang);
      setSelectedWord({ token: tok, key, rect });
      setDictLoading(true);
      try {
        const res = await api().dictLookup(activeLang, tok.t);
        setDictResult(res);
      } catch {
        setDictResult({ entries: [] });
      } finally {
        setDictLoading(false);
      }
    },
    [activeLang],
  );

  const updateWordStatus = useCallback(
    async (key: string, surface: string, status: Status, translation?: string) => {
      const normKey = normalize(key, activeLang);
      await api().termSet({
        lang: activeLang,
        term: surface,
        status,
        translation: translation ?? null,
      });
      const existing = opened?.terms[normKey];
      const updatedTerm: Term = {
        term: existing?.term ?? surface,
        status,
        translation: translation ?? existing?.translation ?? dictResult?.entries[0]?.glosses[0] ?? "",
        note: existing?.note ?? "",
        lemma: existing?.lemma ?? dictResult?.lemma ?? "",
        context: existing?.context ?? "",
        updated_at: Math.floor(Date.now() / 1000),
      };
      setOpened((prev) =>
        prev
          ? {
              ...prev,
              terms: {
                ...prev.terms,
                [normKey]: updatedTerm,
              },
            }
          : prev,
      );
      setTerms((prev) => {
        const idx = prev.findIndex((t) => normalize(t.term, activeLang) === normKey);
        if (idx === -1) return [updatedTerm, ...prev];
        const next = [...prev];
        next[idx] = updatedTerm;
        return next;
      });
    },
    [activeLang, dictResult?.entries, dictResult?.lemma, opened?.terms],
  );

  const quickImportText = useCallback(
    async (title: string, text: string) => {
      const cleanTitle = title.trim();
      const cleanText = text.trim();
      if (!cleanTitle || !cleanText) return null;
      const id = await api().lessonCreate({
        lang: activeLang,
        title: cleanTitle,
        kind: "text",
        text: cleanText,
      });
      await loadLangData(activeLang, false);
      await openLesson(id);
      return id;
    },
    [activeLang, loadLangData, openLesson],
  );

  const tokens: Token[] = useMemo(() => {
    if (!opened) return [];
    if (opened.tokens && opened.tokens.length > 0) return opened.tokens;
    return tokenize(opened.lesson.text, opened.lesson.lang);
  }, [opened]);

  const pages: PageRange[] = useMemo(() => {
    if (!tokens.length) return [];
    return paginate(tokens, 200);
  }, [tokens]);

  const safePageIdx = Math.min(pageIdx, Math.max(0, pages.length - 1));
  const currentPageRange = pages[safePageIdx] ?? { start: 0, end: tokens.length, words: 0 };
  const visibleTokens = useMemo(
    () => tokens.slice(currentPageRange.start, currentPageRange.end),
    [tokens, currentPageRange.start, currentPageRange.end],
  );

  const books: BookView[] = useMemo(() => {
    return playlists
      .filter((p) => isBook(p))
      .map((p) => bookView(p, lessons))
      .filter((b): b is BookView => b !== null);
  }, [playlists, lessons]);

  const filteredLessons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lessons.filter((l) => {
      if (kindFilter === "reading" && (l.has_media || l.kind === "video" || l.kind === "podcast")) return false;
      if (kindFilter === "audio" && !(l.kind === "podcast" || l.kind === "audio" || l.kind === "song" || (l.has_media && l.kind !== "video"))) return false;
      if (kindFilter === "video" && l.kind !== "video" && l.kind !== "youtube") return false;
      if (!q) return true;
      return (
        l.title.toLowerCase().includes(q) ||
        l.collection.toLowerCase().includes(q) ||
        l.excerpt.toLowerCase().includes(q)
      );
    });
  }, [lessons, kindFilter, searchQuery]);

  const filteredTerms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return terms.filter((t) => {
      if (vocabFilter === "learning" && (t.status < 1 || t.status > 3)) return false;
      if (vocabFilter === "known" && t.status !== 4) return false;
      if (vocabFilter === "ignored" && t.status !== 5) return false;
      if (!q) return true;
      return (
        t.term.toLowerCase().includes(q) ||
        t.translation.toLowerCase().includes(q) ||
        t.lemma.toLowerCase().includes(q)
      );
    });
  }, [terms, vocabFilter, searchQuery]);

  // Reader appearance settings
  const paperId = settings.read_paper || "auto";
  const fontId = settings.read_font || "newsreader";
  const fontSize = Math.min(34, Math.max(16, Number(settings[`font_size_${activeLang}`] || settings.font_size || 21)));
  const lineHeight = Math.min(2.3, Math.max(1.45, Number(settings.line_height || (isRtl ? 1.9 : 1.75))));
  const readerPaper = resolvePaper(paperId);
  const readerFont = readFont(fontId);

  return {
    ready: ready && booted,
    loading,
    info,
    appearance,
    toggleAppearance,
    reduceTransparency: Boolean(info?.reduce_transparency),
    screen,
    setScreen,
    activeLang,
    currentLangInfo,
    studyLangs,
    allLangs: LANGS,
    switchLang,
    isRtl,
    lessons,
    filteredLessons,
    playlists,
    books,
    terms,
    filteredTerms,
    termsTotal,
    stats,
    opened,
    activeLessonId,
    openLesson,
    tokens,
    pages,
    pageIdx: safePageIdx,
    setPageIdx,
    visibleTokens,
    selectedWord,
    setSelectedWord,
    selectWord,
    dictResult,
    dictLoading,
    updateWordStatus,
    quickImportText,
    playing,
    setPlaying,
    audioPos,
    setAudioPos,
    playbackRate,
    setPlaybackRate,
    searchQuery,
    setSearchQuery,
    kindFilter,
    setKindFilter,
    vocabFilter,
    setVocabFilter,
    paperId,
    setPaperId: (id: string) => void setSetting("read_paper", id),
    fontId,
    setFontId: (id: string) => void setSetting("read_font", id),
    fontSize,
    setFontSize: (sz: number) => void setSetting(`font_size_${activeLang}`, String(sz)),
    lineHeight,
    setLineHeight: (lh: number) => void setSetting("line_height", String(lh)),
    readerPaper,
    readerFont,
    papers: PAPERS,
    fonts: READ_FONTS,
    displayText: (txt: string) => displayText(txt, activeLang),
    progressOf,
    formatDuration,
    formatNumber,
  };
}

export type ProtoData = ReturnType<typeof useProtoData>;

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Bookmark } from "lucide-react";
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Duration, Orb, Sheet } from "../../components/ui";
import { api, errorText, isNoModel, type TermUpdate } from "../../lib/api";
import { count, t } from "../../lib/i18n";
import { LEVELS, langInfo } from "../../lib/langs";
import { isBook, nextIn } from "../../lib/playlists";
import { pronounce } from "../../lib/pronounce";
import { studyTime, useStudyClock } from "../../lib/progress";
import { formatNumber, useApp } from "../../lib/store";
import { fitPages, pageOfToken } from "../../lib/pagefit";
import { isMobile, isWindows } from "../../lib/platform";
import { langStudyFlag, panelMode, readerAnnotationSpacing, readerLook, readerTextAlign, resolveLanternStyle, roomForSidePanel } from "../../lib/reading";
import { LanternSpring } from "./lanternSpring";
import { displayText, paginate, playbackParagraph, sentenceBounds, type PageRange } from "../../lib/tokenize";
import { lessonClips, readTrainingDeck, withLessonClip } from "../../lib/training";
import { chunksOf } from "./phrase";
import type { LessonSummary, OpenedLesson, Term, TimelineLength, Token, WordAnswer } from "../../lib/types";
import { Player, type PlayerHandle, type PlaybackState } from "./Player";
import { useChat } from "../../lib/chat";
import { chooseCover } from "../../lib/covers";
import { confirmAsk } from "../../lib/dialogs";
import { useLessonMenu, useMenu } from "../../lib/menu";
import { AddToPlaylist } from "../../components/AddToPlaylist";
import { usePinyin } from "./usePinyin";
import { buildPinyinTokens, formatPinyinNonWord, formatPinyinTokenText, formatReadingText, needsPinyinSpaceAfterWord } from "../../lib/pinyinFormat";
import { bufferedWindow, needsWindowing, buildScrollChunks, chunkIndexOfToken, estimateChunkHeights, VirtualScrollLedger, visibleChunkRange, type VirtualWindow } from "./virtualScroll";
import { MandarinTable } from "./MandarinTable";
import { studyFallback } from "./mandarinRows";
import { ChineseWord, MandarinLanguageMenu, shortChineseGloss, useChineseAnnotations } from "./ChineseStudy";
import { DisplayMenu, ReaderOptionsMenu } from "./Display";
import { UpNext, toggleLoop, usePlaylist } from "./PlaylistBar";
import { AsideTabs, ReaderChat, type AsideTab } from "./ReaderChat";
import { VideoStage } from "./VideoStage";
import { blurLiteral, knownRuns, type ReaderPart } from "./knownRuns";
import { WordFloat } from "./WordFloat";
import { ttsAvailable } from "../../lib/tts";
import { EXPR_MAX_WORDS, WordPanel, type Selection } from "./WordPanel";
import { pageWordKey, collectPreloadTargets, readPreloadedWord, requestWordPreload, selectionContext, translationPreloadCount, tutorPreferences, tutorSettingsKey, useTranslationLookahead, useTutorLookahead } from "./pagePreload";
import { PagePreloadMenu } from "./PagePreloadMenu";
import { useChunkBreakdown } from "./chunkBreakdown";
import { ChunkReading } from "./ChunkReading";
import { resolveClickKnownCycle } from "./clickKnownCycle";
import { useInlineTranslations, useRetainedHoverTranslations } from "./inlineTranslations";
import { HoverTranslationPanel, LanternWordPanel } from "./HoverTranslation";
import { hoverClickStatus, hoverWordEligible, useWordHover } from "./wordHover";
import { LanternAhead } from "./lanternAhead";
import { lanternWordEligible, resolveLanternZStatus, resolveOverlappingPositions, useLanternTranslate } from "./lanternTranslate";
import { ChinesePageQuiz } from "./ChinesePageQuiz";
import { TimelinePanel } from "./TimelinePanel";
import { TimelineMargin, type TimelineAnchor } from "./TimelineMargin";
import { useTimeline } from "./useTimeline";
import { chapterPreloadPending, useChapterPreparation } from "./chapterPreparation";
import { LessonReview, lessonReviewWords } from "./LessonReview";
import { readReviewQueue, resetReviewWord, reviewQueueKey } from "../../lib/reviewQueue";
import { wheelPageStep } from "./pageWheel";
import { anchorWord, FOLLOW_LANDING_RATIO, layoutAnchorFor, continuousTarget, ReaderScrollDriver, playbackScrollTarget, scrollReadEnd, tokenVisibility, wordAbove } from "./readerScroll";
import { ReaderContentsSidebar, bookmarkSettingKey, readLessonBookmarks, type ReaderBookmark } from "./ReaderContents";
import { nextStudyWord } from "./studyNavigation";

interface Range {
  a: number;
  b: number;
}

const termWrites = new Map<string, Promise<void>>();
const statusShortcuts = new Map([["0", 0], ["1", 1], ["2", 2], ["3", 3], ["4", 4], ["k", 4], ["x", 5]]);

function saveReaderTerm(update: TermUpdate) {
  const key = `${update.lang}|${update.term}`;
  const previous = termWrites.get(key);
  const write = () => api().termSet(update);
  const saved = previous ? previous.then(write, write) : write();
  termWrites.set(key, saved);
  const clear = () => {
    if (termWrites.get(key) === saved) termWrites.delete(key);
  };
  void saved.then(clear, clear);
  return saved;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Hauteur (part de la zone visible) de la ligne où l'œil lit : le point de reprise y revient. */
const READ_LINE = 0.3;
/** Au-delà, la progression des pages est une barre plutôt que des points. */
const MAX_DOTS = 16;
/** Jetons (mots, espaces, ponctuation) au-delà desquels les pages se recomposent après coup. */
const LONG_LESSON = 5000;

/** Page qui tourne : la suivante arrive de droite (de gauche en arabe), la précédente de l'autre côté. */
const TURN = {
  enter: (d: number) => ({ opacity: 0, x: 24 * d, filter: "blur(4px)" }),
  center: { opacity: 1, x: 0, filter: "blur(0px)" },
  exit: (d: number) => ({ opacity: 0, x: -24 * d, filter: "blur(4px)" }),
};

const samePages = (a: PageRange[], b: PageRange[]) => a.length === b.length && a.every((p, i) => p.start === b[i].start && p.end === b[i].end);

const fontMarks = new Map<string, { ascent: number; fontDescent: number; capMid: number; half: number }>();

// Fit the glow tightly around the letters, independent of line spacing.
// Only Pinyin expands cap ascent for stacked tone marks; Latin/other scripts use "H" (exact 1.6 proportions).
function readingMarks(el: HTMLElement, pinyin: boolean) {
  const style = getComputedStyle(el);
  const key = `${pinyin}|${style.fontSize}|${style.fontFamily}|${style.fontWeight}`;
  let marks = fontMarks.get(key);
  if (!marks) {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return null;
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const size = parseFloat(style.fontSize) || 23;
    const capH = ctx.measureText("H").actualBoundingBoxAscent;
    const cap = pinyin
      ? Math.max(capH, ctx.measureText("Āǚ").actualBoundingBoxAscent)
      : capH;
    const desc = ctx.measureText("gpqyj").actualBoundingBoxDescent;
    const hg = ctx.measureText("Hg");
    // Pinyin needs room for tone marks above and descenders below the
    // baseline without mirroring descender space above the tones.
    const capMid = pinyin ? (cap - desc) / 2 : cap / 2;
    marks = {
      ascent: hg.fontBoundingBoxAscent,
      fontDescent: hg.fontBoundingBoxDescent,
      capMid,
      half: capMid + desc + size * 0.06,
    };
    if (document.fonts.status === "loaded") fontMarks.set(key, marks);
  }
  return {
    ...marks,
    padTop: parseFloat(style.paddingTop) || 0,
    padBottom: parseFloat(style.paddingBottom) || 0,
    inlineBlock: style.display === "inline-block",
  };
}

/** Indices des mots parmi les jetons : un mot se retrouve par son rang quand le texte est reponctué. */
function wordIndexes(toks: Token[]): number[] {
  const out: number[] = [];
  toks.forEach((x, i) => x.w && out.push(i));
  return out;
}

// The playback cursor changes on every spoken word. Keep untouched passages
// mounted without rebuilding their word spans.
const ReadingSlice = memo(function ReadingSlice({ draw }: {
  draw(): React.ReactNode;
  values: readonly unknown[];
}) {
  return draw();
}, (before, after) => before.values.every((value, index) => Object.is(value, after.values[index])));

export function Reader() {
  const lessonId = useApp((s) => s.lessonId);
  const settings = useApp((s) => s.settings);
  const toast = useApp((s) => s.toast);
  const go = useApp((s) => s.go);
  const setSetting = useApp((s) => s.setSetting);
  const bump = useApp((s) => s.bumpLibrary);
  const refreshKnown = useApp((s) => s.refreshKnown);
  const openLesson = useApp((s) => s.openLesson);
  const openPlaylist = useApp((s) => s.openPlaylist);
  const autoplay = useApp((s) => s.autoplay);
  const streak = useApp((s) => s.streak);
  const tour = useApp((s) => s.tour);
  // une réponse du chat s'écrit : le bouton du chat flottant le signale
  const chatBusy = useChat((s) => !!s.pending);

  const [data, setData] = useState<OpenedLesson | null>(null);
  const [terms, setTermsState] = useState<Record<string, Term>>({});
  const termsRef = useRef(terms);
  const setTerms = useCallback((update: Record<string, Term> | ((previous: Record<string, Term>) => Record<string, Term>)) => {
    const next = typeof update === "function" ? update(termsRef.current) : update;
    termsRef.current = next;
    setTermsState(next);
  }, []);
  const [page, setPage] = useState(0);
  const [range, setRangeState] = useState<Range | null>(null);
  const rangeRef = useRef<Range | null>(null);
  const clickedHover = useRef<{ index: number; answer?: WordAnswer } | null>(null);
  const studyStartAtViewport = useRef(true);
  const pendingStudyScroll = useRef<number | null>(null);
  const studyFocusRef = useRef<number | null>(null);
  const [studyFocus, setStudyFocusState] = useState<number | null>(null);
  const setStudyFocus = useCallback((next: number | null) => {
    studyFocusRef.current = next;
    setStudyFocusState(next);
  }, []);
  const setRange = useCallback((next: Range | null) => {
    rangeRef.current = next;
    clickedHover.current = null;
    studyStartAtViewport.current = next === null;
    pendingStudyScroll.current = null;
    setRangeState(next);
    setStudyFocus(null);
  }, [setStudyFocus]);
  const [cursor, setCursor] = useState(-1);
  const [illum, setIllum] = useState(false);
  const [complete, setComplete] = useState<null | { read: number; known: number; lingqs: number; secs: number; next: number | null }>(null);
  const reviewedTerms = useRef(new Set<string>());
  const [reviewWords, setReviewWords] = useState<ReturnType<typeof lessonReviewWords> | null>(null);
  const [simplify, setSimplify] = useState(false);
  const [pageQuiz, setPageQuiz] = useState(false);
  const autoSaveClip = useRef<(index: number) => void>(() => {});
  const [glowKeys, setGlowKeys] = useState<Set<string>>(new Set());
  const [upNext, setUpNext] = useState<LessonSummary | null>(null);
  // panneau de droite : le mot touché, ou le chat sur la leçon
  const [aside, setAside] = useState<AsideTab>("word");
  const [timelineScroll, setTimelineScroll] = useState<{ lesson: number; token: number }>();
  const [visitedTabs, setVisitedTabs] = useState<{ timeline: boolean; chat: boolean }>({ timeline: false, chat: false });
  useEffect(() => {
    if (aside === "timeline" && !visitedTabs.timeline) setVisitedTabs((v) => ({ ...v, timeline: true }));
    else if (aside === "chat" && !visitedTabs.chat) setVisitedTabs((v) => ({ ...v, chat: true }));
  }, [aside, visitedTabs.timeline, visitedTabs.chat]);
  const [timelineChoice, setTimelineChoice] = useState<{ id: number; length: TimelineLength }>();
  // menus de la barre supérieure : mutuellement exclusifs (Langue, Apparence, Options, IA, Plus)
  const [openTool, setOpenTool] = useState<"lang" | "appearance" | "options" | "ai" | "overflow" | null>(null);
  const lookOpen = openTool !== null;
  const [playbackHost, setPlaybackHost] = useState<HTMLDivElement | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);
  const closeTool = useCallback(() => setOpenTool(null), []);
  const toggleTool = useCallback((tool: "lang" | "appearance" | "options" | "ai" | "overflow") => {
    setOpenTool((cur) => (cur === tool ? null : tool));
  }, []);
  const [compactContents, setCompactContents] = useState(() => (typeof window !== "undefined" ? window.innerWidth < 1120 : false));
  const [overlayContentsOpen, setOverlayContentsOpen] = useState(false);
  const [contentsTab, setContentsTab] = useState<"chapters" | "bookmarks">("chapters");
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findMatchIdx, setFindMatchIdx] = useState(0);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const overflowRef = useRef<HTMLDivElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const contentsOpen = compactContents ? overlayContentsOpen : settings.reader_contents_open !== "0";
  const toggleContents = useCallback(() => {
    if (compactContents) {
      setOverlayContentsOpen((v) => !v);
    } else {
      void setSetting("reader_contents_open", settings.reader_contents_open === "0" ? "1" : "0");
    }
  }, [compactContents, setSetting, settings.reader_contents_open]);

  useEffect(() => {
    if (openTool !== "overflow") return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || overflowRef.current?.contains(target) || target.closest("[data-reader-overflow]")) return;
      setOpenTool(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpenTool(null);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [openTool]);
  // sens du dernier changement de page (1 : en avant), pour l'animation
  const [turn, setTurn] = useState(1);
  // « Ajouter à une playlist… » du menu Leçon : la leçon et celles de sa langue
  const [adding, setAdding] = useState<{ lesson: LessonSummary; all: LessonSummary[] } | null>(null);

  const activeLang = data?.lesson.lang ?? settings.lang;
  const clickKnownCycle = langStudyFlag(settings, "reader_click_known_cycle", activeLang);
  const inlineEnabled = langStudyFlag(settings, "reader_inline_translations", activeLang) || clickKnownCycle;
  const lessonPromotedKnown = useRef(new Set<string>());
  useEffect(() => {
    lessonPromotedKnown.current.clear();
  }, [lessonId]);
  const pinyinOnly = data?.lesson.lang === "zh" && settings.chinese_pinyin_only === "1";
  const knownHanzi = pinyinOnly && settings.chinese_known_hanzi === "1";
  const pinyinSyllableDots = pinyinOnly && settings.chinese_pinyin_syllables === "1";
  const annotationSpacing = pinyinOnly || readerAnnotationSpacing(settings, activeLang);
  const inline = useInlineTranslations(inlineEnabled, lessonId);
  const look = readerLook(settings, activeLang);
  const reducedMotion = useReducedMotion();
  const smoothPlayback = settings.reader_smooth_follow === undefined
    ? !reducedMotion : settings.reader_smooth_follow === "1";
  const highlightWord = settings.reader_highlight_word !== "0";
  const highlightParagraph = settings.reader_highlight_paragraph === "1";
  const lanternStyle = resolveLanternStyle(settings.reader_lantern_style);
  const isReadAlong = lanternStyle === "read-along";
  const textAlign = readerTextAlign(settings, activeLang === "he" || activeLang === "ar");
  const chunkMode = false;
  const [sentenceTutorOpen, setSentenceTutorOpen] = useState(false);
  const chunkSize = look.size * (settings.chunk_size === "small" ? 0.85 : settings.chunk_size === "large" ? 1.15 : 1);
  const showChunkNotes = settings.chunk_english !== "0";
  const revealChunkNotes = showChunkNotes && settings.chunk_blur_english === "1";
  const studyTable = data?.lesson.lang === "zh" && !pinyinOnly && settings.chinese_beginner === "1" && settings.chinese_study_table !== "0";
  const paged = !studyTable && look.layout === "pages";
  const pagedNow = useRef(paged);
  pagedNow.current = paged;
  // la page tourne avec la lecture ; sinon elle reste où l'on lit pendant que le son continue
  const follow = settings.auto_turn !== "0";

  const rootRef = useRef<HTMLDivElement>(null);
  const colRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  // mode pages : zone du texte, bloc invisible où l'on compose les pages, copie du titre
  const viewRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const setLeafView = useCallback((node: HTMLDivElement | null) => {
    viewRef.current = node;
    scrollRef.current = node;
  }, []);
  const playerRef = useRef<PlayerHandle>(null);
  const drag = useRef<{ start: number; moved: boolean } | null>(null);
  const session = useRef({ read: 0, known: 0, lingqs: 0 });
  // mots lus pendant cette ouverture : chacun ne compte qu'une fois, même si les pages se recomposent
  const readToks = useRef(new Uint8Array(0));
  // jeton à garder sous les yeux quand les pages se recomposent (fenêtre, police, mise en page)
  const keepTok = useRef(0);
  const scrollCommitted = useRef(0);
  const finishBusy = useRef(false);
  const pageShownAt = useRef(performance.now());
  const pageNow = useRef(0);
  const [videoHost, setVideoHost] = useState<HTMLDivElement | null>(null);
  const [mediaPlaying, setMediaPlaying] = useState(false);
  const [cinema, setCinema] = useState(false);
  // vidéo fermée (réglage video_show, gardé d'une leçon à l'autre) : le son continue et le
  // texte prend toute la place ; elle revient par le bouton « Vidéo » du haut, V ou le menu Leçon
  const videoShown = settings.video_show !== "0";
  const showVideo = useCallback(
    (on: boolean) => {
      if (!on) setCinema(false);
      void setSetting("video_show", on ? "1" : "0");
    },
    [setSetting],
  );
  const nextRequest = useRef(0);
  const onPlayback = useCallback((s: PlaybackState) => {
    if (s.playing) nextRequest.current++;
    setMediaPlaying(s.playing);
  }, []);
  useLayoutEffect(() => () => { nextRequest.current++; }, [lessonId]);
  const lanternElRef = useRef<HTMLDivElement | null>(null);
  const lanternPosition = useRef<{ source: HTMLElement; el: HTMLElement; y: number } | null>(null);
  const lanternSpringRef = useRef(new LanternSpring());
  const lanternRafRef = useRef(0);
  // Geometric visibility of the active spoken word: -1 above viewport, 0 visible, 1 below viewport.
  const [away, setAway] = useState<-1 | 0 | 1>(0);
  const awayRef = useRef<-1 | 0 | 1>(0);
  const setAwaySafe = useCallback((next: -1 | 0 | 1) => {
    if (awayRef.current === next) return;
    awayRef.current = next;
    setAway(next);
  }, []);
  // Unified scroll ownership state machine: "following" tracks playback; "browsing" yields to the user.
  const followModeRef = useRef<"following" | "browsing">("following");
  const [isBrowsing, setIsBrowsing] = useState(false);
  const pendingSeekFollowRef = useRef(false);
  const [scrollDriver] = useState(() => new ReaderScrollDriver());
  const cancelFollowAnimation = useCallback(() => scrollDriver.cancel(), [scrollDriver]);
  const setFollowMode = useCallback((mode: "following" | "browsing") => {
    followModeRef.current = mode;
    setIsBrowsing(mode === "browsing");
    if (mode === "browsing") {
      pendingSeekFollowRef.current = false;
      cancelFollowAnimation();
    }
  }, [cancelFollowAnimation]);
  // mot où reprendre la lecture : souhaité (want) et déjà écrit (saved)
  const anchorRef = useRef({ id: 0, want: 0, saved: 0 });
  const restoredFor = useRef<number | null>(null);
  const scrollTimer = useRef(0);
  const scrollRaf = useRef(0);
  const setScrollTopProgrammatic = useCallback((sc: HTMLDivElement, top: number) => {
    scrollDriver.jump(sc, top);
  }, [scrollDriver]);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const headerHeightRef = useRef(0);
  const topSpacerRef = useRef<HTMLDivElement | null>(null);
  const bottomSpacerRef = useRef<HTMLDivElement | null>(null);
  const pendingJumpRef = useRef<{ token: number; viewportY: number; awaitPinyin?: boolean; setAt: number } | null>(null);
  const [jumpVersion, setJumpVersion] = useState(0);
  const lastVisibleAnchorRef = useRef<{ token: number; viewportY: number } | null>(null);
  const beforeChunkPaint = useRef<(() => void) | null>(null);
  const chunkScrollAnchor = useRef<{ token: number; y: number } | null>(null);
  const cursorNow = useRef(-1);
  cursorNow.current = cursor;
  const [resumeAt, setResumeAt] = useState(-1);

  // ---------- chargement ----------
  useEffect(() => {
    if (!lessonId) return;
    const jump = useApp.getState().lessonJump;
    let alive = true;
    setData(null);
    setRange(null);
    setCursor(-1);
    setAwaySafe(0);
    setResumeAt(-1);
    restoredFor.current = null;
    lastVisibleAnchorRef.current = null;
    pendingSeekFollowRef.current = false;
    setFollowMode("following");
    pendingJumpRef.current = null;
    chunkScrollAnchor.current = null;
    setComplete(null);
    setReviewWords(null);
    reviewedTerms.current.clear();
    setUpNext(null);
    setCinema(false);
    session.current = { read: 0, known: 0, lingqs: 0 };
    api()
      .lessonOpen(lessonId)
      .then((d) => {
        if (!alive) return;
        readToks.current = new Uint8Array(d.tokens.length);
        scrollCommitted.current = 0;
        const p = paginate(d.tokens);
        const pg = jump ? pageOfToken(p, jump.token) : Math.max(0, Math.min(d.lesson.page, p.length - 1));
        // reprise : le mot atteint s'il est sur la page enregistrée, sinon le début de cette page
        const a = jump?.token ?? d.lesson.anchor;
        keepTok.current = a >= p[pg].start && a < p[pg].end ? a : p[pg].start;
        if (jump) {
          d.lesson = { ...d.lesson, position: jump.position, anchor: keepTok.current };
          if (useApp.getState().lessonJump === jump) useApp.setState({ lessonJump: undefined });
        }
        setData(d);
        setTerms(d.terms);
        setPage(pg);
        // la lecture en cours de sa langue
        useApp.getState().settleLesson(d.lesson.lang);
      })
      .catch(() => {
        if (!alive) return;
        // leçon supprimée entre-temps : on l'oublie
        useApp.getState().forgetLesson(lessonId);
        toast(t("Cette leçon n'existe plus.", "This lesson no longer exists."), "error");
        go("library");
      });
    void api().aiWarmup().catch(() => {});
    return () => {
      alive = false;
    };
  }, [lessonId, toast, go]);

  // Live refresh of vocabulary statuses when background mobile/iCloud sync merges updates (<1ms, no re-tokenization).
  const libraryVersion = useApp((s) => s.libraryVersion);
  const lastSeenLibVer = useRef(libraryVersion);
  useEffect(() => {
    if (libraryVersion === lastSeenLibVer.current) return;
    lastSeenLibVer.current = libraryVersion;
    if (lessonId === null) return;
    let alive = true;
    void api()
      .lessonTerms(lessonId)
      .then((updated) => {
        if (!alive) return;
        setTerms(updated);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [libraryVersion, lessonId, setTerms]);

  const lesson = data?.lesson;
  const tokens = useMemo(() => data?.tokens ?? [], [data]);
  // texte reponctué (« Ponctuer le texte ») : de nouveaux jetons pour les mêmes mots ;
  // le mot à l'écran et les mots déjà lus se retrouvent par leur rang
  const retext = (id: number) => {
    void api()
      .lessonOpen(id)
      .then((d) => {
        if (useApp.getState().lessonId !== id) return;
        const before = wordIndexes(tokens);
        const after = wordIndexes(d.tokens);
        const read = new Uint8Array(d.tokens.length);
        before.forEach((i, r) => {
          if (readToks.current[i] && after[r] !== undefined) read[after[r]] = 1;
        });
        keepTok.current = after[Math.max(0, before.findIndex((i) => i >= keepTok.current))] ?? 0;
        readToks.current = read;
        scrollCommitted.current = 0;
        setRange(null);
        setCursor(-1);
        setData(d);
        setTerms(d.terms);
      })
      .catch((e) => toast(errorText(e), "error"));
  };
  // pages d'environ 230 mots : mode défilement, et page enregistrée (avancement de la bibliothèque)
  const basePages = useMemo(() => paginate(tokens), [tokens]);
  // mode pages : pages composées à la taille de l'écran
  const [fitted, setFitted] = useState<{ tokens: Token[]; pages: PageRange[] } | null>(null);
  const fittedOk = paged && !chunkMode && fitted?.tokens === tokens;
  const pages = fittedOk ? fitted.pages : basePages;
  const pr = pages[page] ?? { start: 0, end: 0, words: 0 };
  const segmentText = (range: Pick<PageRange, "start" | "end"> | undefined) => range && lesson?.id === lessonId && range.end > range.start
    ? lesson.text.slice(tokens[range.start].s, tokens[range.end - 1].e) : "";
  const pageText = segmentText(pr);
  const lang = lesson?.lang ?? "en";
  const chunkPage = pageOfToken(basePages, pr.start);
  const chunkText = segmentText(basePages[chunkPage]);
  const nearbyChunks = useMemo(() => !paged && chunkMode
    ? basePages.slice(Math.max(0, page - 1), page + 2)
        .filter(({ start, end }) => lesson?.id === lessonId && start < end)
        .map(({ start, end }) => lesson!.text.slice(tokens[start].s, tokens[end - 1].e))
    : [], [paged, chunkMode, basePages, page, lesson, lessonId, tokens]);
  const breakdown = useChunkBreakdown(lang, chunkText, nearbyChunks, chunkMode, lessonId, beforeChunkPaint);
  const pageKey = JSON.stringify([lessonId, page, pr.start, pr.end]);
  const translationEngine = settings.translation_preload_engine === "chatgpt" ? "chatgpt" : "local";
  const translationModel = settings.online_model_chatgpt_preload || settings.online_model_chatgpt;
  const translationCount = translationPreloadCount(settings);
  const [activeTutor, setActiveTutor] = useState(false);
  const acquireTutor = useCallback(() => {
    setActiveTutor(true);
    return () => setActiveTutor(false);
  }, []);
  const translationJob = useChapterPreparation((state) => lessonId === null ? undefined : state.jobs[lessonId]?.translations);
  const translations = useTranslationLookahead({
    scope: JSON.stringify([lessonId, lang, settings.ui_lang, translationEngine,
      translationEngine === "chatgpt" ? translationModel : settings.llm_model]),
    lessonId, engine: translationEngine, auto: settings.translation_preload_on_open === "1",
    defaultCount: Number(translationCount) || 0,
    lang, text: lesson?.id === lessonId ? lesson?.text : undefined, tokens, terms, pages, page,
    ready: !paged || fittedOk, blocked: !!activeTutor || chapterPreloadPending(translationJob),
  });
  const tutorInput = { lessonId, lang, text: lesson?.id === lessonId ? lesson?.text : undefined, tokens, terms, pages, page,
    ready: !paged || fittedOk, acquire: acquireTutor };
  const preferences = tutorPreferences(settings);
  const tutor = useTutorLookahead({
    ...tutorInput, engine: preferences.engine, auto: preferences.auto, focus: range?.a ?? studyFocus ?? cursor,
    scope: JSON.stringify([lessonId, lang, tutorSettingsKey(settings, lang)]),
    count: preferences.scope === "lesson" ? null : Number(preferences.scope) || 0,
    blocked: !!translations.progress?.running || chapterPreloadPending(translationJob),
  });
  const showInlineTranslation = useCallback((index: number, forcePrepared = false) => {
    if (lesson?.id !== lessonId || !lesson) return;
    const token = tokens[index];
    const eligible = token?.w && (forcePrepared || (termsRef.current[token.k]?.status ?? 0) < 4);
    void inline.show(lang, lesson.text, tokens, index, eligible ? translations.answers : undefined, translationEngine === "chatgpt");
  }, [lesson, lessonId, lang, tokens, translations.answers, translationEngine, inline.show]);
  const toggleInlineTranslation = useCallback((index: number) => {
    if (lesson?.id !== lessonId || !lesson) return;
    const token = tokens[index];
    const eligible = token?.w && (termsRef.current[token.k]?.status ?? 0) < 4;
    void inline.toggle(lang, lesson.text, tokens, index, eligible ? translations.answers : undefined, translationEngine === "chatgpt");
  }, [lesson, lessonId, lang, tokens, translations.answers, translationEngine, inline.toggle]);
  const hoverEnabled = langStudyFlag(settings, "reader_hover_translation", activeLang);
  const keepHoverTranslations = hoverEnabled && langStudyFlag(settings, "reader_keep_hover_translations", activeLang);
  const lanternTranslate = langStudyFlag(settings, "reader_lantern_translate", activeLang);
  const { retained: retainedHover, retain: retainHover } = useRetainedHoverTranslations(lessonId, activeLang);
  const hover = useWordHover(JSON.stringify([hoverEnabled, keepHoverTranslations, lessonId, page, pr.start, pr.end, aside, lookOpen,
    look.size, look.lineHeight, look.width, look.font.id, settings.ui_lang, settings.llm_model, translationEngine, translationModel]), lesson?.text);
  const lanternScope = JSON.stringify([lessonId, settings.ui_lang, settings.llm_model, translationEngine, translationModel]);
  const lanternSync = useLanternTranslate(lanternTranslate, lanternScope);
  const continuous = !paged && !chunkMode;
  const virtualScroll = continuous && needsWindowing(tokens.length, studyTable, pinyinOnly);
  const scrollChunks = useMemo(() => buildScrollChunks(tokens, studyTable), [tokens, studyTable]);
  const [virtualWin, setVirtualWin] = useState<VirtualWindow>({ visibleStart: 0, visibleEnd: 0, mountStart: 0, mountEnd: 0 });
  const virtualWinRef = useRef(virtualWin);
  virtualWinRef.current = virtualWin;

  const chineseBeginner = !pinyinOnly && lang === "zh" && settings.chinese_beginner === "1";
  const chineseStudy = !chunkMode && chineseBeginner;
  const showPinyin = chineseStudy && settings.chinese_pinyin !== "0";
  const showGloss = chineseStudy && settings.chinese_gloss !== "0";
  const studyClass = studyTable ? " zh-table" : chineseBeginner
    ? ` zh-study${settings.chinese_pinyin === "0" ? " zh-no-pinyin" : ""}${settings.chinese_gloss === "0" ? " zh-no-gloss" : ""}`
    : "";

  const scrollLayoutKey = `${pinyinOnly ? "zh-Latn" : lang}|${chineseStudy}|${studyTable}|${knownHanzi}|${pinyinSyllableDots}|${look.size}|${look.lineHeight}|${look.width}|${look.font.id}|${annotationSpacing}`;
  // Single authoritative geometry ledger per (tokens, scrollLayoutKey) — never overwritten on render.
  const ledgerCacheRef = useRef<{ tokens: Token[]; map: Map<string, VirtualScrollLedger> }>({ tokens: [], map: new Map() });
  const ledger = useMemo(() => {
    if (ledgerCacheRef.current.tokens !== tokens) {
      ledgerCacheRef.current = { tokens, map: new Map() };
    }
    let existing = ledgerCacheRef.current.map.get(scrollLayoutKey);
    if (!existing || existing.count !== scrollChunks.length) {
      const initial = estimateChunkHeights(scrollChunks, {
        width: look.width,
        fontSize: look.size,
        lineHeight: look.lineHeight,
        pinyinOnly,
        chineseStudy,
        studyTable,
      });
      existing = new VirtualScrollLedger(initial);
      ledgerCacheRef.current.map.set(scrollLayoutKey, existing);
    }
    return existing;
  }, [tokens, scrollChunks, scrollLayoutKey, look.width, look.size, look.lineHeight, pinyinOnly, chineseStudy, studyTable]);
  const ledgerRef = useRef(ledger);
  ledgerRef.current = ledger;

  const lastChunkIdx = Math.max(0, scrollChunks.length - 1);
  const mountStart = virtualScroll && scrollChunks.length ? Math.max(0, Math.min(lastChunkIdx, virtualWin.mountStart)) : 0;
  const mountEnd = virtualScroll && scrollChunks.length ? Math.max(mountStart, Math.min(lastChunkIdx, virtualWin.mountEnd)) : lastChunkIdx;
  const mountedTokenStart = scrollChunks[mountStart]?.start ?? 0;
  const mountedTokenEnd = scrollChunks[mountEnd]?.end ?? tokens.length;

  // Minecraft-style pinyin preload window: compute ONLY visible chunks + a small buffer ahead/behind.
  const pinyinWinStart = continuous && scrollChunks.length
    ? scrollChunks[Math.max(0, mountStart - 2)].start
    : pr.start;
  const pinyinWinEnd = continuous && scrollChunks.length
    ? scrollChunks[Math.min(lastChunkIdx, mountEnd + 6)].end
    : pr.end;

  const review = usePinyin(
    pinyinOnly || (studyTable && showPinyin),
    tokens,
    settings.online_model_chatgpt_pinyin || settings.online_model_chatgpt || "",
    pinyinWinStart,
    pinyinWinEnd,
    paged,
  );
  const pinyinPending = paged && pinyinOnly && tokens.length > 0 && !review.fullReady;
  const readLang = pinyinOnly && !pinyinPending ? "zh-Latn" : lang;
  const knownLayout = useMemo(() => paged && knownHanzi
    ? JSON.stringify(Object.keys(terms).filter(key => terms[key].status === 4).sort()) : "", [terms, paged, knownHanzi]);
  const measuredTokens = useMemo(
    () => (paged && pinyinOnly && review.fullReady ? buildPinyinTokens(tokens, review.readings, pinyinSyllableDots, knownLayout ? new Set<string>(JSON.parse(knownLayout)) : undefined) : tokens),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [paged, pinyinOnly, tokens, review.fullReady, review.version, pinyinSyllableDots, knownLayout],
  );
  const renderStart = paged ? pr.start : virtualScroll ? mountedTokenStart : 0;
  const renderEnd = paged ? pr.end : virtualScroll ? mountedTokenEnd : tokens.length;
  const clicked = pinyinOnly && range && range.a === range.b ? range.a : -1;
  const selectedReading = clicked >= 0 ? review.readings[clicked] : undefined;
  const selectedPinyin = useMemo(() => {
    if (!pinyinOnly || !range) return undefined;
    if (range.a === range.b) {
      const r = review.readings[range.a];
      if (!r) return undefined;
      const text = formatReadingText(r, pinyinSyllableDots);
      return text !== tokens[range.a]?.t ? text : undefined;
    }
    const parts: string[] = [];
    for (let i = range.a; i <= range.b; i++) {
      if (!tokens[i]?.w) continue;
      const r = review.readings[i];
      if (r) parts.push(formatReadingText(r, pinyinSyllableDots));
    }
    return parts.length ? parts.join(" ") : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinyinOnly, range, review.version, tokens, pinyinSyllableDots]);
  const annotations = useChineseAnnotations(showPinyin || showGloss || clicked >= 0 || (lanternTranslate && lang === "zh"), tokens,
    pinyinOnly && !lanternTranslate ? clicked : renderStart, pinyinOnly && !lanternTranslate ? clicked + 1 : renderEnd);
  const pl = usePlaylist(lesson);
  pageNow.current = page;

  // temps actif passé dans la leçon (progrès, objectif du jour)
  const clock = useStudyClock(lesson?.lang, mediaPlaying, lesson?.id);
  useEffect(() => {
    pageShownAt.current = performance.now();
  }, [page, lessonId]);

  /**
   * Mots d'une page qu'on vient de lire, s'ils ne sont pas déjà comptés dans
   * cette ouverture. Feuilleter n'est pas lire : une page quittée en quelques
   * secondes ne compte pas, sauf « Terminer la page » (`sure`).
   */
  const creditPage = useCallback(
    (p: number, sure: boolean) => {
      const r = pages[p];
      if (!r || !r.words) return 0;
      const seen = readToks.current;
      let fresh = 0;
      for (let i = r.start; i < r.end; i++) if (tokens[i].w && !seen[i]) fresh++;
      if (!fresh) return 0;
      if (!sure && performance.now() - pageShownAt.current < Math.min(15, r.words / 4) * 1000) return 0;
      for (let i = r.start; i < r.end; i++) if (tokens[i].w) seen[i] = 1;
      return fresh;
    },
    [pages, tokens],
  );
  const logRead = useCallback(
    (words: number) => {
      if (!lesson || !words) return;
      session.current.read += words;
      void api()
        .activityAdd(lesson.lang, words, 0)
        .catch(() => {});
    },
    [lesson],
  );

  // la demande de lecture automatique ne vaut que pour cette ouverture
  useEffect(() => {
    if (data && useApp.getState().autoplay) useApp.setState({ autoplay: false });
  }, [data]);

  // fin de l'écoute dans une playlist : la leçon suivante s'annonce
  const onFinished = useCallback(() => {
    // écoutée jusqu'au bout : la dernière page est lue
    if (pageNow.current === pages.length - 1) logRead(creditPage(pageNow.current, false));
    if (!pl || !lesson) return;
    const nextId = nextIn(pl, lesson.id);
    if (!nextId) {
      toast(t(`Fin de la playlist « ${pl.name} »`, `End of the playlist “${pl.name}”`), "light");
      void api().playlistUpdate(pl.id, { current: 0 });
      return;
    }
    // en boucle, une playlist d'une seule leçon la reprend aussitôt (réécouter, c'est relire)
    if (nextId === lesson.id) {
      readToks.current = new Uint8Array(readToks.current.length);
      playerRef.current?.restart();
      return;
    }
    setCinema(false);
    const request = ++nextRequest.current;
    api()
      .lessonsList(lesson.lang)
      .then((all) => {
        if (request === nextRequest.current && useApp.getState().lessonId === lesson.id)
          setUpNext(all.find((l) => l.id === nextId) ?? null);
      })
      .catch(() => {});
  }, [pl, lesson, toast, pages.length, logRead, creditPage]);
  // l'écoute reprend sur cette leçon : la suivante attendra
  useEffect(() => {
    if (mediaPlaying) setUpNext(null);
  }, [mediaPlaying]);

  const statusOf = useCallback((k: string): number => terms[k]?.status ?? 0, [terms]);

  // ---------- reprise : mot atteint, écrit au plus une fois par seconde ----------
  useEffect(() => {
    if (!data) return;
    const id = data.lesson.id;
    const lessonPages = paginate(data.tokens);
    anchorRef.current = { id, want: data.lesson.anchor, saved: data.lesson.anchor };
    const flush = () => {
      const a = anchorRef.current;
      if (a.id !== id || a.want === a.saved || a.want < 0) return;
      a.saved = a.want;
      const patch = pagedNow.current ? { anchor: a.want }
        : { anchor: a.want, page: pageOfToken(lessonPages, a.want) };
      void api().lessonUpdate(id, patch);
    };
    const timer = window.setInterval(flush, 1000);
    window.addEventListener("pagehide", flush);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.lesson.id]);

  // le mot lu à voix haute (voix, audio ou vidéo) devient le point de reprise ; s'il est
  // sur la page affichée, c'est lui qu'on garde sous les yeux quand les pages se recomposent
  // (la page qui ne tourne pas avec la lecture reste celle qu'on lit)
  useEffect(() => {
    if (cursor < 0) return;
    if (followModeRef.current === "browsing") return;
    anchorRef.current.want = cursor;
    const r = pages[pageNow.current];
    if (!r || (cursor >= r.start && cursor < r.end)) keepTok.current = cursor;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor]);

  // ---------- mode pages : des pages qui tiennent dans l'écran ----------
  const [fitTick, setFitTick] = useState(0);
  const lastFit = useRef({ w: 0, h: 0 });
  const fittedCache = useRef<{ tokens: Token[]; map: Map<string, PageRange[]> }>({ tokens: [], map: new Map() });
  useLayoutEffect(() => {
    if (!paged || chunkMode || !data || pinyinPending) return;
    const view = viewRef.current;
    const box = measureRef.current;
    if (!view || !box) return;
    const cs = getComputedStyle(view);
    const height = view.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const textStyle = getComputedStyle(box);
    const font = parseFloat(textStyle.fontSize) || look.size;
    const line = parseFloat(textStyle.lineHeight) || font * look.lineHeight;
    // Inline glosses are positioned below words and don't affect measured line boxes.
    const annotationClearance = annotationSpacing ? Math.max(0, 0.65 * font + 2.13 * (font - 4) - line / 2) : 0;
    // zone cachée (plein écran vidéo) ou minuscule : les pages d'avant restent
    if (height < line * 2 || box.clientWidth < 60) return;
    lastFit.current = { w: view.clientWidth, h: view.clientHeight };
    const header = ghostRef.current?.firstElementChild;
    const head = header ? header.getBoundingClientRect().height + (parseFloat(getComputedStyle(header).marginBottom) || 0) : 0;
    const available = height - annotationClearance;
    if (fittedCache.current.tokens !== tokens) {
      fittedCache.current = { tokens, map: new Map() };
    }
    const cacheKey = `${knownLayout}|${readLang}|${chineseStudy}|${pinyinSyllableDots}|${review.version}|${look.size}|${look.lineHeight}|${look.width}|${look.font.id}|${Math.round(available)}|${Math.round(head)}|${box.clientWidth}|${annotationSpacing}`;
    const hit = fittedCache.current.map.get(cacheKey);
    if (hit) {
      setFitted((prev) => (prev && prev.tokens === tokens && samePages(prev.pages, hit) ? prev : { tokens, pages: hit }));
      return;
    }
    const fit = () => {
      const next = fitPages(box, measuredTokens, { height: available, first: available - head, line, chineseStudy });
      const cache = fittedCache.current.map;
      cache.set(cacheKey, next);
      if (cache.size > 10) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      setFitted((prev) => (prev && prev.tokens === tokens && samePages(prev.pages, next) ? prev : { tokens, pages: next }));
    };
    // très longue leçon (chapitre de livre) déjà composée : le texte change de taille tout de suite,
    // les pages suivent quand le curseur s'arrête (les recomposer prend quelques dixièmes de seconde)
    if (tokens.length > LONG_LESSON && fittedOk) {
      const timer = window.setTimeout(fit, 140);
      return () => window.clearTimeout(timer);
    }
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paged, data?.lesson.id, tokens, look.size, look.lineHeight, look.width, look.font.id, fitTick, measuredTokens, readLang, studyClass, chineseStudy, chunkMode, chunkSize, annotationSpacing, pinyinPending, pinyinSyllableDots, review.version]);

  // fenêtre, vidéo ou barre latérale qui changent la place du texte ; police arrivée après coup
  useEffect(() => {
    const view = viewRef.current;
    if (!paged || !view) return;
    let timer = 0;
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setFitTick((n) => n + 1), 110);
    };
    const ro = new ResizeObserver(() => {
      const { w, h } = lastFit.current;
      if (view.clientWidth !== w || view.clientHeight !== h) later();
    });
    ro.observe(view);
    document.fonts?.addEventListener("loadingdone", later);
    return () => {
      ro.disconnect();
      document.fonts?.removeEventListener("loadingdone", later);
      window.clearTimeout(timer);
    };
  }, [paged, data?.lesson.id]);

  // pages recomposées (ou autre mise en page) : on reste sur la page qui porte le même mot
  useLayoutEffect(() => {
    if (!data) return;
    if (cursorNow.current >= 0 && followModeRef.current === "following") {
      keepTok.current = cursorNow.current;
    }
    const p = pageOfToken(pages, keepTok.current);
    setPage((cur) => (cur === p ? cur : p));
  }, [pages, data]);

  // Reuse the active word between scroll events. A recycled virtual chunk
  // invalidates its element even when the playback token has not changed.
  const currentWordRef = useRef<HTMLElement | null>(null);
  const currentWord = useCallback(() => {
    const cached = currentWordRef.current;
    const index = cursorNow.current;
    if (cached?.isConnected && pageRef.current?.contains(cached) && cached.dataset.i === String(index)) return cached;
    return currentWordRef.current = index < 0 ? null
      : pageRef.current?.querySelector<HTMLElement>(`[data-i="${index}"]`) ?? null;
  }, []);
  const computeAway = useCallback((): -1 | 0 | 1 => {
    const c = cursorNow.current;
    if (c < 0) return 0;
    const sc = scrollRef.current;
    if (!sc) return 0;
    const el = currentWord();
    if (el) {
      return tokenVisibility(el.getBoundingClientRect(), sc.getBoundingClientRect());
    }
    if (virtualScroll && scrollChunks.length) {
      const cChunk = chunkIndexOfToken(scrollChunks, c);
      const win = virtualWinRef.current;
      return cChunk < win.visibleStart ? -1 : cChunk > win.visibleEnd ? 1 : 0;
    }
    return 0;
  }, [virtualScroll, scrollChunks, currentWord]);

  const syncVirtualWindowForScroll = useCallback((sc: HTMLDivElement) => {
    if (!virtualScroll || !scrollChunks.length) return;
    if (pendingJumpRef.current) return;
    const headerH = headerRef.current?.offsetHeight ?? headerHeightRef.current;
    headerHeightRef.current = headerH;
    const visible = visibleChunkRange(ledgerRef.current.offsets, sc.scrollTop, sc.clientHeight, headerH);
    const cur = virtualWinRef.current;
    const next = bufferedWindow(cur, visible, scrollChunks.length);
    if (next !== cur) {
      virtualWinRef.current = next;
      setVirtualWin(next);
    }
    // The settled-scroll handler resolves the exact page once per gesture.
    if (!scrollDriver.moving) setAwaySafe(computeAway());
  }, [virtualScroll, scrollChunks, scrollDriver, computeAway, setAwaySafe]);

  const jumpToScrollToken = useCallback((tokenIndex: number, viewportY?: number, awaitPinyin = false) => {
    if (!virtualScroll || !scrollChunks.length) return;
    const sc = scrollRef.current;
    const source = pageRef.current;
    const resolvedIdx = anchorWord(tokens, tokenIndex);
    if (resolvedIdx < 0) {
      pendingJumpRef.current = null;
      return;
    }
    const chunkIdx = chunkIndexOfToken(scrollChunks, resolvedIdx);
    if (chunkIdx < 0) return;
    cancelFollowAnimation();
    cancelAnimationFrame(scrollRaf.current);
    scrollRaf.current = 0;
    window.clearTimeout(scrollTimer.current);

    const y = viewportY ?? (sc ? sc.clientHeight * READ_LINE : 200);
    const needsPinyin = awaitPinyin;

    // Fast path: target word is already mounted in the DOM — scroll directly to its exact pixel position.
    const existing = sc && source ? source.querySelector<HTMLElement>(`[data-i="${resolvedIdx}"]`) : null;
    const pinyinReadyNow = !needsPinyin || review.readings[resolvedIdx] !== undefined;
    if (sc && existing && pinyinReadyNow) {
      pendingJumpRef.current = null;
      const scRect = sc.getBoundingClientRect();
      const wordRect = existing.getBoundingClientRect();
      const nextTop = sc.scrollTop + wordRect.top - scRect.top - y;
      setScrollTopProgrammatic(sc, nextTop);
      lastVisibleAnchorRef.current = { token: resolvedIdx, viewportY: y };
      setAwaySafe(computeAway());
      // Ensure mount window surrounds chunkIdx without jumping (ledger.commit keeps chunkIdx pinned at 0px delta).
      const cur = virtualWinRef.current;
      if (chunkIdx < cur.mountStart + 1 || chunkIdx > cur.mountEnd - 1) {
        const nextWin: VirtualWindow = {
          visibleStart: chunkIdx,
          visibleEnd: Math.min(scrollChunks.length - 1, chunkIdx + 1),
          mountStart: Math.max(0, chunkIdx - 3),
          mountEnd: Math.min(scrollChunks.length - 1, chunkIdx + 5),
        };
        virtualWinRef.current = nextWin;
        setVirtualWin(nextWin);
      }
      return;
    }

    // Jump path: mount target window first WITHOUT scrolling to an unmeasured estimate (prevents blank flash).
    // The layout commit effect settles sc.scrollTop onto the exact DOM element before the browser paints.
    pendingJumpRef.current = { token: resolvedIdx, viewportY: y, awaitPinyin: needsPinyin, setAt: performance.now() };
    setJumpVersion(v => v + 1);
    const nextWin: VirtualWindow = {
      visibleStart: chunkIdx,
      visibleEnd: Math.min(scrollChunks.length - 1, chunkIdx + 1),
      mountStart: Math.max(0, chunkIdx - 3),
      mountEnd: Math.min(scrollChunks.length - 1, chunkIdx + 5),
    };
    virtualWinRef.current = nextWin;
    setVirtualWin(nextWin);
  }, [virtualScroll, scrollChunks, tokens, review.readings, cancelFollowAnimation, setScrollTopProgrammatic, setAwaySafe, computeAway]);

  // A missing reading may never cause another React commit. Release the
  // pending anchor even in a paused lesson or when the pinyin worker fails.
  useEffect(() => {
    const pending = pendingJumpRef.current;
    if (!virtualScroll || !pending) return;
    const timeout = window.setTimeout(() => {
      if (pendingJumpRef.current !== pending) return;
      pendingJumpRef.current = null;
      const sc = scrollRef.current;
      if (sc) syncVirtualWindowForScroll(sc);
      setJumpVersion(v => v + 1);
    }, Math.max(0, 650 - (performance.now() - pending.setAt)));
    return () => window.clearTimeout(timeout);
  }, [jumpVersion, lessonId, virtualScroll, syncVirtualWindowForScroll]);

  const captureScrollAnchor = useCallback((): { token: number; viewportY: number } | null => {
    const sc = scrollRef.current;
    const pg = pageRef.current;
    if (!virtualScroll || !sc || !pg) return null;
    const box = sc.getBoundingClientRect();
    if (followModeRef.current === "following" && cursorNow.current >= 0) {
      const curEl = pg.querySelector<HTMLElement>(`[data-i="${cursorNow.current}"]`);
      if (curEl) {
        const r = curEl.getBoundingClientRect();
        if (r.bottom > box.top && r.top < box.bottom) {
          return { token: cursorNow.current, viewportY: Math.max(16, Math.min(box.height - 40, r.top - box.top)) };
        }
      }
      return { token: cursorNow.current, viewportY: box.height * READ_LINE };
    }
    const line = box.top + sc.clientHeight * READ_LINE;
    const word = wordAbove(pg.querySelectorAll<HTMLElement>("[data-i]"), line);
    if (word !== undefined) {
      const el = pg.querySelector<HTMLElement>(`[data-i="${word}"]`);
      const y = el ? Math.max(16, Math.min(box.height - 40, el.getBoundingClientRect().top - box.top)) : box.height * READ_LINE;
      return { token: word, viewportY: y };
    }
    return lastVisibleAnchorRef.current ?? { token: keepTok.current, viewportY: box.height * READ_LINE };
  }, [virtualScroll]);

  const chooseMandarinMode = useCallback((next: "hanzi" | "study" | "pinyin") => {
    const nextPinyin = next === "pinyin";
    if (virtualScroll) {
      const anchor = captureScrollAnchor();
      if (anchor) {
        lastVisibleAnchorRef.current = anchor;
        keepTok.current = anchor.token;
        pendingJumpRef.current = { ...anchor, awaitPinyin: nextPinyin, setAt: performance.now() };
      }
    }
    if (next === "pinyin") {
      void setSetting("chinese_pinyin_only", "1");
    } else if (next === "study") {
      void setSetting("chinese_pinyin_only", "0");
      void setSetting("chinese_beginner", "1");
    } else {
      void setSetting("chinese_pinyin_only", "0");
      void setSetting("chinese_beginner", "0");
    }
  }, [virtualScroll, captureScrollAnchor, setSetting]);

  const togglePinyinMode = useCallback(() => {
    chooseMandarinMode(settings.chinese_pinyin_only === "1" ? "hanzi" : "pinyin");
  }, [settings.chinese_pinyin_only, chooseMandarinMode]);

  // Reset virtual window and ledger commit history when switching lessons or layout keys.
  useLayoutEffect(() => {
    ledgerRef.current.resetCommitted();
    if (!virtualScroll || !scrollChunks.length) return;
    const target = keepTok.current;
    const chunkIdx = chunkIndexOfToken(scrollChunks, target);
    const nextWin: VirtualWindow = {
      visibleStart: Math.max(0, chunkIdx),
      visibleEnd: Math.min(scrollChunks.length - 1, Math.max(0, chunkIdx) + 1),
      mountStart: Math.max(0, chunkIdx - 3),
      mountEnd: Math.min(scrollChunks.length - 1, chunkIdx + 5),
    };
    virtualWinRef.current = nextWin;
    setVirtualWin(nextWin);
  }, [lessonId, virtualScroll, scrollChunks]);

  useLayoutEffect(() => {
    ledgerRef.current.resetCommitted();
  }, [scrollLayoutKey]);

  // Keep playback chunk mounted during playback or explicit user seeks (including while paused).
  useLayoutEffect(() => {
    if (!virtualScroll || !scrollChunks.length || cursor < 0) return;
    const seekRequested = pendingSeekFollowRef.current;
    if (!seekRequested && (followModeRef.current === "browsing" || !follow || !mediaPlaying)) return;
    const cIdx = chunkIndexOfToken(scrollChunks, cursor);
    if (cIdx < 0) return;
    const cur = virtualWinRef.current;
    // Mounted seeks share the interruptible follow animation below. Only
    // unmounted destinations need a synchronous mount and anchor correction.
    if (cIdx < cur.mountStart || cIdx > cur.mountEnd) {
      pendingSeekFollowRef.current = false;
      jumpToScrollToken(cursor, (scrollRef.current?.clientHeight ?? 600) * 0.35, pinyinOnly);
    }
  }, [virtualScroll, scrollChunks, cursor, follow, mediaPlaying, jumpToScrollToken, pinyinOnly]);

  const waitingInitialPinyin = pinyinOnly && lang === "zh" && tokens.length > 0 && review.version === 0 && !review.status;

  // à l'ouverture : retour au mot où l'on s'était arrêté, signalé par un bref halo
  useLayoutEffect(() => {
    if (!data || waitingInitialPinyin || restoredFor.current === data.lesson.id) return;
    // en mode pages, on attend les vraies pages et la page qui porte le mot
    if (paged && !chunkMode && !fittedOk) return;
    if (paged && pageOfToken(pages, keepTok.current) !== page) return;
    restoredFor.current = data.lesson.id;
    const a = data.lesson.anchor;
    if (a <= 0 || a >= tokens.length) return;
    if (virtualScroll) {
      jumpToScrollToken(a, undefined, pinyinOnly);
    } else if (!paged || chunkMode) {
      const sc = scrollRef.current;
      const el = pageRef.current?.querySelector(`[data-i="${anchorWord(tokens, a)}"]`);
      if (!sc || !el) return;
      const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
      setScrollTopProgrammatic(sc, top - sc.clientHeight * READ_LINE);
    }
    // avec un média, la lanterne montre déjà l'endroit
    if (!(data.lesson.media_path && data.lesson.position > 0.5)) setResumeAt(a);
  }, [data, waitingInitialPinyin, pages, page, paged, fittedOk, chunkMode, virtualScroll, tokens.length, jumpToScrollToken, pinyinOnly, setScrollTopProgrammatic]);
  useEffect(() => {
    if (resumeAt < 0) return;
    const t = window.setTimeout(() => setResumeAt(-1), 2600);
    return () => window.clearTimeout(t);
  }, [resumeAt]);

  const [relayout, setRelayout] = useState(0);
  const previousLayout = useRef({ paged, chunkMode, measuredTokens, tokens, pinyinOnly, pinyinSyllableDots, scrollLayoutKey });
  const layoutAnchor = useRef<{ lessonId: number | null; token: number } | null>(null);
  useLayoutEffect(() => {
    if (!virtualScroll) pendingJumpRef.current = null;
    const previous = previousLayout.current;
    previousLayout.current = { paged, chunkMode, measuredTokens, tokens, pinyinOnly, pinyinSyllableDots, scrollLayoutKey };
    const modeChanged = previous.tokens === tokens && (
      previous.measuredTokens !== measuredTokens ||
      previous.pinyinOnly !== pinyinOnly ||
      previous.pinyinSyllableDots !== pinyinSyllableDots ||
      previous.scrollLayoutKey !== scrollLayoutKey
    );
    if (virtualScroll && previous.tokens === tokens && (previous.paged !== paged || previous.chunkMode !== chunkMode || previous.scrollLayoutKey !== scrollLayoutKey)) {
      const anchor = pendingJumpRef.current ?? layoutAnchorFor(
        follow && followModeRef.current === "following", cursorNow.current, lastVisibleAnchorRef.current,
        keepTok.current, (scrollRef.current?.clientHeight ?? 600) * READ_LINE,
      );
      jumpToScrollToken(anchor.token, anchor.viewportY, pinyinOnly);
      window.clearTimeout(scrollTimer.current);
      return;
    }
    if (modeChanged && follow && cursorNow.current >= 0 && followModeRef.current === "following") {
      keepTok.current = cursorNow.current;
      if (paged) pendingSeekFollowRef.current = true;
    }
    if (previous.paged !== paged || previous.chunkMode !== chunkMode || (!paged && !virtualScroll && modeChanged)) {
      layoutAnchor.current = { lessonId, token: keepTok.current };
      window.clearTimeout(scrollTimer.current);
    }
    const pending = layoutAnchor.current;
    const anchor = pending?.lessonId === lessonId ? pending.token : undefined;
    const sc = scrollRef.current;
    const source = pageRef.current;
    if (!data || anchor === undefined || !sc || !source) return;
    if (paged && !chunkMode) {
      setScrollTopProgrammatic(sc, 0);
      if (!fittedOk) return;
    }
    if (paged && (pageOfToken(pages, anchor) !== page || source.dataset.readerPage !== String(page))) return;
    const index = anchorWord(tokens, anchor);
    const word = source.querySelector<HTMLElement>(`[data-i="${index}"]`);
    const top = word && (!paged || chunkMode)
      ? sc.scrollTop + word.getBoundingClientRect().top - sc.getBoundingClientRect().top - sc.clientHeight * READ_LINE
      : 0;
    if ((!paged || chunkMode) && !word) return;
    setScrollTopProgrammatic(sc, top);
    layoutAnchor.current = null;
  }, [data, paged, chunkMode, virtualScroll, pages, page, tokens, measuredTokens, pinyinOnly, pinyinSyllableDots, scrollLayoutKey, fittedOk, relayout, lessonId, jumpToScrollToken, setScrollTopProgrammatic]);

  // Measure mounted scroll chunks through the single VirtualScrollLedger, apply exact anchor-chunk
  // scroll compensation (0px jump on mount/unmount/Pinyin reflow), and settle pending jumps before paint.
  useLayoutEffect(() => {
    if (!virtualScroll || !scrollChunks.length || waitingInitialPinyin) return;
    const sc = scrollRef.current;
    const source = pageRef.current;
    if (!sc || !source) return;

    const headerH = headerRef.current?.offsetHeight ?? headerHeightRef.current;
    headerHeightRef.current = headerH;

    const measured = new Map<number, number>();
    const hosts = source.querySelectorAll<HTMLElement>("[data-chunk]");
    for (const host of hosts) {
      const idx = Number(host.dataset.chunk);
      const h = host.offsetHeight;
      if (idx >= 0 && h > 0) measured.set(idx, h);
    }

    const preViewTop = Math.max(0, sc.scrollTop - headerH);
    const res = ledgerRef.current.commit(mountStart, mountEnd, measured, preViewTop, !pendingJumpRef.current);
    if (topSpacerRef.current) topSpacerRef.current.style.height = `${res.topSpacer}px`;
    if (bottomSpacerRef.current) bottomSpacerRef.current.style.height = `${res.bottomSpacer}px`;

    if (!pendingJumpRef.current && Math.abs(res.scrollDelta) > 0.5) {
      setScrollTopProgrammatic(sc, sc.scrollTop + res.scrollDelta);
    }

    const pending = pendingJumpRef.current;
    if (pending) {
      const idx = tokens[pending.token]?.w ? pending.token : tokens.findIndex((tk, i) => i >= pending.token && tk.w);
      const wordEl = idx >= 0 ? source.querySelector<HTMLElement>(`[data-i="${idx}"]`) : null;
      if (wordEl) {
        const scRect = sc.getBoundingClientRect();
        const wordRect = wordEl.getBoundingClientRect();
        const nextTop = sc.scrollTop + wordRect.top - scRect.top - pending.viewportY;
        if (Math.abs(nextTop - sc.scrollTop) > 1) {
          setScrollTopProgrammatic(sc, nextTop);
        }
        const timedOut = performance.now() - pending.setAt > 650;
        const pinyinReady = !pending.awaitPinyin || review.readings[idx] !== undefined || timedOut;
        if (pinyinReady) {
          pendingJumpRef.current = null;
          lastVisibleAnchorRef.current = { token: idx, viewportY: pending.viewportY };
          setAwaySafe(computeAway());
        }
      }
    } else if (!scrollDriver.moving) {
      setAwaySafe(computeAway());
    }
  }, [jumpVersion, virtualScroll, waitingInitialPinyin, scrollChunks, mountStart, mountEnd, scrollLayoutKey, review.version, relayout, tokens, review.readings, setScrollTopProgrammatic, setAwaySafe, computeAway]);

  useEffect(() => () => {
    cancelAnimationFrame(scrollRaf.current);
    scrollRaf.current = 0;
    window.clearTimeout(scrollTimer.current);
    cancelFollowAnimation();
  }, [lessonId, paged, chunkMode, cancelFollowAnimation]);

  // For a continuous document, WebKit can tell us when the spoken word
  // crosses an edge. Don't query text geometry on every trackpad event.
  useLayoutEffect(() => {
    const sc = scrollRef.current;
    const word = currentWord();
    if (virtualScroll || !sc || !word || cursor < 0) return;
    const observer = new IntersectionObserver(() => {
      if (!scrollDriver.moving && sc === scrollRef.current && currentWord() === word) {
        setAwaySafe(computeAway());
      }
    }, { root: sc, rootMargin: "-2px 0px" });
    observer.observe(word);
    return () => observer.disconnect();
  }, [cursor, page, paged, virtualScroll, chunkMode, relayout, currentWord, computeAway, scrollDriver, setAwaySafe]);

  const beginUserBrowse = useCallback(() => {
    studyStartAtViewport.current = true;
    pendingStudyScroll.current = null;
    pendingJumpRef.current = null;
    if (studyFocusRef.current !== null) setStudyFocus(null);
    setFollowMode("browsing");
  }, [setFollowMode, setStudyFocus]);

  const onManualScroll = (event: React.WheelEvent | React.TouchEvent) => {
    hover.suspend();
    if ("deltaY" in event) {
      if (event.ctrlKey || event.deltaY === 0) return;
      const sc = scrollRef.current;
      if (followModeRef.current === "browsing" && !pendingJumpRef.current && studyFocusRef.current === null) return;
      if (sc && !scrollDriver.moving && (event.deltaY < 0
        ? sc.scrollTop <= 0 : sc.scrollTop + sc.clientHeight >= sc.scrollHeight)) return;
    }
    if (followModeRef.current !== "browsing" || pendingJumpRef.current || studyFocusRef.current !== null) beginUserBrowse();
  };

  /** Après un défilement : le mot prononcé s'il est visible, sinon le mot sur la ligne de lecture. */
  const onReaderScroll = (e: React.UIEvent<HTMLDivElement>) => {
    hover.suspend();
    const sc = e.currentTarget;
    const isProgrammatic = scrollDriver.owns(sc) || !!pendingJumpRef.current;
    if (virtualScroll && !pendingJumpRef.current && !scrollRaf.current) {
      scrollRaf.current = requestAnimationFrame(() => {
        scrollRaf.current = 0;
        if (scrollRef.current !== sc) return;
        syncVirtualWindowForScroll(sc);
      });
    }
    if (isProgrammatic) return;
    if (followModeRef.current !== "browsing" || studyFocusRef.current !== null) beginUserBrowse();
    window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => {
      if (scrollRef.current !== sc || followModeRef.current !== "browsing") return;
      const range = pages[page];
      const pg = pageRef.current;
      if (!range || !pg) return;
      const box = sc.getBoundingClientRect();
      // Keep browsing detached until the user explicitly returns via "Back to current" or seeks.
      const cur = cursorNow.current;
      const curEl = currentWord();
      setAwaySafe(computeAway());
      if (!paged || chunkMode) {
        const line = box.top + sc.clientHeight * READ_LINE;
        const word = wordAbove(pg.querySelectorAll<HTMLElement>("[data-i]"), line);
        if (word !== undefined) {
          keepTok.current = word;
          anchorRef.current.want = word;
          const el = pg.querySelector<HTMLElement>(`[data-i="${word}"]`);
          lastVisibleAnchorRef.current = {
            token: word,
            viewportY: el ? Math.max(16, Math.min(box.height - 40, el.getBoundingClientRect().top - box.top)) : box.height * READ_LINE,
          };
          if (aside === "timeline" && lesson) setTimelineScroll({ lesson: lesson.id, token: word });
          if (!paged) setPage(pageOfToken(pages, word));
        }
        return;
      }
      if (curEl && cur >= range.start && cur < range.end) {
        const r = curEl.getBoundingClientRect();
        if (r.bottom > box.top && r.top < box.bottom) return;
      }
      if (sc.scrollTop < 40) {
        anchorRef.current.want = range.start;
        return;
      }
      const line = box.top + sc.clientHeight * READ_LINE;
      for (const el of pg.querySelectorAll<HTMLElement>("[data-i]")) {
        if (el.getBoundingClientRect().bottom > line) {
          anchorRef.current.want = Number(el.dataset.i);
          return;
        }
      }
    }, 350);
  };

  // ---------- expressions enregistrées ----------
  const phraseIndex = useMemo(() => {
    const byFirst = new Map<string, { words: string[]; status: number; key: string }[]>();
    for (const t of Object.values(terms)) {
      if (!t.term.includes(" ") || t.status === 5) continue;
      const words = t.term.split(" ");
      const list = byFirst.get(words[0]) ?? [];
      list.push({ words, status: t.status, key: t.term });
      byFirst.set(words[0], list);
    }
    return byFirst;
  }, [terms]);

  const phraseCover = useMemo(() => {
    // jeton -> { statut, bornes } pour la page courante
    const cover = new Map<number, { status: number; a: number; b: number; key: string }>();
    if (!phraseIndex.size) return cover;
    const wordIdx: number[] = [];
    for (let i = renderStart; i < renderEnd; i++) if (tokens[i].w) wordIdx.push(i);
    for (let w = 0; w < wordIdx.length; w++) {
      const cands = phraseIndex.get(tokens[wordIdx[w]].k);
      if (!cands) continue;
      for (const c of cands) {
        if (w + c.words.length > wordIdx.length) continue;
        let ok = true;
        for (let j = 1; j < c.words.length; j++) {
          if (tokens[wordIdx[w + j]].k !== c.words[j]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          const a = wordIdx[w];
          const b = wordIdx[w + c.words.length - 1];
          for (let i = a; i <= b; i++) cover.set(i, { status: c.status, a, b, key: c.key });
        }
      }
    }
    return cover;
  }, [phraseIndex, tokens, renderStart, renderEnd]);

  // ---------- sélection ----------
  const selection: Selection | null = useMemo(() => {
    if (!range || !lesson) return null;
    const { a, b } = range;
    const { sentenceStart: sentStart, sentenceEnd: sentEnd, sentence } = selectionContext(lesson.text, tokens, a, b);
    const selStart = tokens[a].s;
    const selEnd = tokens[b].e;
    const clean = (s: string) => s.replace(/\s+/g, " ");
    const words = [];
    for (let i = a; i <= b; i++) if (tokens[i].w) words.push(tokens[i].k);
    const isPhrase = words.length > 1;
    const ph = !isPhrase ? phraseCover.get(a) : null;
    const phSurface = ph ? clean(lesson.text.slice(tokens[ph.a].s, tokens[ph.b].e)) : "";
    return {
      surface: clean(lesson.text.slice(selStart, selEnd)),
      key: words.join(" "),
      sentence,
      before: clean(lesson.text.slice(sentStart, selStart)).trimStart(),
      after: clean(lesson.text.slice(selEnd, sentEnd)).trimEnd(),
      isPhrase,
      words: words.length,
      tokenIndex: a,
      phrase: ph ? { key: ph.key, a: ph.a, b: ph.b, surface: phSurface, translation: terms[ph.key]?.translation ?? "" } : null,
    };
  }, [range, tokens, lesson, phraseCover, terms]);

  const setStatus = useCallback(
    (key: string, status: number, extra?: Partial<Term>, glow = true) => {
      if (!lesson || !key) return;
      const wasKnown = termsRef.current[key]?.status === 4;
      setTerms((prev) => {
        const next = { ...prev };
        if (status === 0) delete next[key];
        else
          next[key] = {
            term: key,
            status: status as Term["status"],
            translation: extra?.translation ?? prev[key]?.translation ?? "",
            note: extra?.note ?? prev[key]?.note ?? "",
            lemma: prev[key]?.lemma ?? "",
            context: prev[key]?.context ?? extra?.context ?? "",
            updated_at: Date.now() / 1000,
          };
        return next;
      });
      if (status === 4 && glow) {
        setGlowKeys(new Set([key]));
        window.setTimeout(() => setGlowKeys(new Set()), 1000);
      }
      void saveReaderTerm({ lang: lesson.lang, term: key, status, translation: extra?.translation, note: extra?.note, context: extra?.context })
        .then(() => (status === 4 || status === 0 || wasKnown ? refreshKnown() : undefined))
        .catch((e) => toast(errorText(e), "error"));
    },
    [lesson, refreshKnown, setTerms, toast],
  );

  const hearTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(hearTimer.current), []);

  /**
   * Le mot touché ou le passage surligné se fait entendre, seulement quand la
   * leçon est en pause (jamais par-dessus l'audio). `delay` : au clavier, on
   * attend que la flèche s'arrête sur un mot plutôt que d'en dire chaque étape.
   */
  const hear = useCallback(
    (a: number, b: number, delay = 0) => {
      window.clearTimeout(hearTimer.current);
      if (!lesson || settings.auto_pronounce === "0") return;
      const say = () => {
        const r = rangeRef.current;
        // sélection fermée ou changée entre-temps, ou leçon relancée : rien à dire
        if (delay && (r?.a !== a || r?.b !== b)) return;
        if (playerRef.current?.isPlaying()) return;
        const text = lesson.text.slice(tokens[a].s, tokens[b].e).replace(/\s+/g, " ").trim();
        if (text) void pronounce(text, lesson.lang, settings[`voice_${lesson.lang}`], true);
      };
      if (delay) hearTimer.current = window.setTimeout(say, delay);
      else say();
    },
    [lesson, tokens, settings],
  );

  const [encounter, setEncounter] = useState<{ lesson: number; index: number; count: number }>();
  const lastInspection = useRef(0);
  const select = useCallback(
    (a: number, b: number, sound: number | false = 0, clickedStatus?: 1 | 4, record = true) => {
      if (a > b) [a, b] = [b, a];
      // retire la ponctuation aux extrémités
      while (a < b && !tokens[a].w) a++;
      while (b > a && !tokens[b].w) b--;
      if (!tokens[a]?.w) return;
      setRange({ a, b });
      const request = ++lastInspection.current;
      if (record && lesson && a === b) {
        void api().recordWordEncounter(lesson.id, lesson.lang, tokens[a].k, tokens[a].s).then(count => {
          if (request === lastInspection.current) setEncounter({ lesson: lesson.id, index: a, count });
        }).catch(() => {});
      }
      if (sound !== false) hear(a, b, sound);
      if (a === b) {
        const k = tokens[a].k;
        if (termsRef.current[k]) {
          if (clickedStatus !== undefined) setStatus(k, clickedStatus, undefined, false);
        } else {
          session.current.lingqs++;
          const [sa, sb] = sentenceBounds(tokens, a);
          const ctx = lesson ? lesson.text.slice(tokens[sa].s, tokens[sb - 1].e).replace(/\s+/g, " ").trim() : "";
          setStatus(k, 1, { context: ctx });
        }
      }
    },
    [tokens, setRange, setStatus, lesson, hear],
  );

  const { answerFor: hoverAnswerFor, clear: clearHover, move: moveHover } = hover;
  const previewWord = useCallback((index: number) => {
    const token = tokens[index];
    if (!token?.w || lesson?.id !== lessonId || !lesson) return;
    const { sentence, offset } = selectionContext(lesson.text, tokens, index, index);
    const word = token.t.replace(/\s+/g, " ");
    const localOnly = translationEngine === "chatgpt";
    const options = { localOnly, batchOffset: localOnly ? offset : undefined, shortGloss: true };
    const retained = keepHoverTranslations && retainedHover[token.s]?.word === token.t
      ? retainedHover[token.s].translation : undefined;
    moveHover({
      index, word, saved: termsRef.current[token.k]?.translation,
      prepared: translations.answers[pageWordKey(word, sentence, offset)]
        ?? (retained ? { translation: retained, note: "", cached: true } : undefined),
      cached: async () => await readPreloadedWord(lang, word, sentence, options.batchOffset)
        ?? (localOnly ? undefined : await api().aiWord(lang, word, sentence, () => {}, true, { cachedOnly: true, shortGloss: true })),
      dictionary: async () => {
        const dict = await api().dictLookup(lang, word, sentence.slice(offset + word.length).trim());
        return dict.breakdown ? undefined : dict.entries[0]?.glosses.find(Boolean);
      },
      translate: () => requestWordPreload(lang, word, sentence, options),
      onReveal: keepHoverTranslations ? (meaning) => {
        if (hoverWordEligible(termsRef.current[token.k]?.status ?? 0)) retainHover(token, meaning);
      } : undefined,
    });
  }, [lang, lesson, lessonId, moveHover, tokens, translationEngine, translations.answers, keepHoverTranslations, retainedHover, retainHover]);

  const lookupWord = useCallback((index: number, sound: number | false = 0, fromPointer = false) => {
    const token = tokens[index];
    const status = token && (termsRef.current[token.k]?.status ?? 0);
    if (clickKnownCycle && fromPointer && token?.w && status !== undefined) {
      clearHover();
      const hasPin = inline.pins[token.s]?.word === token.t && !!inline.pins[token.s].translation;
      const action = resolveClickKnownCycle(status, hasPin, lessonPromotedKnown.current.has(token.k));
      if (action.markPromoted) lessonPromotedKnown.current.add(token.k);
      if (action.inline === "show") showInlineTranslation(index, action.nextStatus === 1);
      else if (action.inline === "hide") void inline.hide(token);
      select(index, index, sound, action.nextStatus);
      autoSaveClip.current(index);
      return;
    }
    const next = hoverEnabled && fromPointer && status !== undefined ? hoverClickStatus(status) : undefined;
    if (next === undefined) {
      clearHover();
      toggleInlineTranslation(index);
    }
    select(index, index, sound, next);
    if (next !== undefined) {
      if (next === 1) previewWord(index);
      clickedHover.current = { index, answer: hoverAnswerFor(index) };
    }
    autoSaveClip.current(index);
  }, [select, showInlineTranslation, toggleInlineTranslation, inline, hoverAnswerFor, clearHover, clickKnownCycle, hoverEnabled, previewWord, tokens]);

  useEffect(() => {
    if (!range) setSentenceTutorOpen(false);
  }, [range]);

  const tutorSentenceRange = useMemo<[number, number] | null>(() => {
    if (!sentenceTutorOpen || !range || !tokens.length) return null;
    return sentenceBounds(tokens, range.a);
  }, [sentenceTutorOpen, range, tokens]);

  const selectChunkInSentence = useCallback((chunkText: string) => {
    if (!lesson || !range || !tokens.length) return;
    const normalizeChunk = (text: string) => text.trim().replace(/^\p{P}+|\p{P}+$/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
    const needle = normalizeChunk(chunkText);
    if (!needle) return;
    const [sa, sb] = sentenceBounds(tokens, range.a);
    const wordIdxs: number[] = [];
    for (let i = sa; i < sb; i++) if (tokens[i]?.w) wordIdxs.push(i);
    for (let startIdx = 0; startIdx < wordIdxs.length; startIdx++) {
      const a = wordIdxs[startIdx];
      for (let endIdx = startIdx; endIdx < wordIdxs.length; endIdx++) {
        const b = wordIdxs[endIdx];
        const span = normalizeChunk(lesson.text.slice(tokens[a].s, tokens[b].e));
        if (span === needle) {
          select(a, b);
          return;
        }
        if (span.length > needle.length + 2) break;
      }
    }
  }, [lesson, range, tokens, select]);

  const onTranslation = useCallback(
    (key: string, translation: string, note: string, sentence: string, automatic = false) => {
      if (!lesson) return;
      const term = termsRef.current[key];
      if (!automatic) {
        setStatus(key, term?.status ?? 1, { translation, note, context: sentence });
      } else if (term && !term.translation && translation) {
        setTerms((prev) => ({ ...prev, [key]: { ...term, translation, note, context: term.context || sentence } }));
        void saveReaderTerm({ lang: lesson.lang, term: key, translation, note, context: sentence })
          .catch((e) => toast(errorText(e), "error"));
      }
    },
    [lesson, setStatus, setTerms, toast],
  );

  // ---------- souris : clic et glisser pour les expressions ----------
  const idxFromEvent = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest("[data-i]") as HTMLElement | null;
    return el ? Number(el.dataset.i) : -1;
  };
  const onWordHover = (event: React.PointerEvent) => {
    if (!hoverEnabled || lookOpen || event.pointerType !== "mouse" || event.buttons || drag.current ||
        event.altKey || event.shiftKey || event.metaKey || event.ctrlKey || lesson?.id !== lessonId || !lesson) return;
    const index = idxFromEvent(event);
    if (!hover.canMove(index)) return;
    const token = tokens[index];
    if (!token?.w || !hoverWordEligible(termsRef.current[token.k]?.status ?? 0)) {
      clearHover();
      return;
    }
    previewWord(index);
  };
  const onWordContextMenu = (e: React.MouseEvent) => {
    const token = tokens[idxFromEvent(e)];
    if (!token?.w) return;
    e.preventDefault();
    clearHover();
    const status = statusOf(token.k);
    if (status === 4) setStatus(token.k, 1);
    else if (status >= 1 && status <= 3) {
      lessonPromotedKnown.current.add(token.k);
      if (clickKnownCycle) void inline.hide(token);
      setStatus(token.k, 4);
    }
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.ctrlKey && !isWindows)) return;
    const i = idxFromEvent(e);
    if (i < 0) return;
    if (e.altKey) {
      playerRef.current?.playFrom(i);
      return;
    }
    if (e.shiftKey && range) {
      select(Math.min(range.a, i), Math.max(range.b, i));
      return;
    }
    if (hover.canMove(i)) clearHover();
    drag.current = { start: i, moved: false };
    setRange({ a: i, b: i });
  };
  const onPointerOver = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const i = idxFromEvent(e);
    if (i < 0) return;
    if (i !== drag.current.start) {
      drag.current.moved = true;
      clearHover();
    }
    const a = Math.min(drag.current.start, i);
    const b = Math.max(drag.current.start, i);
    setRange({ a, b });
  };
  // toucher le vide (marges, entre deux lignes, titre) éteint la sélection, comme Échap
  const onVoidDown = (e: React.PointerEvent<HTMLElement>) => {
    // Grabbing the scrollbar thumb immediately yields scroll ownership to the user.
    if (e.target === e.currentTarget && e.nativeEvent.offsetX >= e.currentTarget.clientWidth) {
      beginUserBrowse();
      return;
    }
    if (e.button !== 0 || e.shiftKey || (!rangeRef.current && studyFocusRef.current === null) || lookOpen) return;
    // un mot, un bouton ou un champ gardent leur rôle
    if ((e.target as HTMLElement).closest("[data-i], button, a, input, textarea, select, [role='button']")) return;
    setRange(null);
  };
  useEffect(() => {
    // le toucher interrompu (défilement de la page) n'est pas une sélection
    const cancel = () => { drag.current = null; clearHover(); };
    window.addEventListener("pointercancel", cancel);
    return () => window.removeEventListener("pointercancel", cancel);
  }, [clearHover]);
  useEffect(() => {
    const up = (event: PointerEvent) => {
      if (!drag.current) return;
      const d = drag.current;
      drag.current = null;
      const r = rangeRef.current;
      if (r && d.moved) select(r.a, r.b);
      else if (r) {
        const word = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-i]") : null;
        lookupWord(r.a, 0, event.pointerType === "mouse" && !!word &&
          pageRef.current?.contains(word) && Number(word.dataset.i) === r.a);
      }
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, [select, lookupWord]);

  // ---------- pages ----------
  // la page enregistrée reste celle des pages de 230 mots, quelle que soit la mise en page
  // (la bibliothèque en tire l'avancement) ; la reprise exacte passe par le mot atteint
  const savePage = useCallback(
    (p: number) => {
      const r = pages[p];
      if (lesson && r) void api().lessonUpdate(lesson.id, { page: pageOfToken(basePages, r.start) });
    },
    [lesson, pages, basePages],
  );

  // dans un livre, la page qui suit la dernière est le début du chapitre suivant
  const nextChapter = pl && isBook(pl) && lesson ? pl.lessons[pl.lessons.indexOf(lesson.id) + 1] : undefined;
  const goPage = useCallback(
    (p: number) => {
      if (lesson && nextChapter && p === pages.length) {
        logRead(creditPage(pageNow.current, false));
        openLesson(nextChapter, { playlist: pl!.id });
        return;
      }
      if (!lesson || p < 0 || p >= pages.length || p === pageNow.current) return;
      // en avançant, la page qu'on quitte est lue
      if (p > pageNow.current) logRead(creditPage(pageNow.current, false));
      setTurn(p >= pageNow.current ? 1 : -1);
      setPage(p);
      setRange(null);
      setTimelineScroll(undefined);
      const playingAt = cursorNow.current;
      if (playingAt >= 0 || lesson.media_path) setFollowMode("browsing");
      window.clearTimeout(scrollTimer.current);
      if (virtualScroll) {
        jumpToScrollToken(pages[p].start, 16);
      } else {
        const sc = scrollRef.current;
        const word = !paged ? pageRef.current?.querySelector<HTMLElement>(`[data-i="${anchorWord(tokens, pages[p].start)}"]`) : null;
        const top = sc && word ? sc.scrollTop + word.getBoundingClientRect().top - sc.getBoundingClientRect().top : 0;
        if (sc) setScrollTopProgrammatic(sc, top);
      }
      anchorRef.current.want = pages[p].start;
      keepTok.current = pages[p].start;
      savePage(p);
    },
    [lesson, pages, tokens, paged, virtualScroll, jumpToScrollToken, logRead, creditPage, savePage, nextChapter, openLesson, pl, setFollowMode, setScrollTopProgrammatic],
  );

  const onPlayerPage = useCallback(
    (p: number) => {
      if (followModeRef.current === "browsing") return;
      // la lecture passe à la page suivante : celle qu'elle quitte est lue
      if (paged && p === pageNow.current + 1) logRead(creditPage(pageNow.current, false));
      setTurn(p >= pageNow.current ? 1 : -1);
      setPage(p);
      setRange(null);
      if (pages[p]) keepTok.current = pages[p].start;
      savePage(p);
    },
    [pages, paged, logRead, creditPage, savePage],
  );

  // Trackpad and mouse wheel: scroll within the page, then turn at its edges.
  const swipe = useRef({ x: 0, y: 0, lock: false, timer: 0 });
  useEffect(() => {
    const gesture = swipe.current;
    return () => {
      window.clearTimeout(gesture.timer);
      swipe.current = { x: 0, y: 0, lock: false, timer: 0 };
    };
  }, [lessonId, paged, chunkMode]);

  const onSwipe = (e: React.WheelEvent) => {
    if (e.ctrlKey || !e.deltaX && !e.deltaY) return;
    const gesture = swipe.current;
    // Ignore momentum until the current gesture ends.
    window.clearTimeout(gesture.timer);
    gesture.timer = window.setTimeout(() => {
      gesture.x = 0;
      gesture.y = 0;
      gesture.lock = false;
    }, 240);
    if (gesture.lock) return;

    const scroller = scrollRef.current;
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? (scroller?.clientHeight || e.currentTarget.clientHeight) : 1;
    const x = e.deltaX * scale;
    const y = e.deltaY * scale;
    // With audio playing, vertical trackpad momentum belongs to the current page.
    if (mediaPlaying && followModeRef.current === "browsing" && Math.abs(y) >= Math.abs(x)) {
      gesture.lock = true;
      return;
    }
    if (scroller && Math.abs(y) >= Math.abs(x) && (y < 0
      ? scroller.scrollTop > 1
      : scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1)) {
      gesture.x = gesture.y = 0;
      gesture.lock = true;
      return;
    }
    gesture.x += x;
    gesture.y += y;
    const step = wheelPageStep(gesture.x, gesture.y, !!langInfo(lang).rtl, scroller);
    if (!step) return;
    gesture.lock = true;
    goPage(pageNow.current + step);
  };

  // iPhone et iPad : un balayage du doigt tourne la page ; un appui long sur un mot puis
  // le doigt qui glisse sélectionne une expression (le doigt ne survole pas les mots
  // comme la souris : le mot sous le doigt se lit à sa position)
  const touch = useRef<{ x: number; y: number; mode: "" | "swipe" | "select" | "none"; timer: number; before: Range | null; start: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1 || lookOpen) {
      touch.current = null;
      return;
    }
    const p = e.touches[0];
    const el = (e.target as HTMLElement).closest("[data-i]") as HTMLElement | null;
    const st = { x: p.clientX, y: p.clientY, mode: "" as const, timer: 0, before: rangeRef.current, start: el ? Number(el.dataset.i) : -1 };
    touch.current = st;
    if (st.start >= 0)
      st.timer = window.setTimeout(() => {
        if (touch.current !== st || st.mode !== "") return;
        (st as { mode: string }).mode = "select";
        // le geste est désormais une sélection, validée à la fin du toucher (pas au relâcher du pointeur)
        drag.current = null;
        void api().haptic(0);
      }, 380);
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const st = touch.current;
    if (!st) return;
    const p = e.touches[0];
    const dx = p.clientX - st.x;
    const dy = p.clientY - st.y;
    if (st.mode === "select") {
      const el = document.elementFromPoint(p.clientX, p.clientY)?.closest("[data-i]") as HTMLElement | null;
      if (!el) return;
      const i = Number(el.dataset.i);
      setRange({ a: Math.min(st.start, i), b: Math.max(st.start, i) });
      return;
    }
    if (st.mode === "" && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      window.clearTimeout(st.timer);
      st.mode = Math.abs(dx) > Math.abs(dy) * 1.2 ? "swipe" : "none";
      // un balayage n'est pas un toucher de mot : la sélection d'avant revient
      if (st.mode === "swipe" && drag.current) {
        drag.current = null;
        setRange(st.before);
      }
    }
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const st = touch.current;
    touch.current = null;
    if (!st) return;
    window.clearTimeout(st.timer);
    if (st.mode === "select") {
      const r = rangeRef.current;
      if (r) select(r.a, r.b);
      return;
    }
    if (!paged || st.mode !== "swipe") return;
    const dx = e.changedTouches[0].clientX - st.x;
    if (Math.abs(dx) < 40) return;
    // vers la gauche pour avancer (vers la droite en arabe), comme dans Livres
    goPage(pageNow.current + ((dx < 0) !== !!langInfo(lang).rtl ? 1 : -1));
  };
  const touchProps = isMobile ? { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: () => (touch.current = null) } : {};

  const findNext = async () => {
    if (!lesson) return null;
    // dans une playlist, la suivante est la sienne (la première, en boucle) ; sinon, celle de la collection
    if (pl) {
      const n = nextIn(pl, lesson.id);
      return n && n !== lesson.id ? n : null;
    }
    const all = await api().lessonsList(lesson.lang);
    const same = all.filter((l) => l.collection && l.collection === lesson.collection).sort((a, b) => a.created_at - b.created_at || a.id - b.id);
    const idx = same.findIndex((l) => l.id === lesson.id);
    return idx >= 0 && idx < same.length - 1 ? same[idx + 1].id : null;
  };

  const finishPage = async () => {
    if (!lesson || finishBusy.current) return;
    const sc = scrollRef.current;
    const source = pageRef.current;
    if (!paged && (!sc || !source)) return;
    const start = paged ? pr.start : scrollCommitted.current;
    const end = paged ? pr.end : scrollReadEnd(sc!, source!, tokens.length);
    if (!paged && end <= start && end < tokens.length) return;
    finishBusy.current = true;
    const marks = settings.finish_marks_known !== "0";
    const keys = new Set<string>();
    const fresh: number[] = [];
    for (let index = start; index < end; index++) {
      const token = tokens[index];
      if (!token?.w) continue;
      if (statusOf(token.k) === 0) keys.add(token.k);
      if (!readToks.current[index]) fresh.push(index);
    }
    let added = 0;
    const words = fresh.length;
    for (const index of fresh) readToks.current[index] = 1;
    try {
      if (marks && keys.size) {
        if (paged) {
          setIllum(true);
          await sleep(525);
        }
        added = await api().termsMarkKnown(lesson.lang, [...keys], words);
        setTerms((prev) => {
          const next = { ...prev };
          for (const k of keys) if (!next[k]) next[k] = { term: k, status: 4, translation: "", note: "", lemma: "", context: "", updated_at: Date.now() / 1000 };
          return next;
        });
        setIllum(false);
      } else if (words) {
        await api().activityAdd(lesson.lang, words, 0);
      }
    } catch (e) {
      for (const index of fresh) readToks.current[index] = 0;
      finishBusy.current = false;
      setIllum(false);
      toast(errorText(e), "error");
      return;
    }
    session.current.read += words;
    session.current.known += added;
    void refreshKnown();
    try {
      if (!paged) scrollCommitted.current = Math.max(scrollCommitted.current, end);
      if (paged ? page < pages.length - 1 : end < tokens.length) {
        if (paged) goPage(page + 1);
        if (added) toast(t(`${added} mot${added > 1 ? "s" : ""} rejoigne${added > 1 ? "nt" : ""} vos mots connus`, `${count(added, "", "", "word joins", "words join")} your known words`), "light");
      } else {
        playerRef.current?.stop();
        // leçon terminée : la prochaine lecture repart du début
        const forgotten = playerRef.current?.forget();
        anchorRef.current = { id: lesson.id, want: 0, saved: 0 };
        await forgotten;
        await api().lessonUpdate(lesson.id, { completed: true, page: 0, position: 0, anchor: 0 });
        bump();
        // le temps de la séance compte tout de suite (objectif du jour, série)
        await clock.flush();
        const next = await findNext();
        setComplete({ ...session.current, secs: clock.session(), next });
      }
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      finishBusy.current = false;
    }
  };

  // ---------- dernière page atteinte : la leçon est lue, même sans « Terminer la leçon » ----------
  // Feuilleter n'est pas lire : la dernière page compte quand elle est restée affichée le temps
  // de compter ses mots (comme une page qu'on quitte en avançant). Les mots nouveaux ne changent
  // pas de statut et la reprise reste sur cette page : seul le bouton fait les deux.
  const doneRef = useRef(false);
  useEffect(() => {
    doneRef.current = !!data?.lesson.completed;
  }, [data]);
  const onLastPage = !!lesson && tokens.length > 0 && page === pages.length - 1;
  useEffect(() => {
    if (!paged || !lesson || !onLastPage || complete || doneRef.current) return;
    const r = pages[page];
    const wait = Math.min(15, (r?.words ?? 0) / 4) * 1000 - (performance.now() - pageShownAt.current);
    const timer = window.setTimeout(
      () => {
        doneRef.current = true;
        logRead(creditPage(page, false));
        api()
          .lessonUpdate(lesson.id, { completed: true })
          .then(bump)
          .catch(() => {
            doneRef.current = false;
          });
      },
      Math.max(0, wait) + 50,
    );
    return () => window.clearTimeout(timer);
  }, [paged, lesson, onLastPage, page, pages, complete, logRead, creditPage, bump]);

  // ---------- panneau du mot : à droite, ou flottant au-dessus du mot ----------
  // « Auto » : il flotte quand le lecteur est trop étroit pour le garder à droite sans serrer
  // le texte (écran de 13 pouces avec la barre latérale). Jamais en plein écran vidéo ni
  // pendant la visite guidée, qui l'éclaire à droite.
  const need = roomForSidePanel(look.width);
  const [narrow, setNarrow] = useState(() => window.innerWidth < need);
  useLayoutEffect(() => {
    const el = rootRef.current;
    const col = colRef.current;
    if (!el) return;
    const check = () => {
      setNarrow(el.clientWidth < need);
      const colW = col ? col.clientWidth : el.clientWidth;
      // Require >= 260px clear gutter on each side of the centered prose column before docking Contents inline.
      setCompactContents(colW < look.width + 520);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (col && col !== el) ro.observe(col);
    return () => ro.disconnect();
  }, [data, need, look.width]);
  const [lanternSentenceOpen, setLanternSentenceOpen] = useState(false);
  const [lanternPins, setLanternPins] = useState<Record<number, { word: string; translation: string; revealedAt: number }>>({});
  const [lanternHiddenPins, setLanternHiddenPins] = useState<ReadonlySet<number>>(() => new Set());
  const lanternSeqRef = useRef(0);
  const [ahead] = useState(() => new LanternAhead());
  const [lanternAheadTick, setLanternAheadTick] = useState(0);
  const retainLantern = useCallback((token: Token, translation: string) => {
    const clean = translation.trim();
    if (!clean) return;
    const now = Math.max(Date.now(), lanternSeqRef.current + 1);
    lanternSeqRef.current = now;
    setLanternPins((prev) => {
      const existing = prev[token.s];
      if (existing?.word === token.t && existing.translation === clean) return prev;
      const next = { ...prev, [token.s]: { word: token.t, translation: clean, revealedAt: now } };
      const keys = Object.keys(next);
      if (keys.length > 180) {
        let oldestKey = -1;
        let oldestTime = Infinity;
        for (const k of keys) {
          const n = Number(k);
          if (n !== token.s && next[n].revealedAt < oldestTime) {
            oldestTime = next[n].revealedAt;
            oldestKey = n;
          }
        }
        if (oldestKey >= 0) delete next[oldestKey];
      }
      return next;
    });
    setLanternHiddenPins((prev) => {
      if (!prev.has(token.s)) return prev;
      const next = new Set(prev);
      next.delete(token.s);
      return next;
    });
  }, []);
  useLayoutEffect(() => {
    setLanternSentenceOpen(false);
    setLanternPins({});
    setLanternHiddenPins(new Set());
    return () => ahead.reset();
  }, [ahead, lanternScope, lanternTranslate, tokens]);

  useEffect(() => {
    if (!lanternTranslate || !mediaPlaying || translationEngine !== "chatgpt" || !lesson || lesson.id !== lessonId ||
        !ahead.needs(cursor, tokens.length)) return;
    const end = Math.min(tokens.length, cursor + 360);
    const firstOccurrence = new Map<string, number>();
    const targets = collectPreloadTargets(lesson.text, tokens, cursor, end, termsRef.current, true, ahead.cache, false,
      (i, key) => { if (!firstOccurrence.has(key)) firstOccurrence.set(key, i); });
    const batch = [...targets.entries()];
    // Never mark the unsent tail of a dense passage as already covered.
    const covered = batch.length > 120 ? firstOccurrence.get(batch[120][0]) ?? end : end;
    const entries = batch.slice(0, 120);
    void ahead.load(cursor, covered, entries.map(([key]) => key),
      () => api().preloadWordBatch(lang, entries.map(([, target]) => target)))
      .then(updated => { if (updated) setLanternAheadTick(n => n + 1); });
  }, [ahead, lanternScope, lanternTranslate, mediaPlaying, translationEngine, lesson, lessonId, cursor, tokens, lang, lanternAheadTick]);

  // Automatically translate New & Learning words as the lantern moves over them (0ms sync hits first).
  const lanternInspect = lanternSync.inspect;
  useEffect(() => {
    if (!lanternTranslate || cursor < 0 || !lesson || lesson.id !== lessonId) return;
    const token = tokens[cursor];
    if (!token?.w) return;
    const status = termsRef.current[token.k]?.status ?? 0;
    if (!lanternWordEligible(status)) return;
    if (mediaPlaying && rangeRef.current) setRange(null);
    const { sentence, offset } = selectionContext(lesson.text, tokens, cursor, cursor);
    const word = token.t.replace(/\s+/g, " ");
    const localOnly = translationEngine === "chatgpt";
    const options = { localOnly, batchOffset: localOnly ? offset : undefined, shortGloss: true };
    const saved = termsRef.current[token.k]?.translation;
    const pKey = pageWordKey(word, sentence, offset);
    const prepared = translations.answers[pKey]?.translation || ahead.cache.get(pKey);
    const zhAnn = lang === "zh" ? annotations[token.t] : undefined;
    const readingObj = lang === "zh" ? review.readings[cursor] : undefined;
    const reading = readingObj
      ? formatReadingText(readingObj, pinyinSyllableDots)
      : zhAnn?.pinyin;
    lanternInspect({
      index: cursor,
      key: token.k,
      word,
      sentence,
      reading: reading && reading !== word ? reading : undefined,
      immediateMeaning: prepared,
      savedMeaning: saved,
      fallbackMeaning: zhAnn?.gloss ? shortChineseGloss(zhAnn.gloss) : undefined,
      cached: async () =>
        (await readPreloadedWord(lang, word, sentence, offset))
        ?? (await readPreloadedWord(lang, word, sentence, undefined))
        ?? (localOnly ? undefined : await api().aiWord(lang, word, sentence, () => {}, true, { cachedOnly: true, shortGloss: true })),
      dictionary: async () => {
        const dict = await api().dictLookup(lang, word, sentence.slice(offset + word.length).trim());
        const raw = dict.breakdown ? undefined : dict.entries[0]?.glosses.find(Boolean);
        return raw ? (lang === "zh" ? shortChineseGloss(raw) : raw.replace(/\([^)]*\)|\[[^\]]*\]/g, "").split(/[;\n]/)[0].trim()) : undefined;
      },
      translate: () => requestWordPreload(lang, word, sentence, options),
      onReveal: (meaning) => retainLantern(token, meaning),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ahead, lanternScope, lanternTranslate, cursor, lesson, lessonId, tokens, lang, translationEngine, translations.answers, lanternAheadTick, annotations, review.version, pinyinSyllableDots, mediaPlaying, lanternInspect, retainLantern, setRange]);

  const wanted = panelMode(settings.word_panel);
  const floating = (wanted === "float" || (wanted === "auto" && (narrow || aside === "word"))) && !cinema && tour === null && !(lanternTranslate && !narrow);
  // le panneau revient à droite : son contenu attend qu'il ait fini de s'ouvrir
  const dockFade = useRef(false);
  useEffect(() => {
    dockFade.current = floating;
  }, [floating]);
  /** ⌃⌘I (Ctrl+I) : à droite ou flottant ; deux fois de suite, on revient au choix automatique. */
  const togglePanel = () => {
    if (cinema) return;
    const next = floating ? "side" : "float";
    void setSetting("word_panel", next);
  };

  // ---------- clavier ----------
  const phraseRange = (i: number) => {
    if (!tokens[i]?.w) return null;
    const phrasePage = basePages[pageOfToken(basePages, i)] ?? pr;
    const pageTextStart = tokens[phrasePage.start]?.s ?? 0;
    const at = tokens[i].s - pageTextStart;
    const phraseChunks = breakdown.get(segmentText(phrasePage));
    const chunk = phraseChunks?.find(({ start, end }) => start <= at && at < end);
    if (chunk) {
      let first = i;
      let last = i + 1;
      while (first > phrasePage.start && tokens[first - 1].e > chunk.start + pageTextStart) first--;
      while (last < phrasePage.end && tokens[last].s < chunk.end + pageTextStart) last++;
      return [first, last] as const;
    }
    const [first, last] = sentenceBounds(tokens, i);
    return chunksOf(tokens, first, last).find(([a, b]) => a <= i && i < b) ?? null;
  };
  const replayCurrentPhrase = () => {
    const player = playerRef.current;
    const selected = rangeRef.current;
    const i = !player?.isPlaying() && selected ? selected.a : cursor >= 0 ? cursor :
      tokens.findIndex((token, index) => index >= pr.start && token.w);
    const bounds = phraseRange(i);
    const clip = bounds && player?.phraseTime(...bounds);
    if (clip) player?.replayPhrase(clip.start, clip.end);
    else toast(t("Aucun audio minuté ici.", "No timed audio here."));
  };
  const toggleShadowSentence = () => {
    const player = playerRef.current;
    const selected = rangeRef.current;
    const i = !player?.isPlaying() && selected ? selected.a : cursor >= 0 ? cursor :
      tokens.findIndex((token, index) => index >= pr.start && token.w);
    const bounds = i >= 0 ? sentenceBounds(tokens, i) : null;
    const clip = bounds && player?.phraseTime(bounds[0], bounds[1], true);
    if (clip) {
      const started = player?.toggleShadowLoop(clip.start, clip.end);
      toast(started ? t("Boucle de phrase activée (Maj+R pour arrêter)", "Sentence shadow loop on (Shift+R to stop)") : t("Boucle arrêtée", "Shadow loop off"), "light");
    } else {
      toast(t("Aucun audio minuté ici.", "No timed audio here."));
    }
  };
  const navigateStudyWords = (key: "w" | "a" | "s" | "d") => {
    if (lesson?.id !== lessonId) return;
    const selection = rangeRef.current;
    const selected = selection && selection.a === selection.b ? selection.a : undefined;
    const focused = studyStartAtViewport.current ? undefined : studyFocusRef.current ?? selected;

    if (key === "s" || key === "w") {
      if (focused === undefined || !tokens[focused]?.w) return;
      if (key === "s") {
        setAside("word");
        lookupWord(focused);
      } else if (termsRef.current[tokens[focused].k]?.status !== 4) {
        setStatus(tokens[focused].k, 4);
      }
      return;
    }

    const source = pageRef.current;
    const scroller = scrollRef.current;
    if (!source || !scroller || (paged && source.dataset.readerPage !== String(page))) return;
    const previous = key === "a";
    const above = focused === undefined
      ? wordAbove(source.querySelectorAll<HTMLElement>("[data-i]"), scroller.getBoundingClientRect().top)
      : undefined;
    const anchor = focused ?? (above === undefined ? (previous ? (paged ? pr.start : 0) : undefined)
      : previous ? above + 1 : above);
    const index = nextStudyWord(tokens, termsRef.current, paged && !previous ? pr.start : 0,
      paged ? pr.end : tokens.length, anchor, previous ? -1 : 1);
    if (index === undefined) return;

    window.clearTimeout(hearTimer.current);
    if (paged && index < pr.start) goPage(pageOfToken(pages, index));
    else setRange(null);
    studyStartAtViewport.current = false;
    pendingStudyScroll.current = index;
    setStudyFocus(index);
  };

  useLayoutEffect(() => {
    const index = pendingStudyScroll.current;
    const source = pageRef.current;
    const scroller = scrollRef.current;
    if (index === null || !source || !scroller || (paged && source.dataset.readerPage !== String(page))) return;
    const word = source.querySelector<HTMLElement>(`[data-i="${index}"]`)?.getBoundingClientRect();
    if (!word) return;
    pendingStudyScroll.current = null;
    const viewport = scroller.getBoundingClientRect();
    if (word.top >= viewport.top && word.bottom <= viewport.bottom) return;
    setFollowMode("browsing");
    const delta = word.top < viewport.top ? word.top - viewport.top - 12 : word.bottom - viewport.bottom + 12;
    setScrollTopProgrammatic(scroller, scroller.scrollTop + delta);
    keepTok.current = index;
    anchorRef.current.want = index;
    if (!paged) setPage(pageOfToken(pages, index));
  }, [studyFocus, page, paged, pages, relayout, setFollowMode, setScrollTopProgrammatic]);

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFindOpen(true);
        window.setTimeout(() => findInputRef.current?.focus(), 0);
        return;
      }
      if (e.defaultPrevented || t.closest('input, textarea, select, [contenteditable], [data-page-ai], [aria-modal="true"]') || e.metaKey || e.ctrlKey) return;
      if (e.key !== "Escape" && t.closest(".word-related-entry")) return;
      if ((e.key === " " || e.key === "Enter") &&
          t.closest(".player-page-controls button, .leaf-arrow, .wp-pane button, .wp-pane summary, .aside-tabs button, .reader-timeline button, .reader-timeline summary, .timeline-margin-marker")) return;
      if (useApp.getState().importOpen || useMenu.getState().shortcuts || simplify || pageQuiz || complete || lookOpen || adding) return;
      if ((e.key === "F8" || e.key === "MediaPlayPause") && !e.altKey && lesson?.media_path) {
        e.preventDefault();
        if (!e.repeat) playerRef.current?.toggle();
        return;
      }
      if (e.key.toLowerCase() === "r" && !e.altKey && lesson?.media_path) {
        e.preventDefault();
        if (!e.repeat) {
          if (e.shiftKey) toggleShadowSentence();
          else replayCurrentPhrase();
        }
        return;
      }
      if (e.key.toLowerCase() === "e" && !e.altKey && !e.shiftKey && lanternTranslate && lanternSync.active && !rangeRef.current) {
        e.preventDefault();
        if (!e.repeat) setLanternSentenceOpen((v) => !v);
        return;
      }
      if (e.key.toLowerCase() === "h" && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        if (!e.repeat) void setSetting("blur_known_words", settings.blur_known_words === "1" ? "0" : "1");
        return;
      }
      if (e.key.toLowerCase() === "p" && !e.altKey && !e.shiftKey && lang === "zh") {
        e.preventDefault();
        if (!e.repeat) togglePinyinMode();
        return;
      }
      if (settings.arrow_seek === "1" && lesson?.media_path && !e.shiftKey && !e.altKey &&
          (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        playerRef.current?.skip(e.key === "ArrowLeft" ? -3 : 3);
        return;
      }
      const range = rangeRef.current;
      const key = e.key.toLowerCase();
      if (lanternTranslate && !e.altKey && !e.shiftKey && key === "z") {
        const activeLantern = lanternSync.active;
        if (range && range.a === range.b && tokens[range.a]?.w) {
          e.preventDefault();
          if (!e.repeat) {
            const tk = tokens[range.a];
            const next = resolveLanternZStatus(termsRef.current[tk.k]?.status ?? 0);
            setStatus(tk.k, next);
          }
          return;
        }
        if (activeLantern) {
          e.preventDefault();
          if (!e.repeat) {
            const cur = termsRef.current[activeLantern.key]?.status ?? 0;
            const next = resolveLanternZStatus(cur);
            setStatus(
              activeLantern.key,
              next,
              next === 1 ? { translation: activeLantern.meaning, context: activeLantern.sentence } : undefined,
            );
          }
          return;
        }
      }
      if (!e.altKey && !e.shiftKey && (key === "w" || key === "a" || key === "s" || key === "d")) {
        e.preventDefault();
        if ((key !== "s" && key !== "w") || !e.repeat) navigateStudyWords(key);
        return;
      }
      const status = statusShortcuts.get(key);
      if (status !== undefined) {
        if (range) {
          const selected = tokens.slice(range.a, range.b + 1).filter((token) => token.w);
          if (selected.length > 0 && selected.length <= EXPR_MAX_WORDS) {
            e.preventDefault();
            setStatus(selected.map((token) => token.k).join(" "), status);
          }
          return;
        }
        if (lanternTranslate && lanternSync.active) {
          e.preventDefault();
          const activeLantern = lanternSync.active;
          setStatus(
            activeLantern.key,
            status,
            status >= 1 && status <= 3 ? { translation: activeLantern.meaning, context: activeLantern.sentence } : undefined,
          );
          return;
        }
      }
      const words: number[] = [];
      for (let i = pr.start; i < pr.end; i++) if (tokens[i].w) words.push(i);
      const cur = range ? words.indexOf(range.a) : -1;
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && e.shiftKey && range) {
        // Maj + flèches : la sélection s'allonge ou se raccourcit d'un mot par la fin
        e.preventDefault();
        const end = words.indexOf(range.b);
        if (cur < 0 || end < 0) return;
        let next: Range | null = null;
        if (e.key === "ArrowRight") {
          if (end < words.length - 1) next = { a: range.a, b: words[end + 1] };
        } else if (end > cur) next = { a: range.a, b: words[end - 1] };
        else if (cur > 0) next = { a: words[cur - 1], b: range.b };
        if (next) {
          setRange(next);
          hear(next.a, next.b, 350);
        }
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const n = e.key === "ArrowRight" ? (cur < 0 ? 0 : Math.min(words.length - 1, cur + 1)) : cur < 0 ? words.length - 1 : Math.max(0, cur - 1);
        if (words[n] !== undefined) select(words[n], words[n], 250);
      } else if (key === "c") {
        // le chat sur la leçon, prêt à écrire
        e.preventDefault();
        setAside("chat");
        useChat.getState().focus();
      } else if (key === "v" && lesson && (lesson.kind === "video" || !!lesson.video_path)) {
        // fermer la vidéo, ou la faire revenir
        e.preventDefault();
        showVideo(!videoShown);
      } else if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) playerRef.current?.toggle();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (!e.repeat) void finishPage();
      } else if (e.key === "Escape") {
        if (cinema) setCinema(false);
        else if (floating && (aside === "chat" || aside === "timeline")) setAside("word");
        else setRange(null);
      } else if (paged && (e.key === "PageDown" || e.key === "PageUp")) {
        e.preventDefault();
        goPage(page + (e.key === "PageDown" ? 1 : -1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------- menu Leçon (barre des menus du Mac) ----------
  const addToPlaylist = async () => {
    if (!lesson) return;
    try {
      const all = await api().lessonsList(lesson.lang);
      const me = all.find((l) => l.id === lesson.id);
      if (me) setAdding({ lesson: me, all });
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const changeCover = async () => {
    if (!lesson) return;
    try {
      // le chapitre d'un livre : la couverture est celle de tout le livre
      if (await chooseCover(lesson.id, pl && isBook(pl) ? pl.lessons.filter((x) => x !== lesson.id) : undefined)) {
        bump();
        toast(t("Nouvelle couverture enregistrée", "New cover saved"), "light");
      }
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const removeLesson = async () => {
    if (!lesson) return;
    const ok = await confirmAsk(
      t(`Supprimer « ${lesson.title} » ? Les mots appris sont conservés.`, `Delete “${lesson.title}”? The words you learned are kept.`),
      t("Supprimer la leçon", "Delete the lesson"),
      t("Supprimer", "Delete"),
    );
    if (!ok) return;
    playerRef.current?.stop();
    try {
      await api().lessonDelete(lesson.id);
    } catch (e) {
      toast(errorText(e), "error");
      return;
    }
    useApp.getState().forgetLesson(lesson.id);
    toast(t("Leçon supprimée", "Lesson deleted"));
    bump();
    go("library");
  };
  useLessonMenu(lesson ? { lang: lesson.lang, media: !!lesson.media_path, video: !!lesson.video_path, float: floating, loop: pl && !isBook(pl) ? pl.looping : null } : null, {
    toggle: () => playerRef.current?.toggle(),
    skip: (secs) => playerRef.current?.skip(secs),
    prev: () => goPage(page - 1),
    next: () => goPage(page + 1),
    restart: () => goPage(0),
    finish: () => void finishPage(),
    chat: () => {
      setAside("chat");
      useChat.getState().focus();
    },
    simplify: () => setSimplify(true),
    cinema: () => {
      showVideo(true);
      setCinema(true);
    },
    video: () => showVideo(!videoShown),
    playlist: () => void addToPlaylist(),
    cover: () => void changeCover(),
    remove: () => void removeLesson(),
    panel: () => togglePanel(),
    loop: () => pl && void toggleLoop(pl),
  });

  // le chat cadre l'extrait des longues leçons sur la page lue
  const pageStart = tokens[pr.start]?.s ?? 0;
  const chatPageStarts = useMemo(() => pages.map(({ start }) => tokens[start]?.s ?? 0), [pages, tokens]);
  const requestedTimelineLength = timelineChoice?.id === lesson?.id ? timelineChoice?.length ?? null : null;
  const timelinePreviews = settings.timeline_event_previews === "1";
  const timeline = useTimeline(lesson?.id === lessonId ? lesson?.id : undefined, lesson?.text,
    chatPageStarts, requestedTimelineLength, timelinePreviews);
  const timelineLength = timeline.length;
  const timelineAnchors = useMemo(() => {
    if (!timelinePreviews || !timeline.chapterEvents) return [];
    return timeline.chapterEvents.flatMap((event): TimelineAnchor[] => {
      if (!event.blurb) return [];
      const token = tokens.findIndex((word) => word.w && word.e > event.start && word.s < event.end);
      return token >= renderStart && token < renderEnd ? [{ token, event }] : [];
    });
  }, [timelinePreviews, timeline.chapterEvents, tokens, renderStart, renderEnd]);
  useEffect(() => {
    if (lesson) useChat.setState({ reading: { lesson: lesson.id, offset: pageStart, pageStarts: chatPageStarts } });
  }, [lesson, pageStart, chatPageStarts]);

  // ---------- lanterne (mot prononcé) ----------
  // Reflow immediately on width changes (sidebar toggle, window resize) so lantern stays glued to the word.
  const loaded = !!data;
  useEffect(() => {
    const el = scrollRef.current ?? viewRef.current;
    if (!el) return;
    let w = el.clientWidth, h = el.clientHeight;
    let raf = 0;
    const measure = () => {
      cancelFollowAnimation();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setRelayout(n => n + 1));
    };
    const fontsChanged = () => {
      fontMarks.clear();
      measure();
    };
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === w && el.clientHeight === h) return;
      w = el.clientWidth;
      h = el.clientHeight;
      measure();
    });
    ro.observe(el);
    document.fonts?.addEventListener("loadingdone", fontsChanged);
    return () => {
      document.fonts?.removeEventListener("loadingdone", fontsChanged);
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [loaded, paged, cancelFollowAnimation]);

  useLayoutEffect(() => {
    beforeChunkPaint.current = () => {
      const scroller = scrollRef.current;
      const source = pageRef.current;
      if (!chunkMode || !source || !scroller || chunkScrollAnchor.current || scroller.scrollTop < 1) return;
      const top = scroller.getBoundingClientRect().top;
      const token = wordAbove(source.querySelectorAll<HTMLElement>("[data-i]"), top + scroller.clientHeight * 0.25);
      const el = token === undefined ? null : source.querySelector(`[data-i="${token}"]`);
      if (token !== undefined && el) chunkScrollAnchor.current = { token, y: el.getBoundingClientRect().top - top };
    };
    return () => { beforeChunkPaint.current = null; };
  }, [chunkMode]);

  useLayoutEffect(() => {
    const anchor = chunkScrollAnchor.current;
    chunkScrollAnchor.current = null;
    const scroller = scrollRef.current;
    const el = anchor && pageRef.current?.querySelector(`[data-i="${anchor.token}"]`);
    if (!chunkMode || !scroller || !anchor || !el) return;
    const dy = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - anchor.y;
    if (Math.abs(dy) > 1) {
      setScrollTopProgrammatic(scroller, scroller.scrollTop + dy);
    }
  }, [breakdown.saved, chunkMode, setScrollTopProgrammatic]);

  const blurKnown = settings.blur_known_words === "1";
  // A plain spoken-word change need not reconcile a whole chunk of spans.
  // Leave structural changes (blur runs, table rows, paragraphs) with React.
  const directCursor = continuous && !studyTable && !blurKnown && !highlightParagraph;
  const markedWord = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const pageEl = pageRef.current;
    const next = (directCursor || isReadAlong) && highlightWord ? currentWord() : null;
    if (markedWord.current !== next) {
      markedWord.current?.removeAttribute("data-spoken");
      next?.setAttribute("data-spoken", "");
      markedWord.current = next;
    }
    if (!pageEl) return;
    const readAlongActive = isReadAlong && highlightWord && cursor >= 0 && !isBrowsing;
    pageEl.dataset.readAlong = readAlongActive ? "1" : "0";
    if (readAlongActive) {
      const paras = pageEl.querySelectorAll<HTMLElement>("p[data-p-start]");
      for (const p of paras) {
        const ps = Number(p.dataset.pStart);
        const pe = Number(p.dataset.pEnd);
        const state = pe <= cursor ? "past" : ps > cursor ? "future" : "active";
        if (p.dataset.read !== state) p.dataset.read = state;
      }
    }
  });

  // Direct-ref lantern positioning driven by Milah 1.6's smooth spring physics (zero mount races).
  useEffect(() => () => {
    cancelAnimationFrame(lanternRafRef.current);
    lanternRafRef.current = 0;
  }, []);

  useLayoutEffect(() => {
    const source = pageRef.current;
    const trackHost = source;
    const word = trackHost && (!paged || source?.dataset.readerPage === String(page))
      ? currentWord() : null;
    const lanternEl = lanternElRef.current;
    const spring = lanternSpringRef.current;
    const applyBox = (el: HTMLElement, b: { x: number; y: number; width: number; height: number }) => {
      // Lay out at final size once per word. Only transform during the spring.
      const sx = b.width / spring.target.width;
      const sy = b.height / spring.target.height;
      el.style.transform = `translate3d(${b.x}px, ${b.y}px, 0) scale(${sx}, ${sy})`;
    };
    if (!highlightWord || isReadAlong || !trackHost || !word || !lanternEl) {
      cancelAnimationFrame(lanternRafRef.current);
      lanternRafRef.current = 0;
      spring.active = false;
      if (lanternEl) lanternEl.style.opacity = "0";
      lanternPosition.current = null;
      return;
    }
    const box = trackHost.getBoundingClientRect();
    const rect = word.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      cancelAnimationFrame(lanternRafRef.current);
      lanternRafRef.current = 0;
      lanternEl.style.opacity = "0";
      lanternPosition.current = null;
      return;
    }
    const pinyinWord = readLang === "zh-Latn" && !/\p{Script=Han}/u.test(word.firstChild?.textContent ?? "");
    const marks = chineseStudy ? null : readingMarks(word, pinyinWord);
    const contentH = marks ? Math.max(0, rect.height - marks.padTop - marks.padBottom) : 0;
    const leadTop = marks?.inlineBlock ? (contentH - (marks.ascent + marks.fontDescent)) / 2 : 0;
    const center = marks ? rect.top - box.top + marks.padTop + leadTop + marks.ascent - marks.capMid : 0;
    const target = {
      x: rect.left - box.left - 3,
      y: marks ? center - marks.half : rect.top - box.top - 1.5,
      width: rect.width + 6,
      height: marks ? marks.half * 2 : rect.height + 3,
    };
    lanternEl.style.transformOrigin = "0 0";
    lanternEl.style.width = `${target.width}px`;
    lanternEl.style.height = `${target.height}px`;
    const previous = lanternPosition.current;
    const sameLine =
      smoothPlayback && !document.hidden &&
      lang !== "zh" &&
      !!previous &&
      previous.source === trackHost &&
      previous.el === lanternEl &&
      Math.abs(target.x - spring.target.x) <= Math.max(target.width, spring.target.width) + target.height * 2 &&
      Math.abs(target.y - previous.y) <= target.height * 0.5;
    lanternPosition.current = { source: trackHost, el: lanternEl, y: target.y };
    lanternEl.style.transition = smoothPlayback ? "opacity 140ms ease" : "none";
    lanternEl.style.opacity = "1";

    if (!sameLine) {
      cancelAnimationFrame(lanternRafRef.current);
      lanternRafRef.current = 0;
      spring.snap(target);
      applyBox(lanternEl, spring.current);
      return;
    }

    if (!spring.moveTo(target)) {
      cancelAnimationFrame(lanternRafRef.current);
      lanternRafRef.current = 0;
      applyBox(lanternEl, spring.current);
      return;
    }

    if (!lanternRafRef.current) {
      let last = performance.now();
      const stepFrame = (now: number) => {
        const dt = (now - last) / 1000;
        last = now;
        const more = spring.step(dt);
        if (lanternElRef.current === lanternEl) {
          applyBox(lanternEl, spring.current);
        }
        if (more && lanternElRef.current === lanternEl) {
          lanternRafRef.current = requestAnimationFrame(stepFrame);
        } else {
          lanternRafRef.current = 0;
        }
      };
      lanternRafRef.current = requestAnimationFrame(stepFrame);
    }
  }, [currentWord, directCursor, cursor, virtualScroll, mountStart, mountEnd, page, pages, relayout, chunkMode, paged, highlightWord, lang, readLang, chineseStudy, studyTable,
    pinyinOnly, knownHanzi, pinyinSyllableDots, measuredTokens, review.version, terms, inline.pins, lanternPins, lanternHiddenPins,
    hover.preview, retainedHover, lanternSync.active, settings.reader_lantern_style, waitingInitialPinyin, smoothPlayback,
    chunkSize, showChunkNotes, breakdown.saved, look.size, look.lineHeight, look.width, look.font.id, annotations]);

  useLayoutEffect(() => () => {
    cancelFollowAnimation();
  }, [lessonId, paged, chunkMode, smoothPlayback, scrollLayoutKey, cancelFollowAnimation]);

  useLayoutEffect(() => {
    const source = pageRef.current;
    const scroller = scrollRef.current;
    if (cursor < 0) {
      if (scrollDriver.moving) cancelFollowAnimation();
      setAwaySafe(0);
      return;
    }
    if (!source || !scroller || (paged && source.dataset.readerPage !== String(page))) return;
    if (pendingJumpRef.current || (scrollDriver.moving && !pendingSeekFollowRef.current)) return;
    const el = currentWord();
    if (!el) {
      setAwaySafe(computeAway());
      return;
    }

    const requested = pendingSeekFollowRef.current;
    pendingSeekFollowRef.current = false;
    if (!requested && (!mediaPlaying || !follow || followModeRef.current === "browsing")) {
      setAwaySafe(computeAway());
      return;
    }
    if (requested) cancelFollowAnimation();
    const rect = el.getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    const target = (paged ? playbackScrollTarget : continuousTarget)(rect, viewport, scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight, requested);
    if (target !== undefined) {
      window.clearTimeout(scrollTimer.current);
      setAwaySafe(0);
      scrollDriver.follow(scroller, target, !smoothPlayback, () => {
        if (scrollRef.current === scroller) setAwaySafe(computeAway());
      });
    } else setAwaySafe(computeAway());
  }, [scrollDriver, jumpVersion, currentWord, cursor, virtualScroll, mountStart, mountEnd, page, pages, relayout, chunkMode, chunkSize, showChunkNotes, paged, breakdown.saved,
    mediaPlaying, follow, smoothPlayback, studyClass, pinyinOnly, pinyinSyllableDots, measuredTokens, readLang, cancelFollowAnimation, setScrollTopProgrammatic, computeAway, setAwaySafe]);

  useLayoutEffect(() => {
    const element = pageRef.current;
    if (!inlineEnabled || !element || element.dataset.readerPage !== String(page)) return;
    inline.removeOverlaps(element);
  }, [inline.removeOverlaps, inlineEnabled, page, pr.start, pr.end, relayout, look.size, look.lineHeight,
    look.font.id, look.width, chunkSize, breakdown.chunks, chineseStudy, pinyinOnly, pinyinSyllableDots, measuredTokens]);

  // Keep previous lantern translations visible unless a newer/current translation would overlap them.
  useLayoutEffect(() => {
    const element = pageRef.current;
    if (!lanternTranslate || !element) return;
    const labels = element.querySelectorAll<HTMLElement>("[data-trans-pos]");
    if (labels.length < 2) return;
    const activePos = lanternSync.active ? tokens[lanternSync.active.index]?.s : undefined;
    const items = Array.from(labels, (label) => {
      const position = Number(label.dataset.transPos);
      const box = label.getBoundingClientRect();
      const priority = position === activePos
        ? Number.MAX_SAFE_INTEGER
        : lanternPins[position]?.revealedAt
          ?? inline.pins[position]?.pinnedAt
          ?? 0;
      return { position, priority, left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    });
    const overlaps = resolveOverlappingPositions(items, 6);
    if (!overlaps.length) return;
    const removeFromLantern = overlaps.filter((pos) => pos in lanternPins);
    if (removeFromLantern.length) {
      setLanternPins((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const pos of removeFromLantern) {
          if (pos in next) {
            delete next[pos];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  }, [lanternTranslate, lanternPins, lanternHiddenPins, lanternSync.active, inline.pins, retainedHover,
    tokens, mountStart, mountEnd, page, pr.start, pr.end, relayout, look.size, look.lineHeight,
    look.font.id, look.width, chineseStudy, pinyinOnly, pinyinSyllableDots, measuredTokens]);

  /** Rejoint la lanterne : la page où la lecture en est, et le mot lu. */
  const catchUp = () => {
    const c = cursorNow.current;
    if (c < 0) return;
    const p = pageOfToken(pages, c);
    const turned = paged && p !== pageNow.current;
    if (turned) goPage(p);
    else if (!paged) setPage(p);
    cancelFollowAnimation();
    window.clearTimeout(scrollTimer.current);
    setFollowMode("following");
    setAwaySafe(0);
    if (!follow) void setSetting("auto_turn", "1").catch((error) => toast(errorText(error), "error"));
    keepTok.current = c;
    anchorRef.current.want = c;
    pendingJumpRef.current = null;
    if (virtualScroll && !currentWord()) {
      pendingSeekFollowRef.current = false;
      jumpToScrollToken(c, (scrollRef.current?.clientHeight ?? 600) * FOLLOW_LANDING_RATIO, pinyinOnly);
    } else {
      pendingSeekFollowRef.current = true;
      if (!turned) setRelayout((n) => n + 1);
    }
  };

  // ---------- Bookmarks, Find-in-text, Section jump & Rename ----------
  const bookmarks = useMemo(
    () => (lessonId ? readLessonBookmarks(settings[bookmarkSettingKey(lessonId)]) : []),
    [lessonId, settings],
  );
  const currentBookmarkAnchor = cursor >= 0 ? cursor : keepTok.current;
  const activeBookmark = useMemo(
    () => bookmarks.find((bm) => Math.abs(bm.token - currentBookmarkAnchor) <= 18),
    [bookmarks, currentBookmarkAnchor],
  );
  const toggleBookmark = useCallback(() => {
    if (!lesson) return;
    const key = bookmarkSettingKey(lesson.id);
    if (activeBookmark) {
      const next = bookmarks.filter((b) => b.id !== activeBookmark.id);
      void setSetting(key, JSON.stringify(next));
      toast(t("Signet retiré", "Bookmark removed"), "light");
      return;
    }
    const anchor = cursorNow.current >= 0 ? cursorNow.current : keepTok.current;
    const words: string[] = [];
    for (let i = Math.max(0, anchor); i < tokens.length && words.length < 7; i++) {
      if (tokens[i]?.w) words.push(tokens[i].t);
    }
    const entry: ReaderBookmark = {
      id: `${Date.now()}-${anchor}`,
      token: anchor,
      time: 0,
      excerpt: words.join(" ").trim() || lesson.title,
      createdAt: Date.now(),
    };
    void setSetting(key, JSON.stringify([entry, ...bookmarks]));
    toast(t("Signet enregistré", "Bookmark saved"), "light");
  }, [lesson, activeBookmark, bookmarks, setSetting, toast, tokens]);

  const removeBookmark = useCallback((id: string) => {
    if (!lesson) return;
    void setSetting(bookmarkSettingKey(lesson.id), JSON.stringify(bookmarks.filter((b) => b.id !== id)));
  }, [lesson, bookmarks, setSetting]);

  const jumpToToken = useCallback((tokenIndex: number, pageIndex?: number) => {
    const resolved = anchorWord(tokens, tokenIndex);
    if (resolved < 0) return;
    const targetPage = pageIndex ?? pageOfToken(pages, resolved);
    if (paged) {
      goPage(targetPage);
    } else if (virtualScroll) {
      setFollowMode("browsing");
      setPage(targetPage);
      jumpToScrollToken(resolved, (scrollRef.current?.clientHeight ?? 600) * FOLLOW_LANDING_RATIO, pinyinOnly);
    } else {
      setFollowMode("browsing");
      setPage(targetPage);
      const sc = scrollRef.current;
      const el = pageRef.current?.querySelector<HTMLElement>(`[data-i="${resolved}"]`);
      if (sc && el) {
        const scRect = sc.getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        const top = sc.scrollTop + (rect.top + rect.bottom) / 2 - (scRect.top + scRect.height * FOLLOW_LANDING_RATIO);
        setScrollTopProgrammatic(sc, Math.max(0, top));
      }
    }
    keepTok.current = resolved;
    anchorRef.current.want = resolved;
  }, [tokens, pages, paged, goPage, virtualScroll, setFollowMode, jumpToScrollToken, pinyinOnly, setScrollTopProgrammatic]);

  const jumpToBookmark = useCallback((bm: ReaderBookmark) => {
    jumpToToken(bm.token);
  }, [jumpToToken]);

  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!findOpen || !q || !lesson) return [];
    const hits: number[] = [];
    const haystack = lesson.text.toLowerCase();
    let pos = 0;
    let tokCursor = 0;
    while (pos < haystack.length && hits.length < 300) {
      const found = haystack.indexOf(q, pos);
      if (found < 0) break;
      while (tokCursor < tokens.length && tokens[tokCursor].e <= found) tokCursor++;
      let idx = tokCursor;
      while (idx < tokens.length && !tokens[idx].w) idx++;
      if (idx < tokens.length && hits[hits.length - 1] !== idx) hits.push(idx);
      pos = found + Math.max(1, q.length);
    }
    return hits;
  }, [findOpen, findQuery, lesson, tokens]);

  const activeFindToken = findOpen && findMatches.length > 0 ? findMatches[findMatchIdx % findMatches.length] : -1;
  const stepFind = useCallback((dir: 1 | -1) => {
    if (!findMatches.length) return;
    const next = (findMatchIdx + dir + findMatches.length) % findMatches.length;
    setFindMatchIdx(next);
    jumpToToken(findMatches[next]);
  }, [findMatches, findMatchIdx, jumpToToken]);

  useEffect(() => {
    if (findOpen && findMatches.length > 0) {
      setFindMatchIdx(0);
      jumpToToken(findMatches[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findQuery, findOpen]);

  const submitRename = useCallback(async () => {
    const clean = renameDraft.trim();
    if (!lesson || !clean || clean === lesson.title) {
      setRenameOpen(false);
      return;
    }
    try {
      await api().lessonUpdate(lesson.id, { title: clean });
      setData((d) => (d?.lesson.id === lesson.id ? { ...d, lesson: { ...d.lesson, title: clean } } : d));
      bump();
      toast(t("Titre mis à jour", "Title updated"), "light");
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setRenameOpen(false);
    }
  }, [lesson, renameDraft, bump, toast]);

  const onPlayerSeek = useCallback(() => {
    nextRequest.current++;
    setUpNext(null);
    window.clearTimeout(scrollTimer.current);
    pendingJumpRef.current = null;
    cancelFollowAnimation();
    setFollowMode("following");
    pendingSeekFollowRef.current = true;
    // Seeking within a word may leave the cursor index unchanged.
    setRelayout(n => n + 1);
  }, [setFollowMode, cancelFollowAnimation]);

  // la visite guidée arrête la lecture à voix haute quand elle passe à la suite
  useEffect(() => {
    const pause = () => playerRef.current?.pause();
    window.addEventListener("milah:pause", pause);
    return () => window.removeEventListener("milah:pause", pause);
  }, []);

  // la visite guidée remontre son mot dans le panneau (passé sans le toucher, ou leçon rouverte en revenant en arrière)
  useEffect(() => {
    const show = (e: Event) => {
      const i = (e as CustomEvent<number>).detail;
      if (!rangeRef.current && tokens[i]?.w) select(i, i, false, undefined, false);
    };
    window.addEventListener("milah:tour-word", show);
    return () => window.removeEventListener("milah:tour-word", show);
  }, [tokens, select]);

  const lanternActive = lanternTranslate ? lanternSync.active : undefined;
  const lanternTutorOffset = useMemo(() => lesson && lanternActive && tokens[lanternActive.index]
    ? selectionContext(lesson.text, tokens, lanternActive.index, lanternActive.index).offset : undefined,
    [lesson, tokens, lanternActive?.index]);
  const lanternHomophones = useMemo(() => {
    if (!lanternActive || lang !== "zh" || !lanternActive.reading) return undefined;
    const norm = lanternActive.reading.replace(/·/g, "").toLowerCase();
    if (!norm) return undefined;
    const found: { word: string; gloss?: string }[] = [];
    for (const [w, ann] of Object.entries(annotations)) {
      if (w === lanternActive.word) continue;
      if (ann.pinyin.replace(/\s+/g, "").toLowerCase() === norm) {
        found.push({ word: w, gloss: shortChineseGloss(ann.gloss || terms[w]?.translation || "") || undefined });
        if (found.length >= 2) break;
      }
    }
    return found.length ? found : undefined;
  }, [lanternActive, lang, annotations, terms]);
  const scrollPageStarts = useMemo(() => {
    const map = new Map<number, number>();
    if (!paged && !studyTable && !chunkMode && basePages.length > 1) {
      for (let p = 1; p < basePages.length; p++) {
        map.set(basePages[p].start, p + 1);
      }
    }
    return map;
  }, [paged, studyTable, chunkMode, basePages]);

  if (!lessonId) {
    return (
      <div className="empty" style={{ flex: 1, justifyContent: "center" }}>
        <Orb size={44} />
        <h3>{t("Aucune lecture en cours", "Nothing being read")}</h3>
        <p>{t("Choisissez une leçon dans la bibliothèque.", "Choose a lesson in the library.")}</p>
        <button className="btn primary" onClick={() => go("library")}>
          {t("Bibliothèque", "Library")}
        </button>
      </div>
    );
  }

  if (!data || !lesson || waitingInitialPinyin) {
    return (
      <div className={`reader ${look.className}`} style={look.style}>
        <div className="reader-col">
          <div className="reader-top drag" data-tauri-drag-region>
            <button
              type="button"
              className="icon-btn no-drag"
              onClick={() => go("library")}
              aria-label={t("Retour à la bibliothèque", "Back to the library")}
              title={t("Retour à la bibliothèque", "Back to the library")}
            >
              <Icon name="back" size={18} />
            </button>
          </div>
          <div className="reader-inner" style={{ width: "100%" }}>
            <div className="skeleton" style={{ height: 44, width: "55%", marginBottom: 30 }} />
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton" style={{ height: 18, width: `${92 - (i % 3) * 9}%`, marginBottom: 16 }} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ---------- rendu de la page ----------

  const markClass = settings.word_style === "text" ? "mark-text" : settings.word_style === "tint" && !blurKnown ? "mark-tint" : "mark-line";
  const activeParagraph = highlightParagraph ? playbackParagraph(tokens, cursor, renderStart, renderEnd) : undefined;
  const total = Math.max(1, pr.end - pr.start);
  const candidateHover = hover.preview;
  const candidateToken = candidateHover && tokens[candidateHover.target.index];
  const hoverPreview = candidateToken && hoverWordEligible(statusOf(candidateToken.k)) ? candidateHover : undefined;
  const hoverIndex = hoverPreview?.target.index;
  const hoverMeaning = hoverPreview?.meaning;
  const lanternIndex = lanternActive && lanternWordEligible(statusOf(lanternActive.key)) ? lanternActive.index : undefined;
  const lanternMeaning = lanternIndex !== undefined ? lanternActive?.meaning : undefined;
  const tableReading = (i: number) => review.readings[i]?.text || annotations[tokens[i].t]?.pinyin ||
    (/\p{Script=Han}/u.test(tokens[i].t) ? "" : tokens[i].t);
  const tokenPart = (i: number, source: string, cachedGloss?: string): ReaderPart => {
    const t = tokens[i];
    const ph = phraseCover.get(i);
    const inPhrase = ph && i > ph.a && i <= ph.b;
    const inSel = range && range.a !== range.b && i > range.a && i < range.b;
    const reading = pinyinOnly && !pinyinPending ? review.readings[i] : undefined;
    const visible = knownHanzi && t.w && statusOf(t.k) === 4 && /\p{Script=Han}/u.test(t.t) ? t.t : reading
      ? t.w
        ? (paged ? measuredTokens[i].t : formatPinyinTokenText(tokens, i, reading, pinyinSyllableDots) ?? displayText(source, lang))
        : formatPinyinNonWord(source, tokens[i + 1])
      : displayText(source, lang);
    if (!t.w) {
      return {
        known: blurKnown && !inSel && blurLiteral(visible),
        space: blurKnown && !inSel && /^\s+$/.test(visible),
        node: inPhrase || inSel ? (
          <span key={i} className={`${inPhrase ? `ph p${ph!.status}` : ""} ${inSel ? "sel-gap" : ""}`}>
            {visible}
          </span>
        ) : isReadAlong ? (
          <span key={i} className="nw">{visible}</span>
        ) : (
          visible
        ),
      };
    }
    const st = statusOf(t.k);
    const hoverKnown = hoverEnabled && st === 4;
    const selected = range && i >= range.a && i <= range.b &&
      !(hoverKnown && range.a === range.b && clickedHover.current?.index === i);
    const inTutorSent = tutorSentenceRange && i >= tutorSentenceRange[0] && i < tutorSentenceRange[1];
    let cls = `w s${st}${chineseStudy && !studyTable ? " zh-study-word" : ""}`;
    if (inTutorSent) cls += " tutor-sent";
    if (i === studyFocus) cls += " sel";
    if (i === activeFindToken) cls += " find-hit";
    if (selected) cls += range!.a === range!.b ? " sel" : ` sel-range${i === range!.a ? " sel-a" : ""}${i === range!.b ? " sel-b" : ""}`;
    if (ph) cls += ` ph p${ph.status}`;
    if (!directCursor && i === cursor && highlightWord) cls += " cur";
    if (i === resumeAt) cls += " resume";
    if (glowKeys.has(t.k)) cls += " known-glow";
    const annotation = annotations[t.t];
    const pinyin = showPinyin ? annotation?.pinyin : undefined;
    const gloss = showGloss && annotation?.gloss ? shortChineseGloss(annotation.gloss) : undefined;
    const hiddenByLantern = lanternTranslate && lanternHiddenPins.has(t.s);
    const pin = !hiddenByLantern && inlineEnabled && !(clickKnownCycle && st === 4) && inline.pins[t.s]?.word === t.t ? inline.pins[t.s].translation : undefined;
    const retained = !hiddenByLantern && keepHoverTranslations && hoverWordEligible(st) && retainedHover[t.s]?.word === t.t
      ? retainedHover[t.s].translation : undefined;
    const lanternRetained = lanternTranslate && lanternWordEligible(st) && lanternPins[t.s]?.word === t.t
      ? lanternPins[t.s].translation : undefined;
    const activeLanternText = i === lanternIndex ? lanternMeaning : undefined;
    const meaning = !inlineEnabled && i === clicked ? terms[t.k]?.translation || annotation?.gloss : undefined;
    const brief = meaning?.replace(/\([^)]*\)|\[[^\]]*\]/g, "").split(/[;\n]/)[0].trim();
    const compactBrief = brief && (brief.length <= 30 ? brief : brief.slice(0, 29).trimEnd() + "…");
    const translation = activeLanternText || pin || compactBrief || (i === hoverIndex ? hoverMeaning : undefined) || lanternRetained || retained;
    const title = pinyinOnly ? [t.t, reading?.correction ? `Likely “${reading.correction}”` : undefined, reading?.uncertain ? "Reading uncertain" : undefined].filter(Boolean).join(" · ")
      : [pinyin, gloss].filter(Boolean).join(" · ") || undefined;
    if (reading?.uncertain) cls += " pinyin-uncertain";
    if (reading?.correction) cls += " pinyin-correction";
    if (studyTable) {
      const hidden = blurKnown && st === 4 && !selected && i !== studyFocus && !(highlightWord && i === cursor);
      const english = activeLanternText || cachedGloss || translation || terms[t.k]?.translation || studyFallback(tokens, i, annotation?.gloss);
      return { node: <tr key={i} data-i={i} className={hidden ? "study-hidden" : undefined}>
        {showPinyin && <td lang="zh-Latn">{tableReading(i)}</td>}
        <td><span className={cls}>{visible}</span></td>
        {showGloss && <td lang="en">{english}</td>}
      </tr> };
    }
    if (translation) cls += " has-inline-translation";
    const renderedWord = chineseStudy ? <ChineseWord text={visible} pinyin={pinyin} gloss={gloss} /> : visible;
    return {
      known: blurKnown && !translation && !selected && i !== studyFocus && !(highlightWord && i === cursor) && (st === 4 || blurLiteral(visible)),
      node: <Fragment key={i}><span className={cls} data-i={i} title={title} style={illum && st === 0 ? ({ "--d": `${((i - pr.start) / total) * 0.375}s` } as React.CSSProperties) : undefined}>
        {renderedWord}
        {translation && <span className={`reader-inline-translation${pin ? "" : " transient"}`}
          data-inline-position={pin ? t.s : undefined} data-trans-pos={t.s} dir="auto" title={pin}>{translation}</span>}
      </span>{pinyinOnly && reading && needsPinyinSpaceAfterWord(tokens[i + 1]) && " "}</Fragment>,
    };
  };

  const renderParagraphs = (first: number, last: number) => {
    const paragraphs: React.ReactNode[] = [];
    let current: ReaderPart[] = [];
    let paragraphStart = first;
    for (let i = first; i < last; i++) {
      const pageBreak = scrollPageStarts.get(i);
      if (pageBreak !== undefined) {
        if (current.length) {
          paragraphs.push(<p key={`pb${i}`} data-p-start={paragraphStart} data-p-end={i} className={activeParagraph && cursor >= paragraphStart && cursor < i ? "playback-paragraph" : undefined}>{knownRuns(current, blurKnown)}</p>);
          current = [];
        }
        paragraphStart = i;
        paragraphs.push(
          <div key={`pg${pageBreak}`} className="reader-scroll-page-break" data-scroll-page={pageBreak} aria-hidden="true">
            <span>{t(`Page ${pageBreak}`, `Page ${pageBreak}`)}</span>
          </div>,
        );
      }
      const token = tokens[i];
      const lines = token.w ? [token.t] : token.t.split(/\n+/);
      if (lines.length === 1) {
        current.push(tokenPart(i, token.t));
        continue;
      }
      if (lines[0]) current.push(tokenPart(i, lines[0]));
      if (current.length) paragraphs.push(<p key={`p${i}`} data-p-start={paragraphStart} data-p-end={i + 1} className={activeParagraph && cursor >= paragraphStart && cursor < i ? "playback-paragraph" : undefined}>{knownRuns(current, blurKnown)}</p>);
      current = [];
      paragraphStart = i + 1;
      const tail = lines[lines.length - 1];
      if (tail.trim()) current.push(tokenPart(i, tail));
    }
    if (current.length) paragraphs.push(<p key="last" data-p-start={paragraphStart} data-p-end={last} className={activeParagraph && cursor >= paragraphStart && cursor < last ? "playback-paragraph" : undefined}>{knownRuns(current, blurKnown)}</p>);
    return paragraphs;
  };

  let newOnPage = 0;
  const seen = new Set<string>();
  for (let i = pr.start; i < pr.end; i++) {
    const t = tokens[i];
    if (t.w && !seen.has(t.k)) {
      seen.add(t.k);
      if (statusOf(t.k) === 0) newOnPage++;
    }
  }

  const li = langInfo(lang);
  const isLast = page === pages.length - 1;
  const isVideo = lesson.kind === "video" || !!lesson.video_path;
  // en arabe, la page suivante est à gauche
  const flip = li.rtl ? -1 : 1;

  const hint =
    settings.finish_marks_known !== "0" && newOnPage > 0
      ? t(
          `Les ${newOnPage} mots bleus que vous n'avez pas consultés rejoindront vos mots connus.`,
          `The ${newOnPage} blue word${newOnPage > 1 ? "s" : ""} you didn't look up will join your known words.`,
        )
      : isLast
        ? nextChapter
          ? t("Dernière page du chapitre : la page suivante ouvre le chapitre d'après.", "Last page of the chapter: the next page opens the following one.")
          : t("Dernière page de la leçon.", "Last page of the lesson.")
        : t("Tous les mots de cette page sont déjà rencontrés.", "You have already met every word on this page.");
  const finishLabel = !paged ? t("Marquer le texte lu jusqu’ici", "Mark read through here")
    : isLast ? t("Terminer la leçon", "Finish the lesson") : t("Terminer la page", "Finish the page");

  const header = (
    <header className="reader-head folio-heading">
      <div className="reader-crumb">
        {pl ? (
          <>
            {isBook(pl) ? <button onClick={() => go("library")}>{t("Bibliothèque", "Library")}</button> : <button onClick={() => openPlaylist(null)}>Playlists</button>}
            <span>›</span>
            <button onClick={() => openPlaylist(pl.id)}>{pl.name}</button>
          </>
        ) : (
          <button onClick={() => go("library")}>{t("Bibliothèque", "Library")}</button>
        )}
        {!pl && lesson.collection && (
          <>
            <span>›</span>
            <span>{lesson.collection}</span>
          </>
        )}
      </div>
      <h1 dir="auto">{displayText(lesson.title, lang)}</h1>
      <p className="folio-byline">{li.name} · {count(lesson.word_count, "mot", "mots", "word", "words")}</p>
    </header>
  );

  const renderChunkSegment = (segment: Pick<PageRange, "start" | "end">) => {
    const text = segmentText(segment);
    const chunks = breakdown.get(text);
    if (chunks) return <ChunkReading chunks={chunks} tokens={tokens} first={segment.start} last={segment.end}
      offset={tokens[segment.start]?.s ?? 0} lang={lang} showNotes={showChunkNotes} revealNotes={revealChunkNotes}
      blur={blurKnown} cursor={highlightWord ? cursor : -1} activeParagraph={activeParagraph} part={tokenPart} />;
    return <>
      {segment.start === pr.start && text.trim() && (
        <div className="reader-chunk-status" role="status">
          <span>{breakdown.error || (breakdown.stopped
            ? t("Préparation arrêtée", "Preparation stopped")
            : t("Préparation de ce passage…", "Preparing this section…"))}</span>
          {(breakdown.error || breakdown.stopped) && (
            <button className="btn sm soft" disabled={breakdown.pending} onClick={() => void breakdown.prepare([text], true)}>
              {t("Réessayer", "Retry")}
            </button>
          )}
        </div>
      )}
      {renderParagraphs(segment.start, segment.end)}
    </>;
  };

  const lanternNode = (
    <div className="reader-lantern-track" aria-hidden="true">
      <div ref={lanternElRef} className="lantern" />
    </div>
  );

  const topSpacerHeight = virtualScroll ? ledger.topSpacer(mountStart) : 0;
  const bottomSpacerHeight = virtualScroll ? ledger.bottomSpacer(mountEnd) : 0;

  const pageEl = (
    <div
      ref={pageRef}
      data-tour="page"
      data-reader-page={page}
      className={`page ${markClass}${annotationSpacing ? " annotation-spacing" : ""}${chunkMode ? " chunk-page" : ""}${chineseStudy ? studyClass : ""}${illum ? " illuminate" : ""}`}
      onPointerDown={onPointerDown}
      onPointerOver={onPointerOver}
      onPointerMove={onWordHover}
      onPointerLeave={clearHover}
      onContextMenu={onWordContextMenu}
      lang={readLang}
      dir={li.rtl ? "rtl" : undefined}
    >
      {timelineAnchors.length > 0 && (
        <TimelineMargin anchors={timelineAnchors} rtl={!!li.rtl}
          layout={`${relayout}:${look.size}:${look.lineHeight}:${look.width}:${look.font.id}:${studyClass}`} />
      )}
      {lanternNode}
      {illum && (
        <motion.div
          className="sweep"
          initial={{ y: -200, opacity: 0 }}
          animate={{ y: (pageRef.current?.offsetHeight ?? 600) + 40, opacity: [0, 1, 1, 0] }}
          transition={{ duration: 0.525, ease: [0.4, 0, 0.2, 1] }}
        />
      )}
      {paged ? chunkMode ? renderChunkSegment(pr) : renderParagraphs(renderStart, renderEnd)
        : continuous ? (
          <>
            {virtualScroll && <div ref={topSpacerRef} className="virtual-spacer" style={{ height: topSpacerHeight }} aria-hidden="true" />}
            {scrollChunks.slice(mountStart, mountEnd + 1).map((segment) => {
              const { start, end, index: chunkIdx } = segment;
              const contains = (idx: number) => idx >= start && idx < end;
              const selected = range && range.a < end && range.b >= start ? range : null;
              const chunkPinyinSig = pinyinOnly || studyTable
                ? `${review.readings[start]?.text ?? ""}|${review.readings[end - 1]?.text ?? ""}|${review.reviewedCount ?? 0}`
                : "";
              const chunkStartChar = tokens[start]?.s ?? 0;
              const chunkEndChar = tokens[end - 1]?.e ?? chunkStartChar;
              let chunkLanternSig = "";
              if (lanternTranslate) {
                for (const [posStr, entry] of Object.entries(lanternPins)) {
                  const pos = Number(posStr);
                  if (pos >= chunkStartChar && pos < chunkEndChar) chunkLanternSig += `${pos}:${entry.translation}|`;
                }
                for (const pos of lanternHiddenPins) {
                  if (pos >= chunkStartChar && pos < chunkEndChar) chunkLanternSig += `h${pos}|`;
                }
              }
              return (
                <div key={chunkIdx} className="reader-chunk-host" data-chunk={chunkIdx}>
                  <ReadingSlice values={[
                    tokens, end, lang, terms, phraseCover, chineseStudy, showPinyin, showGloss, annotations, scrollPageStarts,
                    pinyinOnly, knownHanzi, pinyinSyllableDots, chunkPinyinSig, chunkLanternSig, studyTable,
                    studyTable ? translations.answers : null, studyTable ? review.version : null,
                    blurKnown, inlineEnabled, clickKnownCycle, hoverEnabled, inline.pins, keepHoverTranslations ? retainedHover : undefined,
                    glowKeys, selected, tutorSentenceRange, contains(resumeAt) ? resumeAt : -1,
                    clickedHover.current && contains(clickedHover.current.index) ? clickedHover.current.index : undefined,
                    hoverIndex !== undefined && contains(hoverIndex) ? hoverIndex : undefined,
                    hoverIndex !== undefined && contains(hoverIndex) ? hoverMeaning : undefined,
                    lanternIndex !== undefined && contains(lanternIndex) ? lanternIndex : undefined,
                    lanternIndex !== undefined && contains(lanternIndex) ? lanternMeaning : undefined,
                    studyFocus !== null && contains(studyFocus) ? studyFocus : null,
                    activeFindToken >= 0 && contains(activeFindToken) ? activeFindToken : -1,
                    !directCursor && contains(cursor) ? cursor : -1, highlightWord, highlightParagraph, blurKnown, isReadAlong,
                  ]} draw={() => studyTable
                    ? <MandarinTable key={JSON.stringify([lesson.id, translationModel, settings.llm_model])}
                        tokens={tokens} text={lesson.text} start={start} end={end}
                        reading={showPinyin ? tableReading : undefined} gloss={showGloss} answers={translations.answers}
                        row={(i, meaning) => tokenPart(i, tokens[i].t, meaning).node} />
                    : renderParagraphs(start, end)} />
                </div>
              );
            })}
            {virtualScroll && <div ref={bottomSpacerRef} className="virtual-spacer" style={{ height: bottomSpacerHeight }} aria-hidden="true" />}
          </>
        )
        : basePages.map((segment) => {
          const { start, end } = segment;
          const contains = (index: number) => index >= start && index < end;
          const selected = range && range.a < end && range.b >= start ? range : null;
          const currentChunk = chunkMode && start === pr.start;
          return <ReadingSlice key={start} values={[
            tokens, measuredTokens, end, lang, terms, phraseCover, chineseStudy, showPinyin, showGloss, annotations, pinyinOnly, pinyinSyllableDots, review.version,
            blurKnown, inlineEnabled, clickKnownCycle, hoverEnabled, inline.pins, keepHoverTranslations ? retainedHover : undefined,
            glowKeys, selected, tutorSentenceRange, contains(resumeAt) ? resumeAt : -1,
            clickedHover.current && contains(clickedHover.current.index) ? clickedHover.current.index : undefined,
            hoverIndex !== undefined && contains(hoverIndex) ? hoverIndex : undefined,
            hoverIndex !== undefined && contains(hoverIndex) ? hoverMeaning : undefined,
            studyFocus !== null && contains(studyFocus) ? studyFocus : null,
            contains(cursor) ? cursor : -1, highlightWord, highlightParagraph, chunkMode, showChunkNotes, revealChunkNotes,
            chunkMode ? breakdown.get(segmentText(segment)) : null, currentChunk,
            currentChunk && breakdown.error, currentChunk && breakdown.stopped, currentChunk && breakdown.pending,
          ]} draw={() => <div className="reader-chunk-segment">{renderChunkSegment(segment)}</div>} />;
        })}
    </div>
  );
  const selectedWord = selection ? pageWordKey(selection.surface, selection.sentence, selection.before.length) : null;
  const selectedPage = selection ? basePages[pageOfToken(basePages, selection.tokenIndex)] : undefined;
  const selectedChunks = breakdown.get(segmentText(selectedPage));
  const chunkStart = selection ? tokens[selection.tokenIndex].s - (tokens[selectedPage?.start ?? 0]?.s ?? 0) : -1;
  const passageChunk = selectedChunks?.find((chunk) => chunk.start <= chunkStart && chunkStart < chunk.end);
  const saveClipFor = async (key: string, surface: string, a: number, b: number, definition: string, automatic = false) => {
    const player = playerRef.current;
    if (!lesson.media_path || !player || !key) return;
    const [first, last] = sentenceBounds(tokens, a);
    const sentence = b < last ? player.phraseTime(first, last, true) : null;
    const preferSentence = !!sentence && sentence.end - sentence.start <= 6;
    const bounds = preferSentence ? [first, last] as const : a === b ? phraseRange(a) : [a, b + 1] as const;
    const clip = preferSentence ? sentence : bounds && player.phraseTime(...bounds);
    if (!bounds || !clip) {
      if (!automatic) toast(t("Aucun audio minuté ici.", "No timed audio here."));
      return;
    }
    const [left, right] = bounds;
    const text = displayText(lesson.text.slice(tokens[left].s, tokens[right - 1].e), lang).replace(/\s+/g, " ").trim();
    const setting = `training_deck_${lang}`;
    const deck = readTrainingDeck(useApp.getState().settings[setting]);
    const previous = deck[key] ?? {};
    const recordings = lessonClips(previous);
    if (automatic && recordings.length && settings.auto_save_more_word_audio !== "1") return;
    if (automatic && recordings.some((saved) => saved.lessonId === lesson.id && saved.token === a &&
        saved.start === clip.start && saved.end === clip.end)) return;
    if (!automatic && !termsRef.current[key]) setStatus(key, 1, { context: text, translation: definition });
    deck[key] = withLessonClip({
      ...previous,
      definition: previous.definition || termsRef.current[key]?.translation || definition || undefined,
    }, { ...clip, lessonId: lesson.id, token: a, text, highlight: surface });
    try {
      await setSetting(setting, JSON.stringify(deck));
      if (!automatic) toast(t("Expression audio enregistrée dans Entraînement", "Audio phrase saved to Training"));
    } catch (error) {
      toast(errorText(error), "error");
    }
  };
  const saveClip = (definition: string) => {
    if (selection && range) void saveClipFor(selection.key, selection.surface, range.a, range.b, definition);
  };
  autoSaveClip.current = (index) => {
    const token = tokens[index];
    if (settings.auto_save_word_audio === "1" && token?.w) {
      void saveClipFor(token.k, displayText(token.t, lang), index, index, "", true);
    }
  };
  const openPageQuiz = lang === "zh" ? () => { playerRef.current?.pause(); setPageQuiz(true); } : undefined;
  const exploreWord = (word: string, context?: string) => {
    const chat = useChat.getState();
    const question = context
      ? t(`Comment « ${word} » est-il utilisé dans la phrase « ${context} » ?`, `How is “${word}” used in the sentence “${context}”?`)
      : t(`Comment utilise-t-on « ${word} » ?`, `How is “${word}” used?`);
    setAside("chat");
    void chat.forLesson({ id: lesson.id, title: lesson.title, lang }).then(() => {
      if (useApp.getState().lessonId !== lesson.id) return;
      const { draft, setDraft, focus } = useChat.getState();
      setDraft(draft.trim() ? `${draft.trimEnd()}

${question}` : question);
      focus();
    });
  };

  const passiveWordPanel = hoverPreview && aside === "word" && hoverIndex !== selection?.tokenIndex
    ? <HoverTranslationPanel word={hoverPreview.target.word} lang={lang} meaning={hoverPreview.meaning} pending={hoverPreview.pending} />
    : lanternActive && aside === "word" && !selection && !floating
      ? <LanternWordPanel
          word={lanternActive.word}
          lang={lang}
          sentence={lanternActive.sentence}
          offset={lanternTutorOffset}
          preparedTutor={tutor.answers[pageWordKey(lanternActive.word, lanternActive.sentence, lanternTutorOffset)]}
          reading={lanternActive.reading}
          pinyinPrimary={pinyinOnly}
          meaning={lanternActive.meaning}
          provisionalMeaning={lanternActive.provisionalMeaning}
          pending={lanternActive.pending}
          status={statusOf(lanternActive.key)}
          homophones={lanternHomophones}
          sentenceOpen={lanternSentenceOpen}
          onToggleSentence={() => setLanternSentenceOpen((v) => !v)}
          onStatus={(next) => setStatus(
            lanternActive.key,
            next,
            next === 1 ? { translation: lanternActive.meaning, context: lanternActive.sentence } : undefined,
          )}
          onInspect={() => select(lanternActive.index, lanternActive.index, false)}
        />
      : undefined;
  const clickedPreview = selection && clickedHover.current?.index === selection.tokenIndex ? clickedHover.current : null;
  const wordPanel = (
    <WordPanel
      lang={lang}
      compact={floating}
      onDock={floating ? togglePanel : undefined}
      terms={terms}
      onSavedExpression={(term) => {
        if (useApp.getState().lessonId === lesson.id) setTerms((previous) => ({ ...previous, [term.term]: previous[term.term] ?? term }));
      }}
      onExplore={exploreWord}
      sel={selection}
      term={selection ? terms[selection.key] : undefined}
      preparedTutor={selectedWord ? tutor.answers[selectedWord] : undefined}
      encounters={selection?.words === 1 && encounter?.lesson === lesson.id && encounter.index === selection.tokenIndex ? encounter.count : undefined}
      mandarinReading={selectedPinyin}
      pinyinPrimary={pinyinOnly}
      pinyinCorrection={selectedReading?.correction}
      preparedTranslation={selection?.words === 1
        ? clickedPreview?.answer
          ?? (clickedPreview || (terms[selection.key]?.status ?? 0) < 4
            ? translations.answers[pageWordKey(selection.surface, selection.sentence, selection.before.length)] : undefined)
        : undefined}
      localWordLookup={translationEngine === "chatgpt"}
      batchLookup={translationEngine === "chatgpt" && selection?.words === 1 && (!!clickedPreview || (terms[selection.key]?.status ?? 0) < 4)}
      shareWordRequest={(inlineEnabled || !!clickedPreview) && selection?.words === 1}
      passageChunk={passageChunk}
      onSaveClip={lesson.media_path && lesson.timings && selection && selection.words <= EXPR_MAX_WORDS ? saveClip : undefined}
      onCopyPage={pr.start < pr.end ? () => void copyPage() : undefined}
      onPreloadWhole={tokens.length ? (translations.wholeLesson ? translations.stop : translations.startWholeLesson) : undefined}
      wholePreloadActive={translations.wholeLesson}
      wholePreloadDisabled={!tokens.length || translations.progress?.stopping || (!translations.wholeLesson && !!translations.progress?.running) || !!activeTutor}
      sentenceTutorOpen={sentenceTutorOpen}
      onToggleSentenceTutor={setSentenceTutorOpen}
      onSelectChunkText={selectChunkInSentence}
      onStatus={(key, status, definition, context) => {
        const fill = status > 0 && definition && !termsRef.current[key]?.translation;
        setStatus(key, status, fill ? { translation: definition, context } : undefined);
      }}
      onTranslation={onTranslation}
      onSelectPhrase={(a, b) => select(a, b)}
      onClose={() => setRange(null)}
    />
  );
  const copyPage = async () => {
    if (!pageText) return;
    try {
      await navigator.clipboard.writeText(pageText.trim());
      toast(t("Texte de la page copié", "Page text copied"), "light");
    } catch {
      toast(t("La copie n’a pas abouti.", "Couldn’t copy the page."), "error");
    }
  };

  // Show "Back to current" as soon as browsing detaches follow (or when the spoken word is off-screen / on another page).
  const cursorPage = cursor >= 0 ? pageOfToken(pages, cursor) : -1;
  const effectiveAway = cursor < 0 || cinema || complete ? 0
    : paged && cursorPage !== page ? (cursorPage > page ? 1 : -1)
    : away;

  const showBackToCurrent = cursor >= 0 && !cinema && !complete && (isBrowsing || effectiveAway !== 0);

  const jumpToTimelineEvent = (offset: number) => {
    const index = tokens.findIndex((token) => token.w && token.e > offset);
    if (index < 0) return;
    if (virtualScroll) {
      setPage(pageOfToken(pages, index));
      jumpToScrollToken(index);
    } else {
      goPage(pageOfToken(pages, index));
    }
    setRange(null);
    setFollowMode("browsing");
    studyStartAtViewport.current = false;
    pendingStudyScroll.current = index;
    keepTok.current = index;
    anchorRef.current.want = index;
    setStudyFocus(index);
    if (floating) setAside("word");
  };
  const timelineToken = studyFocus ?? range?.a ?? (mediaPlaying && followModeRef.current === "following" ? cursor
    : timelineScroll?.lesson === lesson.id ? timelineScroll.token : paged ? pr.start : keepTok.current);
  const readingOffset = timelineToken >= pr.start && timelineToken < pr.end ? tokens[timelineToken]?.s ?? pageStart : pageStart;
  const timelinePanel = () => <TimelinePanel key={lesson.id} source={lesson.text}
    pageStarts={chatPageStarts} page={page} readingOffset={readingOffset}
    length={timelineLength} current={timeline.current} onRegenerate={timeline.regenerate}
    onLength={(length) => setTimelineChoice({ id: lesson.id, length })}
    showPreviews={timelinePreviews}
    onShowPreviews={(show) => void setSetting("timeline_event_previews", show ? "1" : "0").catch((error) => toast(errorText(error), "error"))}
    onJump={jumpToTimelineEvent}
    onClose={floating ? () => setAside("word") : undefined} />;

  const followPill = (
    <button
      key="follow"
      type="button"
      className="follow-pill er-back-to-current"
      onClick={catchUp}
      title={t("Revenir au passage lu", "Return to the current playback position")}
    >
      {t("Revenir à la lecture", "Back to current")}
    </button>
  );

  const turnProps = {
    custom: turn * flip,
    variants: TURN,
    initial: "enter",
    animate: "center",
    exit: "exit",
    transition: { duration: reducedMotion ? 0 : 0.32, ease: [0.2, 0.8, 0.2, 1] },
    onAnimationComplete: (phase: string) => {
      if (phase === "center" && (cursorNow.current >= 0 || pendingSeekFollowRef.current || scrollRef.current || inlineEnabled)) setRelayout((n) => n + 1);
    },
  } as const;

  const hasBottomPlayer = !!lesson.media_path || (settings.reader_read_aloud === "1" && ttsAvailable());

  const topPageControls = !hasBottomPlayer && !cinema ? (
    <div className="milah-top-page-pill no-drag" role="group" aria-label={t("Pages de la leçon", "Lesson pages")}>
      {pages.length > 1 && <span className="num player-page-number" title={t("Page actuelle", "Current page")}>{page + 1} / {pages.length}</span>}
      <button
        type="button"
        className="icon-btn page-finish"
        onClick={finishPage}
        disabled={illum}
        aria-label={finishLabel}
        title={paged ? `${finishLabel} · ${hint}` : finishLabel}
        data-tour="finish"
      >
        <Icon name="read" size={16} />
      </button>
    </div>
  ) : null;

  const pageControls = (
    <div className="player-page-controls" role="group" aria-label={t("Pages de la leçon", "Lesson pages")}>
      {paged && pages.length > 1 && (pages.length <= MAX_DOTS ? (
        <div className="page-dots">
          {pages.map((_, i) => (
            <button key={i} type="button" className={i === page ? "on" : i < page ? "done" : ""}
              aria-current={i === page ? "page" : undefined} aria-label={t(`Page ${i + 1}`, `Page ${i + 1}`)}
              title={t(`Page ${i + 1}`, `Page ${i + 1}`)} onClick={() => goPage(i)} />
          ))}
        </div>
      ) : (
        <div className="page-rail" aria-hidden="true">
          <i style={{ width: `${((page + 1) / pages.length) * 100}%` }} />
        </div>
      ))}
      {pages.length > 1 && <span className="num player-page-number" title={t("Page actuelle", "Current page")}>{page + 1} / {pages.length}</span>}
      <button type="button" className="icon-btn page-finish" onClick={finishPage} disabled={illum}
        aria-label={finishLabel} title={paged ? `${finishLabel} · ${hint}` : finishLabel} data-tour="finish">
        <Icon name="read" size={21} />
      </button>
    </div>
  );

  // flèches du mode pages : la précédente et la suivante, de part et d'autre du texte
  const arrow = (side: "left" | "right") => {
    const forward = (side === "right") === !li.rtl;
    const target = page + (forward ? 1 : -1);
    // dernière page d'un chapitre : la flèche mène au chapitre suivant du livre
    const chapter = forward && target === pages.length && !!nextChapter;
    const off = target < 0 || (target >= pages.length && !chapter);
    return (
      <button
        className={`leaf-arrow ${side} ${off ? "off" : ""}`}
        onClick={() => goPage(target)}
        disabled={off}
        aria-label={chapter ? t("Chapitre suivant", "Next chapter") : forward ? t("Page suivante", "Next page") : t("Page précédente", "Previous page")}
        title={
          chapter
            ? t("Chapitre suivant (sans marquer les mots)", "Next chapter (without marking words)")
            : forward
              ? t("Page suivante (sans marquer les mots)", "Next page (without marking words)")
              : t("Page précédente", "Previous page")
        }
      >
        <span className="leaf-arrow-glow" />
        <Icon name={side} size={30} stroke={1.5} />
      </button>
    );
  };

  const headerTitle = pl && isBook(pl) ? pl.name : lesson.title;
  const toggleCompleted = async () => {
    try {
      const nextCompleted = !lesson.completed;
      await api().lessonUpdate(lesson.id, { completed: nextCompleted });
      setData((d) => (d?.lesson.id === lesson.id ? { ...d, lesson: { ...d.lesson, completed: nextCompleted } } : d));
      bump();
      toast(nextCompleted ? t("Marquée comme terminée", "Marked as completed") : t("Marquée comme non lue", "Marked as unread"), "light");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  return (
    <div
      ref={rootRef}
      data-lantern-style={lanternStyle}
      data-text-align={textAlign}
      data-browsing={isBrowsing ? "1" : "0"}
      className={`reader er-reader ${cinema ? "cinema" : ""} ${floating ? "wp-floating" : ""} ${contentsOpen && !compactContents ? "er-contents-open" : ""} ${look.className}${chunkMode && settings.chunk_boundaries === "plain" ? " chunk-plain" : ""}`}
      style={{ ...look.style, "--chunk-size": `${chunkSize}px` } as React.CSSProperties}
    >
      <div className="reader-col" ref={colRef}>
        <div className="reader-top er-header drag" data-tauri-drag-region>
          <div className="er-header-left no-drag">
            <button
              type="button"
              className="er-header-icon"
              onClick={() => (pl && !isBook(pl) ? openPlaylist(pl.id) : go("library"))}
              aria-label={pl && !isBook(pl) ? t("Retour à la playlist", "Back to the playlist") : t("Retour à la bibliothèque", "Back to the library")}
              title={pl && !isBook(pl) ? t(`Retour à « ${pl.name} »`, `Back to “${pl.name}”`) : t("Retour à la bibliothèque", "Back to the library")}
            >
              <Icon name="left" size={18} stroke={1.6} />
            </button>
            <button
              type="button"
              className={`er-header-btn er-contents-toggle${contentsOpen ? " on" : ""}`}
              onClick={toggleContents}
              aria-expanded={contentsOpen}
              aria-label={t("Sommaire", "Contents")}
            >
              <Icon name="rows" size={16} stroke={1.6} />
              <span>{t("Sommaire", "Contents")}</span>
            </button>
          </div>

          <span className="er-header-title" data-tauri-drag-region title={headerTitle}>
            {headerTitle}
          </span>

          <div className="er-header-right no-drag">
            <AnimatePresence initial={false}>
              {isVideo && !videoShown && !cinema && (
                <motion.span
                  key="video-back"
                  className="video-back no-drag"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.14 } }}
                  transition={{ type: "spring", stiffness: 420, damping: 30 }}
                >
                  <button type="button" className="er-header-btn" onClick={() => showVideo(true)} aria-label={t("Afficher la vidéo", "Show the video")} title={t("Afficher la vidéo (V)", "Show the video (V)")}>
                    <Icon name="video" size={15} /> <span>{t("Vidéo", "Video")}</span>
                  </button>
                </motion.span>
              )}
            </AnimatePresence>
            {topPageControls}
            {lang === "zh" && (
              <div className="look-anchor no-drag">
                <button
                  type="button"
                  className={`er-header-btn pinyin-mode-btn milah-lang-tool-btn${openTool === "lang" || pinyinOnly || chineseBeginner ? " on" : ""}`}
                  data-reader-lang
                  aria-expanded={openTool === "lang"}
                  aria-label={t("Options du mandarin", "Mandarin script options")}
                  onClick={() => toggleTool("lang")}
                  title={t("Écriture chinoise (P bascule pinyin et caractères)", "Mandarin script (P switches Pinyin & Characters)")}
                >
                  <Icon name="languages" size={15} />
                  <span>{pinyinOnly ? "Pinyin" : chineseBeginner ? t("Débutant", "Study") : "汉字"}</span>
                </button>
                <MandarinLanguageMenu open={openTool === "lang"} onClose={closeTool} onModeChange={chooseMandarinMode} />
              </div>
            )}
            <div className="look-anchor no-drag">
              <button
                type="button"
                className={`er-header-btn er-customize-btn${openTool === "appearance" ? " on" : ""}`}
                data-tour="display"
                data-reader-display
                onClick={() => toggleTool("appearance")}
                aria-expanded={openTool === "appearance"}
                aria-label={t("Personnaliser l'apparence", "Customize appearance")}
              >
                <span className="er-aa" aria-hidden="true">AA</span>
                <span>{t("Personnaliser", "Customize")}</span>
              </button>
              <DisplayMenu open={openTool === "appearance"} onClose={closeTool} lang={lang} />
            </div>
            <div className="look-anchor no-drag">
              <button
                type="button"
                className={`er-header-icon${openTool === "options" ? " on" : ""}`}
                data-reader-options
                onClick={() => toggleTool("options")}
                aria-expanded={openTool === "options"}
                aria-label={t("Options de lecture", "Reading options")}
                title={t("Options de lecture", "Reading options")}
              >
                <Icon name="sliders" size={16} />
              </button>
              <ReaderOptionsMenu open={openTool === "options"} onClose={closeTool} media={!!lesson.media_path} lang={lang} />
            </div>
            <PagePreloadMenu
              key={lesson.id}
              open={openTool === "ai"}
              onOpenChange={(next) => setOpenTool(next ? "ai" : null)}
              hasText={!!pageText.trim()}
              lang={lang}
              review={review}
              audioBusy={audioBusy}
              onAudioHost={setPlaybackHost}
              translationEngine={translationEngine}
              paged={paged}
              translationModel={translationModel}
              tutor={tutor}
              onAiSettings={() => useApp.getState().openSettings("ai")}
              translations={{
                progress: translations.progress,
                stop: translations.stop,
                enabled: translations.enabled,
                savedCount: translationCount,
                start: translations.start,
                saveCount: (count) => {
                  void setSetting("translation_preload_ahead", String(count)).catch((error) => toast(errorText(error), "error"));
                },
              }}
            />
            <div className="look-anchor no-drag" ref={overflowRef}>
              <button
                type="button"
                className={`er-header-icon${openTool === "overflow" ? " on" : ""}`}
                data-reader-overflow
                onClick={() => toggleTool("overflow")}
                aria-expanded={openTool === "overflow"}
                aria-label={t("Plus d'actions", "More actions")}
                title={t("Plus d'actions", "More actions")}
              >
                <Icon name="more" size={17} />
                {chatBusy && <span className="page-ai-busy" aria-hidden="true" />}
              </button>
              {openTool === "overflow" && (
                <div className="er-overflow-menu" role="menu" aria-label={t("Actions de la leçon", "Lesson actions")}>
                  <button type="button" role="menuitem" onClick={() => { closeTool(); setFindOpen(true); window.setTimeout(() => findInputRef.current?.focus(), 0); }}>
                    <Icon name="search" size={15} /> <span>{t("Rechercher dans le texte", "Find in text")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => { closeTool(); toggleBookmark(); }}>
                    <Bookmark size={15} strokeWidth={1.6} fill={activeBookmark ? "currentColor" : "none"} /> <span>{activeBookmark ? t("Retirer le signet ici", "Remove bookmark here") : t("Ajouter un signet ici", "Bookmark current spot")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => {
                    closeTool();
                    setContentsTab("bookmarks");
                    if (compactContents) setOverlayContentsOpen(true);
                    else if (!contentsOpen) void setSetting("reader_contents_open", "1");
                  }}>
                    <Bookmark size={15} strokeWidth={1.6} /> <span>{t("Signets", "Bookmarks")}{bookmarks.length ? ` (${bookmarks.length})` : ""}</span>
                  </button>
                  <div className="er-menu-sep" role="separator" />
                  <button type="button" role="menuitem" onClick={() => { closeTool(); setAside(aside === "chat" && floating ? "word" : "chat"); }}>
                    <Icon name="chat" size={15} /> <span>{t("Chat sur la leçon", "Lesson chat")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => { closeTool(); setAside(aside === "timeline" && floating ? "word" : "timeline"); }}>
                    <Icon name="clock" size={15} /> <span>{t("Chronologie", "Timeline")}</span>
                  </button>
                  {!cinema && (
                    <button type="button" role="menuitem" onClick={() => { closeTool(); togglePanel(); }}>
                      <Icon name="panel" size={15} /> <span>{floating ? t("Fixer le panneau du mot", "Dock word panel") : t("Panneau du mot flottant", "Float word panel")}</span>
                    </button>
                  )}
                  {isVideo && (
                    <button type="button" role="menuitem" onClick={() => { closeTool(); showVideo(!videoShown); }}>
                      <Icon name={videoShown ? "audio" : "video"} size={15} /> <span>{videoShown ? t("Afficher l'audio uniquement", "Display audio only") : t("Afficher la vidéo", "Show video")}</span>
                    </button>
                  )}
                  <div className="er-menu-sep" role="separator" />
                  <button type="button" role="menuitem" onClick={() => { closeTool(); void addToPlaylist(); }}>
                    <Icon name="plus" size={15} /> <span>{t("Ajouter à une playlist", "Add to collections")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => { closeTool(); void toggleCompleted(); }}>
                    <Icon name="read" size={15} /> <span>{lesson.completed ? t("Marquer comme non lu", "Mark as unread") : t("Marquer comme terminé", "Mark as completed")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => { closeTool(); setSimplify(true); }}>
                    <Icon name="layers" size={15} /> <span>{t("Simplifier le texte", "Simplify text")}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => { closeTool(); void changeCover(); }}>
                    <Icon name="image" size={15} /> <span>{t("Changer la couverture", "Change cover")}</span>
                  </button>
                  <div className="er-menu-sep" role="separator" />
                  <button type="button" role="menuitem" onClick={() => { closeTool(); setRenameDraft(lesson.title); setRenameOpen(true); }}>
                    <Icon name="edit" size={15} /> <span>{t("Renommer", "Rename")}</span>
                  </button>
                  <button type="button" role="menuitem" className="danger" onClick={() => { closeTool(); void removeLesson(); }}>
                    <Icon name="trash" size={15} /> <span>{t("Supprimer", "Delete")}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {findOpen && (
          <div className="er-find-bar no-drag" role="search" aria-label={t("Rechercher dans le texte", "Find in text")}>
            <Icon name="search" size={14} />
            <input
              ref={findInputRef}
              type="search"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
                else if (e.key === "Escape") { e.preventDefault(); setFindOpen(false); setFindQuery(""); }
              }}
              placeholder={t("Rechercher dans la leçon…", "Find in text…")}
              aria-label={t("Rechercher dans le texte", "Find in text")}
            />
            <span className="er-find-count num">
              {findQuery.trim() ? `${findMatches.length ? (findMatchIdx % findMatches.length) + 1 : 0}/${findMatches.length}` : ""}
            </span>
            <button type="button" className="er-find-nav" disabled={!findMatches.length} onClick={() => stepFind(-1)} aria-label={t("Résultat précédent", "Previous match")}>
              <Icon name="left" size={14} />
            </button>
            <button type="button" className="er-find-nav" disabled={!findMatches.length} onClick={() => stepFind(1)} aria-label={t("Résultat suivant", "Next match")}>
              <Icon name="right" size={14} />
            </button>
            <button type="button" className="er-find-nav" onClick={() => { setFindOpen(false); setFindQuery(""); }} aria-label={t("Fermer la recherche", "Close find")}>
              <Icon name="close" size={14} />
            </button>
          </div>
        )}

        <div className="er-stage">
          <ReaderContentsSidebar
            open={contentsOpen && !cinema}
            overlay={compactContents}
            tab={contentsTab}
            onTabChange={setContentsTab}
            lesson={lesson}
            pl={pl}
            tokens={tokens}
            pages={pages}
            currentPage={page}
            bookmarks={bookmarks}
            onSelectLesson={(id) => openLesson(id, pl ? { playlist: pl.id, autoplay: !!playerRef.current?.isPlaying() } : undefined)}
            onJumpToken={jumpToToken}
            onJumpBookmark={jumpToBookmark}
            onRemoveBookmark={removeBookmark}
            onClose={() => setOverlayContentsOpen(false)}
          />

          <div className="er-main-pane">
        {isVideo && (
          <VideoStage
            key={`stage-${lesson.id}`}
            lesson={lesson}
            tokens={tokens}
            terms={terms}
            cursor={cursor}
            playing={mediaPlaying}
            onHost={setVideoHost}
            onToggle={() => playerRef.current?.toggle()}
            onWordContextMenu={onWordContextMenu}
            onWord={(i) => {
              // la vidéo s'arrête sur le mot touché ; il ne se fait entendre que si elle était déjà en pause
              const wasPlaying = !!playerRef.current?.isPlaying();
              playerRef.current?.pause();
              lookupWord(i, wasPlaying ? false : 0);
            }}
            onVideoReady={(path) => setData((d) => (d?.lesson.id === lesson.id ? { ...d, lesson: { ...d.lesson, video_path: path } } : d))}
            cinema={cinema}
            setCinema={setCinema}
            hidden={!videoShown && !cinema}
            onClose={() => showVideo(false)}
          />
        )}

        {paged ? (
          <div className={`reader-leaves${annotationSpacing ? " annotation-gutter" : ""}${timelineAnchors.length ? " has-timeline-margin" : ""}`} onWheel={onSwipe} onPointerDown={onVoidDown} {...touchProps}>
            {arrow("left")}
            <div className="leaf">
              <div className="leaf-view"
                ref={setLeafView}
                onScroll={onReaderScroll}
                onWheelCapture={onManualScroll}
                onTouchMoveCapture={onManualScroll}>
                {/* composition des pages : copie invisible du titre et de la page, mêmes styles */}
                <div className="leaf-ghost" ref={ghostRef} aria-hidden="true" inert>
                  {header}
                </div>
                <div className={`page leaf-measure ${markClass}${chineseStudy ? studyClass : ""}${chunkMode ? " chunk-page" : ""}${annotationSpacing ? " annotation-spacing" : ""}`} ref={measureRef} lang={readLang} dir={li.rtl ? "rtl" : undefined} aria-hidden="true" />
                <AnimatePresence mode="wait" initial={false} custom={turn * flip}>
                  <motion.div key={page} className="leaf-page" {...turnProps}>
                    {page === 0 && header}
                    {pageEl}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
            {arrow("right")}
          </div>
        ) : (
          <div className="reader-scroll" ref={scrollRef} onScroll={onReaderScroll} onWheelCapture={onManualScroll} onTouchMoveCapture={onManualScroll} onPointerDown={onVoidDown} {...touchProps}>
            <div className="reader-inner">
              <div ref={headerRef}>{header}</div>

              {pageEl}

            </div>
          </div>
        )}
          </div>
        </div>

        <Player
          key={`player-${lesson.id}-${lesson.media_path ?? ""}`}
          ref={playerRef}
          lesson={lesson}
          tokens={tokens}
          pages={pages}
          page={page}
          paged={paged}
          onPage={onPlayerPage}
          onCursor={setCursor}
          onSeek={onPlayerSeek}
          onAudioBusy={setAudioBusy}
          settingsHost={playbackHost}
          pageControls={cinema || !hasBottomPlayer ? undefined : pageControls}
          followPill={hasBottomPlayer && showBackToCurrent ? followPill : undefined}
          videoHost={videoHost}
          videoOff={isVideo && !videoShown && !cinema}
          onState={onPlayback}
          onResynced={(r) => (r.text ? retext(lesson.id) : setData((d) => (d?.lesson.id === lesson.id ? { ...d, lesson: { ...d.lesson, timings: r.timings, timing_v: r.timing_v } } : d)))}
          onVoiced={(v) => setData((d) => (d?.lesson.id === lesson.id ? { ...d, lesson: { ...d.lesson, ...v, position: 0 } } : d))}
          autoplay={autoplay}
          onFinished={onFinished}
        />

        {floating && passiveWordPanel && hoverIndex !== undefined && (
          <WordFloat col={colRef} page={pageRef} scroller={scrollRef} a={hoverIndex} b={hoverIndex} passive
            layout={`${page}:${relayout}`}>{passiveWordPanel}</WordFloat>
        )}
        <AnimatePresence>
          {floating && aside === "word" && range && selection && !passiveWordPanel && (
            <WordFloat key="word-float" col={colRef} page={pageRef} scroller={scrollRef} a={range.a} b={range.b} layout={`${page}:${pr.start}:${pr.end}:${paged}:${look.size}:${look.lineHeight}:${look.font.id}:${relayout}`}>
              {wordPanel}
            </WordFloat>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {floating && (aside === "chat" || aside === "timeline") && (
            <motion.div
              key={aside}
              className="chat-float"
              role="dialog"
              aria-label={aside === "timeline" ? t("Chronologie", "Timeline") : t("Chat sur la leçon", "Chat about the lesson")}
              initial={{ opacity: 0, x: 10, scale: 0.99 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 8, scale: 0.99 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && !e.defaultPrevented) setAside("word");
              }}
            >
              {aside === "timeline" ? timelinePanel() : <ReaderChat lesson={{ id: lesson.id, title: lesson.title, lang }} onPageQuiz={openPageQuiz} onClose={() => setAside("word")} />}
            </motion.div>
          )}
        </AnimatePresence>

        {!hasBottomPlayer && showBackToCurrent && (
          <div className="follow-slot">
            {followPill}
          </div>
        )}

        <AnimatePresence>
          {upNext && pl && (
            <UpNext
              key={upNext.id}
              next={upNext}
              onGo={() => openLesson(upNext.id, { playlist: pl.id, autoplay: true })}
              onCancel={() => setUpNext(null)}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {complete && reviewWords && (
            <motion.div key="lesson-review" className="complete" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <LessonReview lessonId={lesson.id} lang={lang} words={reviewWords} onBack={() => setReviewWords(null)} onLibrary={() => go("library")}
                onGrade={async ({ term }, known) => {
                  if (known) await resetReviewWord(lang, term, () => saveReaderTerm({ lang, term, status: 0 }));
                  if (useApp.getState().lessonId !== lesson.id) return;
                  reviewedTerms.current.add(term);
                  if (known) {
                    setTerms((previous) => {
                      const next = { ...previous };
                      delete next[term];
                      return next;
                    });
                  }
                }} />
            </motion.div>
          )}
          {complete && !reviewWords && (
            <motion.div key="lesson-complete" className="complete" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <motion.div className="complete-card" initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: "spring", stiffness: 260, damping: 22 }}>
                <div className="burst">
                  {Array.from({ length: 14 }).map((_, i) => (
                    <i key={i} style={{ transform: `rotate(${i * (360 / 14)}deg)` }}>
                      <b style={{ animationDelay: `${0.12 + (i % 4) * 0.05}s` }} />
                    </i>
                  ))}
                  <Orb size={46} />
                </div>
                <h2>{t("Leçon terminée", "Lesson finished")}</h2>
                <p className="muted">{lesson.title}</p>
                <div className="complete-stats">
                  <div>
                    <strong>{formatNumber(complete.read)}</strong>
                    <span>{t("mots lus", "words read")}</span>
                  </div>
                  <div>
                    <strong>{formatNumber(complete.known)}</strong>
                    <span>{t("nouveaux connus", "newly known")}</span>
                  </div>
                  <div>
                    <strong>{formatNumber(complete.lingqs)}</strong>
                    <span>{t("mots étudiés", "words studied")}</span>
                  </div>
                  <div>
                    <strong>
                      <Duration secs={complete.secs} />
                    </strong>
                    <span>{t("temps actif", "active time")}</span>
                  </div>
                </div>
                {streak && streak.current > 0 && (
                  <p className={`complete-streak ${streak.today_done ? "lit" : ""}`}>
                    <Icon name="flame" size={15} />
                    {streak.today_done
                      ? t(
                          `Objectif du jour atteint · ${count(streak.current, "jour", "jours", "", "")} de suite`,
                          `Daily goal reached · ${formatNumber(streak.current)}-day streak`,
                        )
                      : t(
                          `Série de ${count(streak.current, "jour", "jours", "", "")} · encore ${studyTime(Math.max(60, streak.goal_min * 60 - streak.today_secs))} aujourd'hui pour la prolonger`,
                          `${formatNumber(streak.current)}-day streak · ${studyTime(Math.max(60, streak.goal_min * 60 - streak.today_secs))} more today to keep it going`,
                        )}
                  </p>
                )}
                <div style={{ display: "flex", gap: 10 }}>
                  <button className="btn outline lg" onClick={() => go("library")}>
                    {t("Bibliothèque", "Library")}
                  </button>
                  {complete.next ? (
                    <button className="btn primary lg" onClick={() => openLesson(complete.next!, pl ? { playlist: pl.id } : undefined)}>
                      {pl && isBook(pl) ? t("Chapitre suivant", "Next chapter") : t("Leçon suivante", "Next lesson")} <Icon name="forward" size={16} />
                    </button>
                  ) : (
                    <button
                      className="btn primary lg"
                      onClick={() => {
                        // relire, c'est lire encore : les pages comptent de nouveau
                        readToks.current = new Uint8Array(tokens.length);
                        session.current = { read: 0, known: 0, lingqs: 0 };
                        setComplete(null);
                        scrollCommitted.current = 0;
                        if (!paged) scrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
                        goPage(0);
                      }}
                    >
                      {t("Relire", "Read again")}
                    </button>
                  )}
                </div>
                {tokens.some((token) => token.w && (terms[token.k]?.status ?? 0) >= 1 && (terms[token.k]?.status ?? 0) <= 3) && (
                  <button type="button" className="btn soft" onClick={() => {
                    const app = useApp.getState();
                    const queued = new Set(readReviewQueue(app.settings[reviewQueueKey(lang)]).map((card) => card.id));
                    const remaining = lessonReviewWords(lesson.text, tokens, termsRef.current).filter(({ term }) =>
                      !reviewedTerms.current.has(term) && !queued.has(JSON.stringify([lesson.id, term])));
                    if (remaining.length) setReviewWords(remaining);
                    else toast(t("Les cartes de cette leçon ont été révisées ou envoyées.", "This lesson’s cards have already been reviewed or sent to Training."));
                  }}>
                    <Icon name="layers" size={16} /> {t("Réviser les mots à apprendre", "Review Learning words")}
                  </button>
                )}
                <button className="btn danger sm" onClick={() => void removeLesson()}>
                  <Icon name="trash" size={15} />
                  {lesson.kind === "book"
                    ? t("Supprimer le chapitre", "Delete chapter")
                    : lesson.media_path || lesson.video_path
                      ? t("Supprimer l’épisode", "Delete episode")
                      : t("Supprimer la leçon", "Delete lesson")}
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <aside className={`word-panel ${floating ? "away" : ""}`} data-tour={floating ? undefined : "panel"} aria-label={t("Panneau latéral", "Side panel")} aria-hidden={floating || undefined}>
        {!floating && (
          <motion.div
            className="wp-dock"
            initial={dockFade.current ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="wp-top drag" data-tauri-drag-region>
              <AsideTabs value={aside} onChange={setAside} />
            </div>
            <div className="aside-body" hidden={aside !== "word" || !!passiveWordPanel}>
              {wordPanel}
            </div>
            {passiveWordPanel && <div className="aside-body">{passiveWordPanel}</div>}
            {(visitedTabs.timeline || aside === "timeline") && (
              <div className="aside-body" hidden={aside !== "timeline"}>
                {timelinePanel()}
              </div>
            )}
            {(visitedTabs.chat || aside === "chat") && (
              <div className="aside-body" hidden={aside !== "chat"}>
                <ReaderChat lesson={{ id: lesson.id, title: lesson.title, lang }} onPageQuiz={openPageQuiz} />
              </div>
            )}
          </motion.div>
        )}
      </aside>

      {pageQuiz && lang === "zh" && <ChinesePageQuiz key={pageKey} text={lesson.text} tokens={tokens}
        start={pr.start} end={pr.end} terms={terms} onClose={() => setPageQuiz(false)} />}
      <SimplifySheet open={simplify} onClose={() => setSimplify(false)} lessonTitle={lesson.title} text={lesson.text} lang={lang} />
      <AddToPlaylist lesson={adding?.lesson ?? null} all={adding?.all ?? []} onClose={() => setAdding(null)} />
      <Sheet
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title={t("Renommer la leçon", "Rename lesson")}
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setRenameOpen(false)}>{t("Annuler", "Cancel")}</button>
            <button type="button" className="btn primary" onClick={() => void submitRename()}>{t("Enregistrer", "Save")}</button>
          </>
        }
      >
        <form className="import-pane" onSubmit={(e) => { e.preventDefault(); void submitRename(); }}>
          <input
            type="text"
            className="input"
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            autoFocus
            aria-label={t("Nouveau titre", "New title")}
          />
        </form>
      </Sheet>
    </div>
  );
}

function SimplifySheet({ open, onClose, lessonTitle, text, lang }: { open: boolean; onClose(): void; lessonTitle: string; text: string; lang: OpenedLesson["lesson"]["lang"] }) {
  const [level, setLevel] = useState("A2");
  const [out, setOut] = useState("");
  const [state, setState] = useState<"idle" | "run" | "done">("idle");
  const toast = useApp((s) => s.toast);
  const bump = useApp((s) => s.bumpLibrary);
  const openLesson = useApp((s) => s.openLesson);
  const openSettings = useApp((s) => s.openSettings);

  useEffect(() => {
    if (open) {
      setOut("");
      setState("idle");
    }
  }, [open]);

  const run = async () => {
    setState("run");
    setOut("");
    let acc = "";
    try {
      const res = await api().aiSimplify(lang, text, level, (p) => {
        acc += p;
        setOut(acc);
      });
      setOut(res);
      setState("done");
    } catch (e) {
      setState("idle");
      if (isNoModel(e)) {
        onClose();
        openSettings("ai");
      }
      toast(errorText(e), "error");
    }
  };

  const save = async () => {
    const id = await api().lessonCreate({ lang, title: `${lessonTitle} (${level})`, text: out, kind: "simplified", collection: t("Versions simplifiées", "Simplified versions") });
    bump();
    onClose();
    openLesson(id);
  };

  return (
    <Sheet
      open={open}
      onClose={() => state !== "run" && onClose()}
      title={t("Simplifier le texte", "Simplify the text")}
      footer={
        state === "done" ? (
          <>
            <button className="btn ghost" onClick={run}>
              {t("Recommencer", "Start over")}
            </button>
            <button className="btn primary" onClick={save}>
              {t("Créer la leçon simplifiée", "Create the simplified lesson")}
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={run} disabled={state === "run"}>
            <Icon name="sparkle" size={15} /> {state === "run" ? t("Réécriture…", "Rewriting…") : t("Réécrire", "Rewrite")}
          </button>
        )
      }
    >
      <div className="import-pane">
        <p className="muted">
          {t(
            "L'IA réécrit la leçon avec des phrases plus courtes et un vocabulaire plus courant, en gardant le sens. Une nouvelle leçon est créée : l'originale reste intacte.",
            "The AI rewrites the lesson with shorter sentences and more common vocabulary, keeping the meaning. A new lesson is created: the original stays intact.",
          )}
        </p>
        <div className="field">
          <span className="label">{t("Niveau visé", "Target level")}</span>
          <div style={{ display: "flex", gap: 8 }}>
            {LEVELS.map((l) => (
              <button key={l.id} className={`chip ${level === l.id ? "on" : ""}`} onClick={() => setLevel(l.id)} disabled={state === "run"}>
                {l.label} · {l.hint}
              </button>
            ))}
          </div>
        </div>
        {(state !== "idle" || out) && <div className="simplify-out">{out || "…"}</div>}
      </div>
    </Sheet>
  );
}

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  List,
  Loader2,
  Pause,
  Pin,
  PinOff,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Type,
  X,
} from "lucide-react";
import { annotatedLineHeightPx, playbackRates, readerGlossSize } from "../lib/reading";
import { resolveClickKnownCycle } from "../views/reader/clickKnownCycle";
import { LanternSpring } from "../views/reader/lanternSpring";
import { playbackTiming } from "../views/reader/playbackTiming";
import {
  continuousTarget,
  ReaderScrollDriver,
  shouldAutoReattach,
  tokenVisibility,
  type ScrollFollowState,
} from "../views/reader/readerScroll";
import { compactWordGloss } from "../views/reader/wordGloss";
import { MOBILE_FONT_STACKS, MobileAppearanceControls } from "./MobileAppearanceControls";
import { MobileFloatingCard, MobileSheet, useEdgeSwipeBack } from "./components/MobileGlass";
import { pinKey, termKey } from "./db";
import { fetchAndCacheLessonAudio, getCachedLessonAudio } from "./syncClient";
import {
  decodeLessonTokens,
  displayText,
  extractSentence,
  groupTokensIntoParagraphs,
  isRtlLang,
  pageOfToken,
  paginate,
  type ParagraphBlock,
} from "./tokens";
import type {
  LineSpacingPreset,
  MobileInlinePinRecord,
  MobileLessonRecord,
  MobileTermRecord,
  ReaderPrefs,
  SyncStatusState,
  SyncConfig,
} from "./types";

const LINE_SPACING_PREFERRED: Record<LineSpacingPreset, number> = {
  compact: 1.52,
  comfortable: 1.85,
  airy: 2.2,
};

const MEDIA_PLAYBACK_RATES = playbackRates(true).map(Number);
const LANTERN_LEAD = 0.06;
const AUDIO_KINDS = new Set(["audio", "podcast", "song", "video"]);
const META_GLOSS_RE =
  /^(compound of|inflection of|plural of|singular of|feminine |masculine |diminutive of|augmentative of|superlative of|comparative of|past participle|present participle|active participle|passive participle|gerund of|imperative of|indicative |subjunctive |conditional |first-person|second-person|third-person|1st |2nd |3rd |alternative (form|spelling) of|alternative |archaic form of|obsolete form of|dated form of|defective spelling|excessive spelling|plene spelling|ktiv male|ktiv haser|contraction of|apocopic form of|ellipsis of|form of |variant of |participle of|to-infinitive|bare infinitive|infinitive construct|infinitive absolute|infinitive of|construct state|plural construct|singular construct|vav-consecutive|noun-from-verb|verbal noun of|action noun of|syllabic abbreviation of|abbreviation of|acronym of|initialism of|reflexive of|simple past of|past tense of|present tense of|future tense of|used in |see )/i;

function isStaleOrVerboseGloss(raw: string): boolean {
  const s = raw.trim();
  if (!s) return true;
  if (META_GLOSS_RE.test(s)) return true;
  if (s.startsWith("(object)")) return false;
  return /[()[\]:;]/.test(s) || /\s+or\s+/i.test(s) || s.length > 24;
}

function cleanDisplayGloss(raw: string): string {
  const s = raw.trim();
  if (!s || META_GLOSS_RE.test(s)) return "";
  if (s.startsWith("(object)")) return s;
  const noParens = s.replace(/\([^)]*\)/g, "").replace(/\[[^\]]*\]/g, "");
  let first = noParens.split(/[;:—–]/)[0]?.trim().replace(/[.,;:!]+$/, "").trim() ?? "";
  const orSplit = first.split(/\s+or\s+|\s+\/\s+/i)[0]?.trim();
  if (orSplit) first = orSplit;
  if (!first || META_GLOSS_RE.test(first)) return "";
  return first;
}

function resolveDisplayedPinGloss(
  pinTranslation: string,
  glossInfo?: { g?: string; src?: string },
): string {
  const live = glossInfo?.g?.trim() || "";
  // Contextual AI preload/context/tutor always upgrades earlier offline dictionary pins.
  if (live && glossInfo?.src !== "dict" && !META_GLOSS_RE.test(live)) {
    return live;
  }
  const pinClean = pinTranslation.trim();
  if (isStaleOrVerboseGloss(pinClean) && live && !META_GLOSS_RE.test(live)) {
    return live;
  }
  return cleanDisplayGloss(pinClean) || (live && !META_GLOSS_RE.test(live) ? live : "");
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function readSavedAudioPos(uid: string): number {
  try {
    const raw = window.localStorage.getItem(`milah:audioPos:${uid}`);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeSavedAudioPos(uid: string, seconds: number): void {
  try {
    const key = `milah:audioPos:${uid}`;
    if (!Number.isFinite(seconds) || seconds <= 1) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, seconds.toFixed(1));
    }
  } catch {
    // ignore storage restrictions
  }
}

interface ParagraphProps {
  block: ParagraphBlock;
  lang: string;
  lessonUid: string;
  glosses: MobileLessonRecord["glosses"];
  termsByKey: Map<string, MobileTermRecord>;
  pinsByKey: Map<string, MobileInlinePinRecord>;
  showInlineTranslations: boolean;
  showPinyin: boolean;
  isChinese: boolean;
  selectedIndexInBlock: number | null;
  resumeAnchorInBlock: number | null;
  /** Monotonic per-paragraph version so tapping one word re-renders ONLY affected paragraphs in O(1). */
  version: number;
}

const ReaderParagraph = memo(function ReaderParagraph({
  block,
  lang,
  lessonUid,
  glosses,
  termsByKey,
  pinsByKey,
  showInlineTranslations,
  showPinyin,
  isChinese,
  selectedIndexInBlock,
  resumeAnchorInBlock,
}: ParagraphProps) {
  return (
    <p className="m-para" data-para={block.index}>
      {block.tokens.map(({ token, index }) => {
        if (!token.w) {
          return (
            <span key={index} className="m-nw">
              {displayText(token.t, lang)}
            </span>
          );
        }
        const saved = termsByKey.get(termKey(lang, token.k));
        const status = saved && !saved.deleted ? saved.status : 0;
        const pin = pinsByKey.get(pinKey(lessonUid, token.s));
        const glossInfo = glosses?.[token.s];
        const displayedGloss =
          showInlineTranslations && status !== 4 && status !== 5 && pin && !pin.deleted && pin.translation
            ? resolveDisplayedPinGloss(pin.translation, glossInfo)
            : "";
        const showReading = isChinese && showPinyin && glossInfo?.r;
        const isSelected = selectedIndexInBlock === index;
        const isResume = resumeAnchorInBlock === index;
        const surface = displayText(token.t, lang);

        return (
          <span
            key={index}
            className={isResume ? "m-word is-resume-anchor" : "m-word"}
            data-tok={index}
            data-status={status}
            data-selected={isSelected || undefined}
          >
            {showReading && <span className="m-word-pinyin">{glossInfo?.r}</span>}
            {surface}
            {displayedGloss && (
              <span className="m-word-gloss" dir="ltr" data-pin-ts={pin?.updated_at || 0}>
                {displayedGloss}
              </span>
            )}
          </span>
        );
      })}
    </p>
  );
});

interface Props {
  syncConfig: SyncConfig | null;
  lesson: MobileLessonRecord;
  chapters: MobileLessonRecord[];
  termsByKey: Map<string, MobileTermRecord>;
  pinsByKey: Map<string, MobileInlinePinRecord>;
  remoteSyncRev: number;
  prefs: ReaderPrefs;
  syncStatus: SyncStatusState;
  isOnline: boolean;
  onBack: () => void;
  onOpenLesson: (uid: string) => void;
  onRefreshLesson: (uid: string) => Promise<void>;
  onUpdatePrefs: (patch: Partial<ReaderPrefs>) => void;
  onSetWordStatus: (
    lang: string,
    normalizedTerm: string,
    status: number,
    meta: { translation?: string; context?: string },
  ) => void;
  onFinishChapter: (lessonUid: string, lang: string, remainingNewKeys: string[]) => void;
  onSetInlinePin: (
    lessonUid: string,
    tokenS: number,
    word: string,
    translation: string | null,
  ) => void;
  onProgressChange: (lessonUid: string, anchor: number, page: number, completed: boolean) => void;
}

export function MobileReader({
  syncConfig,
  lesson,
  chapters,
  termsByKey,
  pinsByKey,
  remoteSyncRev,
  prefs,
  syncStatus,
  isOnline,
  onBack,
  onOpenLesson,
  onRefreshLesson,
  onUpdatePrefs,
  onSetWordStatus,
  onFinishChapter,
  onSetInlinePin,
  onProgressChange,
}: Props) {
  const [chromeHidden, setChromeHidden] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [resumeHighlightTok, setResumeHighlightTok] = useState<number | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [scrollPct, setScrollPct] = useState(0);
  const [pageIdx, setPageIdx] = useState(0);
  const [finishedBanner, setFinishedBanner] = useState(false);
  const [paraVersions, setParaVersions] = useState<Record<number, number>>({});
  const [collisionTick, setCollisionTick] = useState(0);
  const dirtyCollisionParasRef = useRef<Set<number> | null>(null);

  // Real lesson audio & Lantern state (high-frequency updates stay in refs/DOM for 120Hz scroll)
  const [playbackState, setPlaybackState] = useState<"idle" | "playing" | "paused">("idle");
  const [returnDir, setReturnDir] = useState<-1 | 0 | 1>(0);
  const [audioDuration, setAudioDuration] = useState(lesson.duration || 0);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const hairlineRef = useRef<HTMLDivElement | null>(null);
  const scrollPctTextRef = useRef<HTMLSpanElement | null>(null);
  const audioTimeTextRef = useRef<HTMLSpanElement | null>(null);
  const lanternRef = useRef<HTMLDivElement | null>(null);
  const outgoingLampRef = useRef<HTMLDivElement | null>(null);
  const scrubberWrapRef = useRef<HTMLDivElement | null>(null);
  const scrubberInputRef = useRef<HTMLInputElement | null>(null);
  const lampFadesRef = useRef<Animation[]>([]);
  const lanternSpringRef = useRef<LanternSpring>(new LanternSpring());
  const lanternRafRef = useRef<number>(0);
  const lastLampPosRef = useRef<{ x: number; y: number; width: number; height: number; tok: number } | null>(null);
  const timingsRefreshKeyRef = useRef<string>("");

  const scrollDriverRef = useRef<ReaderScrollDriver>(new ReaderScrollDriver());
  const scrollRafRef = useRef<number | null>(null);
  const lastScrollY = useRef(0);
  const restoredKeyRef = useRef<string>("");
  const localEditedAtRef = useRef<number>(0);
  const promotedInLesson = useRef<Set<string>>(new Set());
  const progressTimer = useRef<number | null>(null);
  const latestAnchorRef = useRef<number>(lesson.anchor || 0);

  const playbackStateRef = useRef<"idle" | "playing" | "paused">("idle");
  playbackStateRef.current = playbackState;
  const followStateRef = useRef<ScrollFollowState>("following");
  const returnDirRef = useRef<-1 | 0 | 1>(0);
  const chromeHiddenRef = useRef(false);
  chromeHiddenRef.current = chromeHidden;
  const spokenTokRef = useRef<number | null>(null);
  const lastDisplayedSecRef = useRef(-1);
  const lastSavedPosAtRef = useRef(0);
  const isScrubbingRef = useRef(false);
  const wantAutoPlayRef = useRef(false);
  const lastSyncedRetryRef = useRef<number | null>(syncStatus.lastSyncedAt);
  const activeParaDomRef = useRef<number | null>(null);
  const activeSpokenDomRef = useRef<HTMLElement | null>(null);
  const wordDomMapRef = useRef<Map<number, HTMLElement>>(new Map());
  const paraDomListRef = useRef<HTMLElement[]>([]);
  const pageSwipeRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastTouchAtRef = useRef<number>(0);
  const handleTapAtPointRef = useRef<(target: EventTarget | null, clientX: number, clientY: number) => void>(() => {});
  const applyLanternRef = useRef<(tok: number | null, triggerFollow?: boolean) => void>(() => {});

  const rtl = isRtlLang(lesson.lang);
  const isChinese = lesson.lang === "zh";
  const isPaged = prefs.layout === "pages";
  const lanternLead = isChinese ? 0 : LANTERN_LEAD;
  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
    [],
  );

  const tokens = useMemo(
    () => decodeLessonTokens(lesson.text || "", lesson.lang, lesson.tokens_json),
    [lesson.text, lesson.lang, lesson.tokens_json],
  );

  const timing = useMemo(
    () => playbackTiming(lesson.timings, lesson.lang, tokens),
    [lesson.timings, lesson.lang, tokens],
  );

  // Exact same 230-word pagination as Desktop Milah (Reader.tsx) so (page, anchor) stay 1:1 synced
  const pages = useMemo(() => paginate(tokens), [tokens]);

  const visibleTokenRange = useMemo(() => {
    if (!isPaged || !pages.length) return { start: 0, end: tokens.length };
    const safePage = Math.min(Math.max(0, pageIdx), pages.length - 1);
    return pages[safePage];
  }, [isPaged, pages, pageIdx, tokens.length]);

  const paragraphs = useMemo(() => {
    if (!isPaged) return groupTokensIntoParagraphs(tokens);
    const slice = tokens.slice(visibleTokenRange.start, visibleTokenRange.end);
    const blocks = groupTokensIntoParagraphs(slice);
    return blocks.map((b) => ({
      ...b,
      startToken: b.startToken + visibleTokenRange.start,
      endToken: b.endToken + visibleTokenRange.start,
      firstWordIndex: b.firstWordIndex + visibleTokenRange.start,
      tokens: b.tokens.map((item) => ({
        token: item.token,
        index: item.index + visibleTokenRange.start,
      })),
    }));
  }, [isPaged, tokens, visibleTokenRange]);

  // O(1) lookup tables built once per chapter/page so tapping a word only re-renders affected paragraphs.
  const { keyToParas, tokenSToPara } = useMemo(() => {
    const kMap = new Map<string, number[]>();
    const sMap = new Map<number, number>();
    for (let p = 0; p < paragraphs.length; p++) {
      const block = paragraphs[p];
      const seenInPara = new Set<string>();
      for (let i = 0; i < block.tokens.length; i++) {
        const tk = block.tokens[i].token;
        if (!tk.w) continue;
        sMap.set(tk.s, block.index);
        if (tk.k && !seenInPara.has(tk.k)) {
          seenInPara.add(tk.k);
          let list = kMap.get(tk.k);
          if (!list) {
            list = [];
            kMap.set(tk.k, list);
          }
          list.push(block.index);
        }
      }
    }
    return { keyToParas: kMap, tokenSToPara: sMap };
  }, [paragraphs]);

  const bumpParagraphsForWord = useCallback(
    (normalizedKey: string, tokenS: number, pinChanged: boolean) => {
      const affected = new Set<number>();
      const byKey = keyToParas.get(normalizedKey);
      if (byKey) {
        for (let i = 0; i < byKey.length; i++) affected.add(byKey[i]);
      }
      const byS = tokenSToPara.get(tokenS);
      if (byS !== undefined) affected.add(byS);
      if (!affected.size) return;

      setParaVersions((prev) => {
        const next = { ...prev };
        for (const pIdx of affected) {
          next[pIdx] = (next[pIdx] ?? 0) + 1;
        }
        return next;
      });
      if (pinChanged) {
        if (!dirtyCollisionParasRef.current) dirtyCollisionParasRef.current = new Set();
        for (const pIdx of affected) dirtyCollisionParasRef.current.add(pIdx);
        setCollisionTick((t) => t + 1);
      }
    },
    [keyToParas, tokenSToPara],
  );

  const chapterIndex = useMemo(
    () => chapters.findIndex((c) => c.uid === lesson.uid),
    [chapters, lesson.uid],
  );
  const prevChapter = chapterIndex > 0 ? chapters[chapterIndex - 1] : null;
  const nextChapter =
    chapterIndex >= 0 && chapterIndex < chapters.length - 1 ? chapters[chapterIndex + 1] : null;

  // Typography & uniform annotated grid metrics (shared with macOS src/lib/reading.ts)
  const preferredLh = LINE_SPACING_PREFERRED[prefs.lineSpacing] ?? 1.85;
  const hasAnnotationLane = prefs.showInlineTranslations || (isChinese && prefs.showPinyin);
  const glossSize = useMemo(() => readerGlossSize(prefs.fontSize), [prefs.fontSize]);
  const readLinePx = useMemo(() => {
    if (!hasAnnotationLane) return Math.round(prefs.fontSize * preferredLh);
    return annotatedLineHeightPx(preferredLh, {
      lang: lesson.lang,
      size: prefs.fontSize,
      pinyinOnly: isChinese && prefs.showPinyin && !prefs.showInlineTranslations,
      dualPinyinGloss: isChinese && prefs.showPinyin && prefs.showInlineTranslations,
    });
  }, [hasAnnotationLane, preferredLh, lesson.lang, prefs.fontSize, isChinese, prefs.showPinyin, prefs.showInlineTranslations]);
  const annotationLanePx = hasAnnotationLane ? Math.round(glossSize * 1.16 + 4) : 0;

  const recordingRef = useRef<HTMLAudioElement | null>(null);
  const [recordingState, setRecordingState] = useState<"hidden" | "loading" | "ready" | "retry">("hidden");
  const [audioRetryNonce, setAudioRetryNonce] = useState(0);
  const knownAudio =
    lesson.has_audio === true || AUDIO_KINDS.has((lesson.kind || "").toLowerCase());
  const definitelyNoAudio =
    lesson.has_audio === false && !AUDIO_KINDS.has((lesson.kind || "").toLowerCase());

  const updateReturnDir = useCallback((next: -1 | 0 | 1) => {
    if (returnDirRef.current !== next) {
      returnDirRef.current = next;
      setReturnDir(next);
    }
  }, []);

  const stopPlayback = useCallback((clearSpoken = true) => {
    const player = recordingRef.current;
    if (player && !player.paused) {
      player.pause();
    }
    scrollDriverRef.current.cancel();
    playbackStateRef.current = clearSpoken ? "idle" : "paused";
    setPlaybackState(clearSpoken ? "idle" : "paused");
    if (clearSpoken) {
      spokenTokRef.current = null;
      followStateRef.current = "following";
      updateReturnDir(0);
      applyLanternRef.current(null, false);
    }
  }, [updateReturnDir]);

  // Automatically load & cache the real lesson recording whenever a lesson opens.
  useEffect(() => {
    const player = recordingRef.current;
    wantAutoPlayRef.current = false;
    setAudioDuration(lesson.duration || 0);
    lastDisplayedSecRef.current = -1;
    if (audioTimeTextRef.current) audioTimeTextRef.current.textContent = "0:00";

    if (definitelyNoAudio || !player) {
      setRecordingState("hidden");
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | undefined;

    const attachBlob = (blob: Blob) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      player.src = objectUrl;
      player.playbackRate = prefs.playbackRate;
      if ("preservesPitch" in player) {
        (player as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
      }
      setRecordingState("ready");
      if (wantAutoPlayRef.current) {
        wantAutoPlayRef.current = false;
        void player.play().catch(() => {});
      }
    };

    void (async () => {
      const cached = await getCachedLessonAudio(lesson.uid);
      if (controller.signal.aborted) return;
      if (cached) {
        attachBlob(cached);
        return;
      }

      if (!syncConfig || !isOnline) {
        setRecordingState(knownAudio ? "retry" : "hidden");
        return;
      }

      // Legacy text/book records (has_audio === undefined): probe quietly before showing loader
      if (!knownAudio) {
        try {
          const headUrl = `${syncConfig.url.replace(/\/+$/, "")}/api/sync/audio/${encodeURIComponent(lesson.uid)}`;
          const head = await fetch(headUrl, {
            method: "HEAD",
            signal: controller.signal,
            headers: { authorization: `Bearer ${syncConfig.token}` },
          });
          if (controller.signal.aborted) return;
          if (!head.ok || !head.headers.get("content-type")?.startsWith("audio/")) {
            setRecordingState("hidden");
            return;
          }
        } catch {
          if (!controller.signal.aborted) setRecordingState("hidden");
          return;
        }
      }

      setRecordingState("loading");
      try {
        const res = await fetchAndCacheLessonAudio(syncConfig, lesson.uid, controller.signal);
        if (controller.signal.aborted) return;
        if (res.status === "not_found") {
          setRecordingState("hidden");
          return;
        }
        attachBlob(res.blob);
      } catch {
        if (!controller.signal.aborted) {
          setRecordingState("retry");
        }
      }
    })();

    return () => {
      controller.abort();
      if (player) {
        if (player.currentTime > 1) {
          writeSavedAudioPos(lesson.uid, player.currentTime);
        }
        player.pause();
        player.removeAttribute("src");
        player.load();
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
    // Intentionally exclude prefs.playbackRate so speed changes never re-fetch the audio blob.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.uid, lesson.has_audio, definitelyNoAudio, knownAudio, syncConfig?.url, syncConfig?.token, isOnline, audioRetryNonce]);

  // If a recording was still uploading from Mac when the lesson first opened, retry once a new sync completes.
  useEffect(() => {
    if (syncStatus.lastSyncedAt === lastSyncedRetryRef.current) return;
    lastSyncedRetryRef.current = syncStatus.lastSyncedAt;
    if (recordingState === "hidden" && !definitelyNoAudio && isOnline && syncConfig) {
      setAudioRetryNonce((n) => n + 1);
    }
  }, [syncStatus.lastSyncedAt, recordingState, definitelyNoAudio, isOnline, syncConfig]);

  // Keep audio playbackRate synced with user speed preference without reloading media.
  useEffect(() => {
    const player = recordingRef.current;
    if (!player) return;
    player.playbackRate = prefs.playbackRate;
  }, [prefs.playbackRate]);

  // Reset state cleanly when switching chapters
  useEffect(() => {
    stopPlayback(true);
    promotedInLesson.current.clear();
    setSelectedIndex(null);
    setResumeHighlightTok(null);
    setChromeHidden(false);
    setFinishedBanner(false);
    setParaVersions({});
    dirtyCollisionParasRef.current = null;
    restoredKeyRef.current = "";
    localEditedAtRef.current = 0;
    latestAnchorRef.current = lesson.anchor || 0;
    setPageIdx(pageOfToken(pages, lesson.anchor || 0));
  }, [lesson.uid, pages, stopPlayback]);

  // If this audio lesson is missing synced word timings (e.g. cached before Mac pushed timings),
  // automatically refresh the full lesson payload in the background.
  useEffect(() => {
    if (recordingState !== "ready" || lesson.timings || !isOnline || !syncConfig) return;
    const key = `${lesson.uid}:${syncStatus.lastSyncedAt ?? 0}`;
    if (timingsRefreshKeyRef.current === key) return;
    timingsRefreshKeyRef.current = key;
    void onRefreshLesson(lesson.uid);
  }, [recordingState, lesson.timings, lesson.uid, isOnline, syncConfig, syncStatus.lastSyncedAt, onRefreshLesson]);

  // Clean up scroll driver and Lantern spring animation frame on unmount
  useEffect(() => {
    return () => {
      scrollDriverRef.current.cancel();
      if (lanternRafRef.current) {
        window.cancelAnimationFrame(lanternRafRef.current);
        lanternRafRef.current = 0;
      }
    };
  }, []);

  // Exact word-token scroll restoration (also handles newer remote Mac anchor arriving via sync)
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !tokens.length) return;

    const remoteTs = lesson.progress_updated_at || 0;
    const restoreSig = `${lesson.uid}:${lesson.anchor}:${prefs.layout}`;
    if (restoredKeyRef.current === restoreSig) return;
    if (restoredKeyRef.current.startsWith(`${lesson.uid}:`) && remoteTs <= localEditedAtRef.current) {
      return;
    }

    const targetAnchor = Math.max(0, Math.min(lesson.anchor || 0, Math.max(0, tokens.length - 1)));
    latestAnchorRef.current = targetAnchor;

    if (isPaged) {
      const targetPage = pageOfToken(pages, targetAnchor);
      setPageIdx(targetPage);
      container.scrollTop = 0;
      setScrollPct(pages.length > 1 ? Math.round((targetPage / (pages.length - 1)) * 100) : 100);
      restoredKeyRef.current = restoreSig;
      return;
    }

    let cancelled = false;
    const scrollToExactToken = () => {
      if (cancelled || !scrollRef.current) return;
      const el = scrollRef.current;
      if (targetAnchor === 0) {
        el.scrollTop = 0;
        setScrollPct(0);
        restoredKeyRef.current = restoreSig;
        return;
      }

      let targetTok = targetAnchor;
      let targetEl = el.querySelector<HTMLElement>(`[data-tok="${targetAnchor}"]`);
      if (!targetEl) {
        for (let i = targetAnchor; i < Math.min(tokens.length, targetAnchor + 40); i++) {
          if (tokens[i]?.w) {
            targetEl = el.querySelector<HTMLElement>(`[data-tok="${i}"]`);
            if (targetEl) {
              targetTok = i;
              break;
            }
          }
        }
      }
      if (!targetEl) {
        for (let i = targetAnchor; i >= Math.max(0, targetAnchor - 40); i--) {
          if (tokens[i]?.w) {
            targetEl = el.querySelector<HTMLElement>(`[data-tok="${i}"]`);
            if (targetEl) {
              targetTok = i;
              break;
            }
          }
        }
      }

      if (targetEl) {
        const containerRect = el.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const desiredTop = el.scrollTop + (targetRect.top - containerRect.top) - 96;
        el.scrollTop = Math.max(0, desiredTop);
        if (restoredKeyRef.current !== restoreSig) {
          setResumeHighlightTok(targetTok);
        }
      }

      const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
      setScrollPct(Math.min(100, Math.max(0, Math.round((el.scrollTop / maxScroll) * 100))));
      restoredKeyRef.current = restoreSig;
    };

    const raf = window.requestAnimationFrame(() => {
      scrollToExactToken();
      if (document.fonts?.ready) {
        void document.fonts.ready.then(() => {
          if (!cancelled && localEditedAtRef.current === 0) {
            window.requestAnimationFrame(scrollToExactToken);
          }
        });
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
  }, [lesson.uid, lesson.anchor, lesson.progress_updated_at, tokens, pages, isPaged, prefs.layout]);

  const commitProgress = useCallback(
    (anchor: number, completed: boolean) => {
      if (!tokens.length) return;
      const clamped = Math.max(0, Math.min(anchor, tokens.length - 1));
      const exactPage = pageOfToken(pages, clamped);
      localEditedAtRef.current = Math.floor(Date.now() / 1000);
      latestAnchorRef.current = clamped;
      onProgressChange(lesson.uid, clamped, exactPage, completed);
    },
    [lesson.uid, pages, tokens.length, onProgressChange],
  );

  const flushProgressNow = useCallback(() => {
    if (progressTimer.current !== null) {
      window.clearTimeout(progressTimer.current);
      progressTimer.current = null;
    }
    if (localEditedAtRef.current === 0) return;
    const container = scrollRef.current;
    const completed = isPaged
      ? pageIdx >= pages.length - 1
      : container
        ? container.scrollTop / Math.max(1, container.scrollHeight - container.clientHeight) >= 0.985
        : false;
    commitProgress(latestAnchorRef.current, completed);
  }, [commitProgress, isPaged, pageIdx, pages.length]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushProgressNow();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      flushProgressNow();
    };
  }, [flushProgressNow]);

  const getUsableViewport = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const topInset = 68;
    const bottomInset = recordingState !== "hidden" ? 148 : 92;
    const top = rect.top + topInset;
    const bottom = Math.max(top + 120, rect.bottom - bottomInset);
    return { top, bottom, height: bottom - top };
  }, [recordingState]);

  const findFirstVisibleToken = useCallback((): number => {
    const el = scrollRef.current;
    if (!el) return paragraphs[0]?.firstWordIndex ?? 0;
    const topLine = el.getBoundingClientRect().top + 84;
    const paraEls = el.querySelectorAll<HTMLElement>("[data-para]");
    for (let i = 0; i < paraEls.length; i++) {
      const rect = paraEls[i].getBoundingClientRect();
      if (rect.bottom >= topLine) {
        const wordEls = paraEls[i].querySelectorAll<HTMLElement>("[data-tok]");
        for (let j = 0; j < wordEls.length; j++) {
          const wRect = wordEls[j].getBoundingClientRect();
          if (wRect.bottom >= topLine) {
            const tok = Number(wordEls[j].dataset.tok);
            if (Number.isFinite(tok)) return tok;
          }
        }
        const block = paragraphs[Number(paraEls[i].dataset.para)];
        if (block) return block.firstWordIndex;
      }
    }
    return paragraphs[0]?.firstWordIndex ?? 0;
  }, [paragraphs]);

  const goToPage = useCallback(
    (nextPage: number, preservePlayback = false) => {
      if (!pages.length) return;
      const clamped = Math.min(Math.max(0, nextPage), pages.length - 1);
      if (!preservePlayback && playbackState === "playing") {
        stopPlayback(true);
      }
      setPageIdx(clamped);
      setSelectedIndex(null);
      const startTok = pages[clamped].start;
      const firstWord = tokens.slice(startTok, pages[clamped].end).findIndex((t) => t.w);
      const anchor = firstWord >= 0 ? startTok + firstWord : startTok;
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      setScrollPct(pages.length > 1 ? Math.round((clamped / (pages.length - 1)) * 100) : 100);
      commitProgress(anchor, clamped >= pages.length - 1);
    },
    [pages, tokens, commitProgress, playbackState, stopPlayback],
  );

  const syncAudioFrame = useCallback(
    (seconds: number, totalDur: number, forceState = false) => {
      const dur = Number.isFinite(totalDur) && totalDur > 0 ? totalDur : audioDuration;
      const pct = dur > 0 ? Math.min(100, Math.max(0, (seconds / dur) * 100)) : 0;
      if (scrubberWrapRef.current) {
        scrubberWrapRef.current.style.setProperty("--scrubber-pct", `${pct.toFixed(2)}%`);
      }
      if (scrubberInputRef.current && !isScrubbingRef.current) {
        if (dur > 0) scrubberInputRef.current.max = String(dur);
        scrubberInputRef.current.value = String(seconds);
      }
      const secInt = Math.floor(seconds);
      if (forceState || secInt !== lastDisplayedSecRef.current) {
        lastDisplayedSecRef.current = secInt;
        if (audioTimeTextRef.current) {
          audioTimeTextRef.current.textContent = formatAudioTime(seconds);
        }
      }
      if (timing) {
        const tok = timing.at(seconds, lanternLead, 0);
        if (tok >= 0 && tok !== spokenTokRef.current) {
          spokenTokRef.current = tok;
          latestAnchorRef.current = tok;
          applyLanternRef.current(tok, true);
          if (isPaged && prefs.autoFollow && pages.length > 1) {
            const targetPage = pageOfToken(pages, tok);
            if (targetPage !== pageIdx) {
              setPageIdx(targetPage);
              if (scrollRef.current) scrollRef.current.scrollTop = 0;
              setScrollPct(Math.round((targetPage / (pages.length - 1)) * 100));
            }
          }
        }
      }
    },
    [audioDuration, timing, lanternLead, isPaged, prefs.autoFollow, pages, pageIdx],
  );

  // 60/120fps audio-to-Lantern synchronization loop while real recording plays
  useEffect(() => {
    if (playbackState !== "playing") return;
    let raf = 0;
    const tick = (now: number) => {
      const player = recordingRef.current;
      if (player && !player.paused) {
        syncAudioFrame(player.currentTime, player.duration);
        if (now - lastSavedPosAtRef.current >= 3000) {
          lastSavedPosAtRef.current = now;
          writeSavedAudioPos(lesson.uid, player.currentTime);
        }
        raf = window.requestAnimationFrame(tick);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [playbackState, syncAudioFrame, lesson.uid]);

  // If timings arrive via background sync while audio is already loaded/paused, snap Lantern immediately.
  useEffect(() => {
    const player = recordingRef.current;
    if (!timing || !player || recordingState !== "ready") return;
    if (player.currentTime > 0 || playbackState === "playing") {
      syncAudioFrame(player.currentTime, player.duration, true);
    }
  }, [timing, recordingState, playbackState, syncAudioFrame]);

  const handleSeekAudio = useCallback(
    (nextSeconds: number, autoPlay = false) => {
      const player = recordingRef.current;
      if (!player || recordingState !== "ready") return;
      const dur = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : audioDuration;
      const clamped = Math.max(0, dur > 0 ? Math.min(nextSeconds, dur) : nextSeconds);
      player.currentTime = clamped;
      writeSavedAudioPos(lesson.uid, clamped);
      syncAudioFrame(clamped, dur, true);
      if (autoPlay && player.paused) {
        player.playbackRate = prefs.playbackRate;
        followStateRef.current = "following";
        updateReturnDir(0);
        void player.play().catch(() => {});
      }
    },
    [recordingState, audioDuration, lesson.uid, syncAudioFrame, prefs.playbackRate, updateReturnDir],
  );

  const handleTogglePlayback = useCallback(() => {
    if (recordingState === "retry") {
      wantAutoPlayRef.current = true;
      setAudioRetryNonce((n) => n + 1);
      return;
    }
    if (recordingState === "loading") {
      wantAutoPlayRef.current = true;
      recordingRef.current?.load();
      return;
    }
    const player = recordingRef.current;
    if (recordingState !== "ready" || !player) return;
    if (!player.paused) {
      player.pause();
      return;
    }
    player.playbackRate = prefs.playbackRate;
    followStateRef.current = "following";
    updateReturnDir(0);
    setChromeHidden(false);
    void player.play().catch(() => {});
  }, [recordingState, prefs.playbackRate, updateReturnDir]);

  const handlePlayFromToken = useCallback(
    (tokenIndex: number) => {
      if (!timing || recordingState !== "ready") return;
      const idx = timing.seekIndex(tokenIndex);
      const row = timing.raw[idx];
      if (!row) return;
      const targetSec = Math.max(0, row[2] - Math.min(0.05, lanternLead));
      setSelectedIndex(null);
      handleSeekAudio(targetSec, true);
    },
    [timing, recordingState, lanternLead, handleSeekAudio],
  );

  const handleCyclePlaybackRate = useCallback(() => {
    const idx = MEDIA_PLAYBACK_RATES.findIndex((r) => Math.abs(r - prefs.playbackRate) < 0.01);
    const nextRate =
      idx >= 0
        ? MEDIA_PLAYBACK_RATES[(idx + 1) % MEDIA_PLAYBACK_RATES.length]
        : MEDIA_PLAYBACK_RATES.find((r) => r > prefs.playbackRate) ?? MEDIA_PLAYBACK_RATES[0];
    onUpdatePrefs({ playbackRate: nextRate });
    if (recordingRef.current) {
      recordingRef.current.playbackRate = nextRate;
    }
  }, [prefs.playbackRate, onUpdatePrefs]);

  // Native iOS Lock Screen / Control Center / AirPods controls via Media Session API
  useEffect(() => {
    if (recordingState !== "ready" || typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({
        title: lesson.title,
        artist: lesson.collection || "Milah",
        artwork: [{ src: "/icon-512.png?v=2", sizes: "512x512", type: "image/png" }],
      });
      ms.setActionHandler("play", () => {
        const player = recordingRef.current;
        if (player) void player.play().catch(() => {});
      });
      ms.setActionHandler("pause", () => {
        recordingRef.current?.pause();
      });
      ms.setActionHandler("seekbackward", (details) => {
        const player = recordingRef.current;
        if (player) handleSeekAudio(player.currentTime - (details.seekOffset ?? 10));
      });
      ms.setActionHandler("seekforward", (details) => {
        const player = recordingRef.current;
        if (player) handleSeekAudio(player.currentTime + (details.seekOffset ?? 15));
      });
      ms.setActionHandler("seekto", (details) => {
        if (typeof details.seekTime === "number") handleSeekAudio(details.seekTime);
      });
    } catch {
      // ignore unsupported Media Session action handlers
    }
    return () => {
      try {
        ms.playbackState = "none";
        ms.setActionHandler("play", null);
        ms.setActionHandler("pause", null);
        ms.setActionHandler("seekbackward", null);
        ms.setActionHandler("seekforward", null);
        ms.setActionHandler("seekto", null);
      } catch {
        // ignore
      }
    };
  }, [recordingState, lesson.title, lesson.collection, handleSeekAudio]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState =
        playbackState === "playing" ? "playing" : playbackState === "paused" ? "paused" : "none";
    } catch {
      // ignore
    }
  }, [playbackState]);

  // Build O(1) DOM lookup maps once per chapter/page so Lantern moves with zero DOM scans.
  useLayoutEffect(() => {
    const article = articleRef.current;
    const wordMap = new Map<number, HTMLElement>();
    const paras: HTMLElement[] = [];
    if (article) {
      article.querySelectorAll<HTMLElement>(".m-para[data-para]").forEach((p) => paras.push(p));
      article.querySelectorAll<HTMLElement>("[data-tok]").forEach((w) => {
        const tok = Number(w.dataset.tok);
        if (Number.isFinite(tok)) wordMap.set(tok, w);
      });
    }
    wordDomMapRef.current = wordMap;
    paraDomListRef.current = paras;
    activeParaDomRef.current = null;
    activeSpokenDomRef.current = null;
    lastLampPosRef.current = null;
    lanternSpringRef.current.active = false;
    if (lanternRafRef.current) {
      window.cancelAnimationFrame(lanternRafRef.current);
      lanternRafRef.current = 0;
    }
  }, [paragraphs, lesson.uid]);

  // Zero-re-render O(1) DOM Lantern + Mac LanternSpring physics + auto-follow
  const applyLanternToDom = useCallback(
    (tok: number | null, triggerFollow = false) => {
      const article = articleRef.current;
      const lantern = lanternRef.current;
      const outgoing = outgoingLampRef.current;
      const spring = lanternSpringRef.current;
      if (!article) return;

      const wantReadAlong = tok !== null && prefs.lanternStyle === "read-along" ? "1" : "0";
      if (article.dataset.readAlong !== wantReadAlong) {
        article.dataset.readAlong = wantReadAlong;
      }

      const applyBox = (el: HTMLElement, b: { x: number; y: number; width: number; height: number }) => {
        const sx = spring.target.width > 0 ? b.width / spring.target.width : 1;
        const sy = spring.target.height > 0 ? b.height / spring.target.height : 1;
        el.style.transform = `translate3d(${b.x}px, ${b.y}px, 0) scale(${sx}, ${sy})`;
      };

      // Clear previous spoken word attribute
      if (activeSpokenDomRef.current) {
        delete activeSpokenDomRef.current.dataset.spoken;
        activeSpokenDomRef.current = null;
      }

      const paraEls = paraDomListRef.current;

      if (tok === null) {
        for (let i = 0; i < paraEls.length; i++) {
          delete paraEls[i].dataset.read;
          paraEls[i].classList.remove("is-spoken-para");
        }
        activeParaDomRef.current = null;
        if (lanternRafRef.current) {
          window.cancelAnimationFrame(lanternRafRef.current);
          lanternRafRef.current = 0;
        }
        spring.active = false;
        if (lantern) lantern.style.opacity = "0";
        if (outgoing) outgoing.style.opacity = "0";
        lastLampPosRef.current = null;
        return;
      }

      const wordEl = wordDomMapRef.current.get(tok) ?? null;
      const parentPara = wordEl?.closest<HTMLElement>(".m-para[data-para]") ?? null;
      const nextParaIdx = parentPara ? Number(parentPara.dataset.para) : null;

      if (wordEl) {
        wordEl.dataset.spoken = "true";
        activeSpokenDomRef.current = wordEl;
      }

      // Update paragraph past/active/future & spoken paragraph highlight incrementally
      if (nextParaIdx !== null) {
        const prevParaIdx = activeParaDomRef.current;
        if (prevParaIdx === null) {
          for (let i = 0; i < paraEls.length; i++) {
            const p = paraEls[i];
            const idx = Number(p.dataset.para);
            p.dataset.read = idx < nextParaIdx ? "past" : idx === nextParaIdx ? "active" : "future";
            p.classList.toggle("is-spoken-para", prefs.highlightParagraph && idx === nextParaIdx);
          }
        } else if (prevParaIdx !== nextParaIdx) {
          const lo = Math.min(prevParaIdx, nextParaIdx);
          const hi = Math.max(prevParaIdx, nextParaIdx);
          for (let i = 0; i < paraEls.length; i++) {
            const p = paraEls[i];
            const idx = Number(p.dataset.para);
            if (idx >= lo && idx <= hi) {
              p.dataset.read = idx < nextParaIdx ? "past" : idx === nextParaIdx ? "active" : "future";
            }
            if (idx === prevParaIdx || idx === nextParaIdx) {
              p.classList.toggle("is-spoken-para", prefs.highlightParagraph && idx === nextParaIdx);
            }
          }
        } else {
          parentPara?.classList.toggle("is-spoken-para", prefs.highlightParagraph);
        }
        activeParaDomRef.current = nextParaIdx;
      }

      // Auto-follow during continuous playback (80% trigger → 18% landing)
      if (
        triggerFollow &&
        !isPaged &&
        playbackStateRef.current === "playing" &&
        prefs.autoFollow &&
        wordEl
      ) {
        const scroller = scrollRef.current;
        const view = getUsableViewport();
        if (scroller && view) {
          const wordRect = wordEl.getBoundingClientRect();
          if (followStateRef.current === "browsing") {
            updateReturnDir(tokenVisibility(wordRect, view));
          } else if (followStateRef.current === "following") {
            const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
            const targetTop = continuousTarget(
              wordRect,
              view,
              scroller.scrollTop,
              maxScroll,
              false,
              annotationLanePx,
            );
            if (targetTop !== undefined) {
              scrollDriverRef.current.follow(scroller, targetTop, reducedMotion, () => {}, {
                kind: "follow",
              });
            }
          }
        }
      }

      // Position GPU-composited Lantern lamp for Highlight & Underline modes using Mac LanternSpring physics
      if (!lantern) return;
      if (prefs.lanternStyle === "read-along" || !wordEl) {
        if (lanternRafRef.current) {
          window.cancelAnimationFrame(lanternRafRef.current);
          lanternRafRef.current = 0;
        }
        spring.active = false;
        lantern.style.opacity = "0";
        lastLampPosRef.current = null;
        return;
      }

      const articleRect = article.getBoundingClientRect();
      const wordRect = wordEl.getBoundingClientRect();
      if (!wordRect.width || !wordRect.height) {
        lantern.style.opacity = "0";
        lastLampPosRef.current = null;
        return;
      }
      const isUnderline = prefs.lanternStyle === "underline";
      const target = {
        x: wordRect.left - articleRect.left - (isUnderline ? 0 : 3),
        y: isUnderline
          ? wordRect.bottom - articleRect.top + 1
          : wordRect.top - articleRect.top - 1.5,
        width: wordRect.width + (isUnderline ? 0 : 6),
        height: isUnderline ? 2.5 : wordRect.height + 3,
        tok,
      };

      const prev = lastLampPosRef.current;
      const sameLine =
        !reducedMotion &&
        !document.hidden &&
        lesson.lang !== "zh" &&
        Boolean(prev) &&
        Math.abs(target.y - prev!.y) <= Math.max(12, target.height * 0.55) &&
        Math.abs(target.x - prev!.x) <= Math.max(target.width, prev!.width) + target.height * 2.5;

      // Mac 100ms crossfade on line wraps & jumps
      if (!sameLine && prev && prev.tok !== tok && outgoing && !document.hidden) {
        lampFadesRef.current.forEach((a) => a.cancel());
        outgoing.style.width = `${prev.width}px`;
        outgoing.style.height = `${prev.height}px`;
        outgoing.style.transformOrigin = "0 0";
        outgoing.style.transform = `translate3d(${prev.x}px, ${prev.y}px, 0)`;
        const fadeTiming = { duration: 100, easing: "ease-out" };
        lampFadesRef.current = [
          outgoing.animate({ opacity: [1, 0] }, fadeTiming),
          lantern.animate({ opacity: [0, 1] }, fadeTiming),
        ];
      }

      lantern.style.transformOrigin = "0 0";
      lantern.style.width = `${target.width}px`;
      lantern.style.height = `${target.height}px`;
      lantern.style.opacity = "1";
      lastLampPosRef.current = target;

      if (!sameLine) {
        if (lanternRafRef.current) {
          window.cancelAnimationFrame(lanternRafRef.current);
          lanternRafRef.current = 0;
        }
        spring.snap(target);
        applyBox(lantern, spring.current);
        return;
      }

      if (!spring.moveTo(target)) {
        if (lanternRafRef.current) {
          window.cancelAnimationFrame(lanternRafRef.current);
          lanternRafRef.current = 0;
        }
        applyBox(lantern, spring.current);
        return;
      }

      if (!lanternRafRef.current) {
        let last = performance.now();
        const stepFrame = (now: number) => {
          const dt = (now - last) / 1000;
          last = now;
          const more = spring.step(dt);
          if (lanternRef.current === lantern) {
            applyBox(lantern, spring.current);
          }
          if (more && lanternRef.current === lantern) {
            lanternRafRef.current = window.requestAnimationFrame(stepFrame);
          } else {
            lanternRafRef.current = 0;
          }
        };
        lanternRafRef.current = window.requestAnimationFrame(stepFrame);
      }
    },
    [
      prefs.lanternStyle,
      prefs.highlightParagraph,
      prefs.autoFollow,
      isPaged,
      annotationLanePx,
      reducedMotion,
      lesson.lang,
      getUsableViewport,
      updateReturnDir,
    ],
  );
  applyLanternRef.current = applyLanternToDom;

  // Re-apply Lantern whenever typography, style preferences, or rendered page paragraphs change.
  useLayoutEffect(() => {
    applyLanternToDom(spokenTokRef.current, false);
  }, [
    applyLanternToDom,
    prefs.fontSize,
    prefs.lineSpacing,
    prefs.font,
    prefs.showInlineTranslations,
    paragraphs,
  ]);

  // Prevent adjacent under-word glosses from overlapping horizontally or clipping screen edges.
  // Scoped to only dirty paragraphs on word tap (O(1) with contain: layout style) — zero full-chapter reflow!
  const resolveGlossCollisions = useCallback((onlyParaIndices?: Set<number> | null) => {
    const article = articleRef.current;
    if (!article) return;

    const labels: HTMLElement[] = [];
    if (onlyParaIndices && onlyParaIndices.size > 0) {
      for (const pIdx of onlyParaIndices) {
        const pEl = article.querySelector<HTMLElement>(`.m-para[data-para="${pIdx}"]`);
        if (!pEl) continue;
        pEl.querySelectorAll<HTMLElement>(".m-word-gloss").forEach((el) => labels.push(el));
      }
    } else {
      article.querySelectorAll<HTMLElement>(".m-word-gloss").forEach((el) => labels.push(el));
    }
    if (!labels.length) return;

    for (let i = 0; i < labels.length; i++) {
      labels[i].style.removeProperty("--gloss-shift");
      delete labels[i].dataset.glossCollided;
    }

    const artRect = article.getBoundingClientRect();
    const minX = artRect.left + 2;
    const maxX = artRect.right - 2;
    const GAP = 6;
    const MAX_NUDGE = 20;

    type GlossItem = {
      el: HTMLElement;
      left: number;
      right: number;
      top: number;
      center: number;
      shift: number;
      ts: number;
      hidden: boolean;
    };

    const items: GlossItem[] = [];
    for (let i = 0; i < labels.length; i++) {
      const el = labels[i];
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      items.push({
        el,
        left: r.left,
        right: r.right,
        top: r.top,
        center: (r.left + r.right) / 2,
        shift: 0,
        ts: Number(el.dataset.pinTs || 0),
        hidden: false,
      });
    }
    if (!items.length) return;

    // Group labels into visual lines
    items.sort((a, b) => a.top - b.top || a.center - b.center);
    const lines: GlossItem[][] = [];
    for (const item of items) {
      const lastLine = lines[lines.length - 1];
      if (lastLine && Math.abs(item.top - lastLine[0].top) <= 8) {
        lastLine.push(item);
      } else {
        lines.push([item]);
      }
    }

    for (const line of lines) {
      line.sort((a, b) => a.center - b.center);

      // 1. Keep every gloss inside the readable article column
      for (const item of line) {
        if (item.left < minX) {
          item.shift = Math.min(MAX_NUDGE * 1.5, minX - item.left);
        } else if (item.right > maxX) {
          item.shift = -Math.min(MAX_NUDGE * 1.5, item.right - maxX);
        }
      }

      // 2. Gently nudge neighboring glosses apart so short pairs both remain legible
      for (let i = 1; i < line.length; i++) {
        const prev = line[i - 1];
        const curr = line[i];
        const overlap = prev.right + prev.shift + GAP - (curr.left + curr.shift);
        if (overlap <= 0) continue;

        const wantHalf = overlap / 2;
        const prevLeftBound = Math.max(minX - prev.left, -MAX_NUDGE);
        const prevRoom = Math.max(0, prev.shift - prevLeftBound);
        const movePrev = Math.min(wantHalf, prevRoom);
        prev.shift -= movePrev;

        const remaining = overlap - movePrev;
        const currRightBound = Math.min(maxX - curr.right, MAX_NUDGE);
        const currRoom = Math.max(0, currRightBound - curr.shift);
        const moveCurr = Math.min(remaining, currRoom);
        curr.shift += moveCurr;

        const leftover = remaining - moveCurr;
        if (leftover > 0) {
          const extraPrev = Math.min(leftover, Math.max(0, prev.shift - prevLeftBound));
          prev.shift -= extraPrev;
        }
      }

      // 3. Final strict overlap guarantee: newest pinned gloss wins, older overlapping one hides cleanly
      const byPriority = [...line].sort((a, b) => b.ts - a.ts);
      const placed: Array<[number, number]> = [];
      for (const item of byPriority) {
        const l = item.left + item.shift;
        const r = item.right + item.shift;
        if (placed.some(([pl, pr]) => l < pr + 4 && r + 4 > pl)) {
          item.hidden = true;
        } else {
          placed.push([l, r]);
        }
      }
    }

    for (const item of items) {
      if (item.hidden) {
        item.el.dataset.glossCollided = "true";
      } else if (Math.abs(item.shift) >= 0.5) {
        item.el.style.setProperty("--gloss-shift", `${item.shift.toFixed(1)}px`);
      }
    }
  }, []);

  // Full collision pass only on chapter/layout/typography/remote-sync changes
  useLayoutEffect(() => {
    dirtyCollisionParasRef.current = null;
    resolveGlossCollisions(null);
  }, [
    resolveGlossCollisions,
    paragraphs,
    lesson.glosses,
    remoteSyncRev,
    prefs.showInlineTranslations,
    prefs.fontSize,
    prefs.font,
    prefs.lineSpacing,
  ]);

  // Scoped O(1) collision pass when a single word pin changes
  useLayoutEffect(() => {
    const dirty = dirtyCollisionParasRef.current;
    if (!dirty || !dirty.size) return;
    dirtyCollisionParasRef.current = null;
    resolveGlossCollisions(dirty);
  }, [collisionTick, resolveGlossCollisions]);

  useEffect(() => {
    if (!prefs.showInlineTranslations) return;
    const onResize = () => resolveGlossCollisions(null);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [prefs.showInlineTranslations, resolveGlossCollisions]);

  const handleBackToCurrent = useCallback(() => {
    const scroller = scrollRef.current;
    const view = getUsableViewport();
    const tok = spokenTokRef.current;
    if (!scroller || !view || tok === null) return;
    const wordEl = wordDomMapRef.current.get(tok) ?? null;
    if (!wordEl) return;
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const targetTop = continuousTarget(
      wordEl.getBoundingClientRect(),
      view,
      scroller.scrollTop,
      maxScroll,
      true,
      annotationLanePx,
    );
    followStateRef.current = "returning";
    updateReturnDir(0);
    if (targetTop !== undefined) {
      scrollDriverRef.current.follow(
        scroller,
        targetTop,
        reducedMotion,
        () => {
          followStateRef.current = "following";
        },
        { kind: "return" },
      );
    } else {
      followStateRef.current = "following";
    }
  }, [annotationLanePx, reducedMotion, getUsableViewport, updateReturnDir]);

  const handleTouchCancelGlide = useCallback(() => {
    // Yield immediately to user finger without mutating React state or flashing Read-Along dimming
    if (scrollDriverRef.current.moving) {
      scrollDriverRef.current.cancel();
    }
  }, []);

  const handleScroll = useCallback(() => {
    if (isPaged || scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = scrollRef.current;
      if (!container) return;
      const y = container.scrollTop;
      const delta = y - lastScrollY.current;
      lastScrollY.current = y;
      const programmatic = scrollDriverRef.current.owns(container);

      // Auto-hide chrome smoothly on downward scroll when not playing audio
      if (!programmatic) {
        if (y < 36) {
          if (chromeHiddenRef.current) setChromeHidden(false);
        } else if (delta > 18 && playbackStateRef.current !== "playing") {
          if (!chromeHiddenRef.current) setChromeHidden(true);
        } else if (delta < -22) {
          if (chromeHiddenRef.current) setChromeHidden(false);
        }
      }

      // Track manual browsing & Back-to-current direction without flashing Read-Along dimming
      const tok = spokenTokRef.current;
      if (playbackStateRef.current === "playing" && tok !== null) {
        if (!programmatic && Math.abs(delta) > 3 && followStateRef.current !== "browsing") {
          followStateRef.current = "browsing";
        }
        if (followStateRef.current === "browsing") {
          const view = getUsableViewport();
          const wordEl = wordDomMapRef.current.get(tok) ?? null;
          if (view && wordEl) {
            const rect = wordEl.getBoundingClientRect();
            if (shouldAutoReattach(rect, view)) {
              followStateRef.current = "following";
              updateReturnDir(0);
            } else {
              updateReturnDir(tokenVisibility(rect, view));
            }
          }
        }
      }

      // Direct DOM progress updates (zero React re-renders during 120Hz momentum scroll)
      const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
      const pct = Math.min(100, Math.max(0, Math.round((y / maxScroll) * 100)));
      if (hairlineRef.current) {
        hairlineRef.current.style.transform = `scaleX(${pct / 100})`;
      }
      if (scrollPctTextRef.current) {
        scrollPctTextRef.current.textContent = `${pct}%`;
      }

      if (progressTimer.current !== null) window.clearTimeout(progressTimer.current);
      progressTimer.current = window.setTimeout(() => {
        progressTimer.current = null;
        setScrollPct((prev) => (prev === pct ? prev : pct));
        const anchor = findFirstVisibleToken();
        latestAnchorRef.current = anchor;
        localEditedAtRef.current = Math.floor(Date.now() / 1000);
        commitProgress(anchor, pct >= 99);
      }, 650);
    });
  }, [isPaged, getUsableViewport, findFirstVisibleToken, commitProgress, updateReturnDir]);

  const lookupGlossForToken = useCallback(
    (tokenS: number, normalizedKey: string): { gloss: string; reading?: string; sourceLabel: string } => {
      const preloaded = lesson.glosses?.[tokenS];
      const savedTerm = termsByKey.get(termKey(lesson.lang, normalizedKey));
      if (preloaded?.g && preloaded.src !== "dict") {
        return {
          gloss: preloaded.g,
          reading: preloaded.r,
          sourceLabel:
            preloaded.src === "preload"
              ? "Preloaded"
              : preloaded.src === "tutor"
                ? "Insight"
                : "Cached",
        };
      }
      if (savedTerm && !savedTerm.deleted && savedTerm.translation && !isStaleOrVerboseGloss(savedTerm.translation)) {
        return {
          gloss: savedTerm.translation,
          reading: preloaded?.r,
          sourceLabel: "Saved",
        };
      }
      if (preloaded?.g && !META_GLOSS_RE.test(preloaded.g.trim())) {
        return {
          gloss: preloaded.g,
          reading: preloaded.r,
          sourceLabel: "Dictionary",
        };
      }
      if (savedTerm && !savedTerm.deleted && savedTerm.translation) {
        const cleaned = cleanDisplayGloss(savedTerm.translation);
        if (cleaned) {
          return {
            gloss: cleaned,
            reading: preloaded?.r,
            sourceLabel: "Saved",
          };
        }
      }
      return { gloss: "", reading: preloaded?.r, sourceLabel: "" };
    },
    [lesson.glosses, lesson.lang, termsByKey],
  );

  const handleWordTapByIndex = useCallback(
    (tokenIndex: number) => {
      const tk = tokens[tokenIndex];
      if (!tk?.w) return;

      const tKey = termKey(lesson.lang, tk.k);
      const savedTerm = termsByKey.get(tKey);
      const currentStatus = savedTerm && !savedTerm.deleted ? savedTerm.status : 0;
      const pKey = pinKey(lesson.uid, tk.s);
      const existingPin = pinsByKey.get(pKey);
      const hasPin = Boolean(existingPin && !existingPin.deleted && existingPin.translation);
      const lookup = lookupGlossForToken(tk.s, tk.k);
      const bestGloss = lookup.gloss;
      const sentence = extractSentence(lesson.text || "", tokens, tokenIndex);

      if (prefs.showWordSheet) {
        setSelectedIndex(tokenIndex);
      } else {
        setSelectedIndex(null);
      }

      if (prefs.clickKnownCycle) {
        const action = resolveClickKnownCycle(
          currentStatus,
          hasPin,
          promotedInLesson.current.has(tk.k),
        );
        if (action.markPromoted) promotedInLesson.current.add(tk.k);
        let pinChanged = false;
        if (action.nextStatus !== undefined) {
          onSetWordStatus(lesson.lang, tk.k, action.nextStatus, {
            translation: bestGloss || undefined,
            context: sentence,
          });
        }
        if (action.inline === "show" && prefs.showInlineTranslations && compactWordGloss(bestGloss)) {
          onSetInlinePin(lesson.uid, tk.s, tk.t, bestGloss);
          pinChanged = true;
        } else if (action.inline === "hide" && hasPin) {
          onSetInlinePin(lesson.uid, tk.s, tk.t, null);
          pinChanged = true;
        }
        bumpParagraphsForWord(tk.k, tk.s, pinChanged);
        return;
      }

      let pinChanged = false;
      if (currentStatus === 0) {
        onSetWordStatus(lesson.lang, tk.k, 1, {
          translation: bestGloss || undefined,
          context: sentence,
        });
      }
      if (prefs.showInlineTranslations && !hasPin && compactWordGloss(bestGloss)) {
        onSetInlinePin(lesson.uid, tk.s, tk.t, bestGloss);
        pinChanged = true;
      }
      bumpParagraphsForWord(tk.k, tk.s, pinChanged);
    },
    [
      tokens,
      lesson.lang,
      lesson.uid,
      lesson.text,
      termsByKey,
      pinsByKey,
      lookupGlossForToken,
      prefs.clickKnownCycle,
      prefs.showInlineTranslations,
      prefs.showWordSheet,
      onSetWordStatus,
      onSetInlinePin,
      bumpParagraphsForWord,
    ],
  );

  // Resolve a tap to either the directly tapped word or the nearest word in the same paragraph.
  // Handles iOS Safari Text nodes, elementFromPoint fallbacks, and generous vertical hit-snapping.
  const resolveWordTokenAtPoint = useCallback(
    (target: EventTarget | null, clientX: number, clientY: number): number | null => {
      const toElement = (node: EventTarget | null): HTMLElement | null => {
        if (!node) return null;
        if (node instanceof HTMLElement) return node;
        if (node instanceof Node) return node.parentElement;
        return null;
      };

      const checkElement = (el: HTMLElement | null): { tok?: number; para?: HTMLElement; blocked?: boolean } => {
        if (!el) return {};
        if (el.closest("button, a, input, select, textarea, footer, .m-reader-chapter-heading")) {
          return { blocked: true };
        }
        const direct = el.closest<HTMLElement>("[data-tok]");
        if (direct) {
          const tok = Number(direct.dataset.tok);
          if (Number.isFinite(tok)) return { tok };
        }
        const para = el.closest<HTMLElement>(".m-para");
        if (para) return { para };
        return {};
      };

      let para: HTMLElement | null = null;
      const first = checkElement(toElement(target));
      if (first.blocked) return null;
      if (first.tok !== undefined) return first.tok;
      if (first.para) para = first.para;

      if (!para && typeof document !== "undefined" && typeof document.elementFromPoint === "function") {
        const probes: Array<[number, number]> = [
          [clientX, clientY],
          [clientX, clientY - 9],
          [clientX, clientY + 9],
        ];
        for (const [px, py] of probes) {
          const hit = checkElement(toElement(document.elementFromPoint(px, py)));
          if (hit.blocked) return null;
          if (hit.tok !== undefined) return hit.tok;
          if (hit.para) {
            para = hit.para;
            break;
          }
        }
      }

      if (!para) return null;
      const words = para.querySelectorAll<HTMLElement>("[data-tok]");
      let bestTok: number | null = null;
      let bestScore = Infinity;
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const r = w.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        // Generous forgiveness below baseline where underline & gloss sit (visually belongs to this line).
        const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
        const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
        const below = clientY > r.bottom;
        const maxY = below ? 22 : 12;
        if (dx <= 15 && dy <= maxY) {
          // Slight preference for the line above the tap (underline/gloss lane) over the next line below.
          const effectiveDy = below ? dy * 0.72 : dy;
          const score = dx * dx + effectiveDy * effectiveDy;
          if (score < bestScore) {
            bestScore = score;
            const tok = Number(w.dataset.tok);
            if (Number.isFinite(tok)) bestTok = tok;
          }
        }
      }
      return bestTok;
    },
    [],
  );

  handleTapAtPointRef.current = (target: EventTarget | null, clientX: number, clientY: number) => {
    const tokIdx = resolveWordTokenAtPoint(target, clientX, clientY);
    if (tokIdx !== null) {
      handleWordTapByIndex(tokIdx);
      return;
    }
    if (selectedIndex !== null) {
      setSelectedIndex(null);
      return;
    }
    if (isPaged) {
      const w = window.innerWidth;
      if (clientX < w * 0.22) {
        const prev = rtl ? pageIdx + 1 : pageIdx - 1;
        if (prev >= 0 && prev < pages.length) {
          goToPage(prev);
          return;
        }
      }
      if (clientX > w * 0.78) {
        const next = rtl ? pageIdx - 1 : pageIdx + 1;
        if (next >= 0 && next < pages.length) {
          goToPage(next);
          return;
        }
      }
    }
    setChromeHidden((prev) => !prev);
  };

  // Native non-passive iOS touch tap recognizer directly on the scroll container.
  // Bypasses iOS Safari's flaky pointercancel-inside-scroll-container bug and suppresses
  // delayed synthetic click synthesis via e.preventDefault() on verified stationary taps.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;

    let activeTouch: {
      id: number;
      x: number;
      y: number;
      scrollTop: number;
      time: number;
      moved: boolean;
      target: EventTarget | null;
    } | null = null;

    const isInteractiveControl = (node: EventTarget | null): boolean => {
      const el = node instanceof HTMLElement ? node : node instanceof Node ? node.parentElement : null;
      return Boolean(el?.closest("button, a, input, select, textarea, footer"));
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || isInteractiveControl(e.target)) {
        activeTouch = null;
        return;
      }
      const t = e.touches[0];
      activeTouch = {
        id: t.identifier,
        x: t.clientX,
        y: t.clientY,
        scrollTop: scroller.scrollTop,
        time: performance.now(),
        moved: false,
        target: t.target ?? e.target,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!activeTouch) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier !== activeTouch.id) continue;
        if (
          Math.hypot(t.clientX - activeTouch.x, t.clientY - activeTouch.y) > 15 ||
          Math.abs(scroller.scrollTop - activeTouch.scrollTop) > 10
        ) {
          activeTouch.moved = true;
        }
        break;
      }
    };

    const onTouchCancel = () => {
      activeTouch = null;
    };

    const onTouchEnd = (e: TouchEvent) => {
      const start = activeTouch;
      if (!start) return;
      let ended: Touch | null = null;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === start.id) {
          ended = e.changedTouches[i];
          break;
        }
      }
      if (!ended) return;
      activeTouch = null;

      const dist = Math.hypot(ended.clientX - start.x, ended.clientY - start.y);
      const scrollDelta = Math.abs(scroller.scrollTop - start.scrollTop);
      const dt = performance.now() - start.time;
      if (start.moved || dist > 15 || scrollDelta > 10 || dt > 650) {
        return;
      }
      if (isInteractiveControl(ended.target ?? start.target)) {
        return;
      }

      lastTouchAtRef.current = performance.now();
      if (e.cancelable) {
        e.preventDefault();
      }
      // Resolve at touchdown coordinates (start.x, start.y) so slight thumb roll on lift never shifts lines.
      handleTapAtPointRef.current(start.target ?? ended.target, start.x, start.y);
    };

    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchmove", onTouchMove, { passive: true });
    scroller.addEventListener("touchcancel", onTouchCancel, { passive: true });
    scroller.addEventListener("touchend", onTouchEnd, { passive: false });

    return () => {
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchcancel", onTouchCancel);
      scroller.removeEventListener("touchend", onTouchEnd);
    };
  }, []);

  const isLastPage = !isPaged || pageIdx >= pages.length - 1;
  const nearChapterEnd = isPaged ? pageIdx >= pages.length - 1 : scrollPct >= 85;

  const computeRemainingNewWordKeys = useCallback(() => {
    const keys = new Set<string>();
    for (let i = 0; i < tokens.length; i++) {
      const tk = tokens[i];
      if (!tk.w || !tk.k) continue;
      const saved = termsByKey.get(termKey(lesson.lang, tk.k));
      if (!saved || saved.deleted || saved.status === 0) {
        keys.add(tk.k);
      }
    }
    return [...keys];
  }, [tokens, termsByKey, lesson.lang]);

  const remainingNewWordKeys = useMemo(() => {
    if (!nearChapterEnd) return [];
    return computeRemainingNewWordKeys();
  }, [nearChapterEnd, computeRemainingNewWordKeys, remoteSyncRev, paraVersions]);

  const handleFinish = () => {
    stopPlayback(true);
    onFinishChapter(lesson.uid, lesson.lang, computeRemainingNewWordKeys());
    setFinishedBanner(true);
  };

  // Edge swipe back to Library (active in Scroll mode, or on page 0 in Paged mode)
  const edgeSwipe = useEdgeSwipeBack(!isPaged || pageIdx === 0, () => {
    stopPlayback(true);
    flushProgressNow();
    onBack();
  });

  // Horizontal swipe gesture for Paged mode (RTL-aware)
  const handleTouchStart = (e: React.TouchEvent) => {
    handleTouchCancelGlide();
    edgeSwipe.onTouchStart(e);
    if (!isPaged || e.touches.length !== 1) return;
    const touch = e.touches[0];
    if (touch.clientX <= 26) return; // yield to edge-back
    pageSwipeRef.current = { x: touch.clientX, y: touch.clientY, time: performance.now() };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    edgeSwipe.onTouchEnd(e);
    const start = pageSwipeRef.current;
    pageSwipeRef.current = null;
    if (!isPaged || !start || !e.changedTouches.length) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = Math.abs(touch.clientY - start.y);
    const dt = Math.max(1, performance.now() - start.time);
    const vx = Math.abs(dx / dt) * 1000;
    if ((Math.abs(dx) > 54 || (Math.abs(dx) > 28 && vx > 340)) && Math.abs(dx) > dy * 1.5) {
      const goForward = rtl ? dx > 0 : dx < 0;
      if (goForward && pageIdx < pages.length - 1) goToPage(pageIdx + 1);
      else if (!goForward && pageIdx > 0) goToPage(pageIdx - 1);
    }
  };

  const selectedToken = selectedIndex !== null ? tokens[selectedIndex] : null;
  const selectedTerm = selectedToken
    ? termsByKey.get(termKey(lesson.lang, selectedToken.k))
    : undefined;
  const selectedStatus = selectedTerm && !selectedTerm.deleted ? selectedTerm.status : 0;
  const selectedLookup = selectedToken
    ? lookupGlossForToken(selectedToken.s, selectedToken.k)
    : null;
  const selectedPin = selectedToken
    ? pinsByKey.get(pinKey(lesson.uid, selectedToken.s))
    : undefined;
  const selectedHasPin = Boolean(selectedPin && !selectedPin.deleted && selectedPin.translation);

  const articleStyle = {
    fontFamily: isChinese ? "var(--m-font-chinese)" : MOBILE_FONT_STACKS[prefs.font],
    fontSize: `${prefs.fontSize}px`,
    lineHeight: hasAnnotationLane ? `${readLinePx}px` : preferredLh,
    "--m-lh": preferredLh,
    "--m-read-line-px": `${readLinePx}px`,
    "--m-gloss-size": `${glossSize}px`,
  } as React.CSSProperties;

  const showBackToCurrent =
    !isPaged &&
    playbackState === "playing" &&
    returnDir !== 0;

  return (
    <div className="m-reader-shell">
      <div className="m-safe-top-mask" aria-hidden="true" />
      <div className="m-safe-bottom-mask" aria-hidden="true" />

      {chromeHidden && scrollPct > 0 && (
        <div className="m-hairline-progress" aria-hidden="true">
          <div
            ref={hairlineRef}
            className="m-hairline-progress-fill"
            style={{ transform: `scaleX(${scrollPct / 100})` }}
          />
        </div>
      )}

      <header className="m-reader-topbar" data-hidden={chromeHidden}>
        <button
          type="button"
          className="m-pill-btn m-pill-btn--glass"
          onClick={() => {
            stopPlayback(true);
            flushProgressNow();
            onBack();
          }}
        >
          <ChevronLeft size={17} strokeWidth={1.9} />
          <span>Library</span>
        </button>

        <div className="m-reader-title-group">
          {lesson.collection && <div className="m-reader-collection" dir="auto">{lesson.collection}</div>}
          <div className="m-reader-chapter" dir="auto">{lesson.title}</div>
        </div>

        <div className="m-reader-top-actions">
          {chapters.length > 1 && (
            <button
              type="button"
              className="m-icon-btn m-icon-btn--glass"
              aria-label="Chapters"
              onClick={() => setChaptersOpen(true)}
            >
              <List size={17} strokeWidth={1.7} />
            </button>
          )}
          <button
            type="button"
            className="m-icon-btn m-icon-btn--glass"
            aria-label="Appearance and reading settings"
            onClick={() => setAppearanceOpen(true)}
          >
            <Type size={17} strokeWidth={1.7} />
          </button>
        </div>
      </header>

      <div
        ref={scrollRef}
        className="m-reader-scroll"
        onScroll={handleScroll}
        onWheel={handleTouchCancelGlide}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          edgeSwipe.onTouchCancel();
          pageSwipeRef.current = null;
        }}
        onClick={(e) => {
          // Touch devices are handled synchronously by the native non-passive touchend listener above.
          if (performance.now() - lastTouchAtRef.current < 1500) return;
          const target = e.target instanceof HTMLElement ? e.target : null;
          if (target?.closest("button, a, input, select, textarea, footer")) return;
          const sel = window.getSelection();
          if (sel && sel.type === "Range" && sel.toString().trim().length > 1) return;
          handleTapAtPointRef.current(e.target, e.clientX, e.clientY);
        }}
      >
        <article
          ref={articleRef}
          className="m-reader-article"
          style={articleStyle}
          dir={rtl ? "rtl" : "ltr"}
          lang={lesson.lang}
          data-font={prefs.font}
          data-word-style={prefs.wordStyle}
          data-annotated={hasAnnotationLane}
          data-pinyin={isChinese && prefs.showPinyin ? "true" : undefined}
          data-lantern-style={prefs.lanternStyle}
          data-dimmed-underlines={prefs.dimmedUnderlines ? "1" : "0"}
          data-text-align={rtl ? "left" : prefs.textAlign}
        >
          {/* Floating GPU-composited Lantern lamp (Highlight / Underline modes) */}
          <div className="m-lantern-track" aria-hidden="true">
            <div ref={lanternRef} className="m-lantern" />
            <div ref={outgoingLampRef} className="m-lantern m-lantern-outgoing" />
          </div>

          {(!isPaged || pageIdx === 0) && (
            <div className="m-reader-chapter-heading">
              {lesson.collection && (
                <div className="m-reader-chapter-kicker" dir="auto">{lesson.collection}</div>
              )}
              <h1 className="m-reader-chapter-h1" dir="auto">{lesson.title}</h1>
            </div>
          )}

          {paragraphs.map((block) => (
            <ReaderParagraph
              key={block.index}
              block={block}
              lang={lesson.lang}
              lessonUid={lesson.uid}
              glosses={lesson.glosses}
              termsByKey={termsByKey}
              pinsByKey={pinsByKey}
              showInlineTranslations={prefs.showInlineTranslations}
              showPinyin={prefs.showPinyin}
              isChinese={isChinese}
              selectedIndexInBlock={
                selectedIndex !== null &&
                selectedIndex >= block.startToken &&
                selectedIndex < block.endToken
                  ? selectedIndex
                  : null
              }
              resumeAnchorInBlock={
                resumeHighlightTok !== null &&
                resumeHighlightTok >= block.startToken &&
                resumeHighlightTok < block.endToken
                  ? resumeHighlightTok
                  : null
              }
              version={remoteSyncRev * 100000 + (paraVersions[block.index] ?? 0)}
            />
          ))}

          {/* End-of-chapter Finish + Next/Previous Chapter footer */}
          {isLastPage && (
            <footer className="m-chapter-footer" dir="ltr" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="m-primary-btn"
                style={{ width: "100%" }}
                onClick={handleFinish}
                disabled={finishedBanner && remainingNewWordKeys.length === 0}
              >
                <Check size={17} strokeWidth={2.2} />
                <span>
                  {remainingNewWordKeys.length > 0
                    ? `Finish chapter · Mark ${remainingNewWordKeys.length} new known`
                    : lesson.completed || finishedBanner
                      ? "Chapter completed"
                      : "Finish chapter"}
                </span>
              </button>

              {(prevChapter || nextChapter) && (
                <div className="m-chapter-nav-row">
                  {prevChapter ? (
                    <button
                      type="button"
                      className="m-chapter-nav-btn"
                      onClick={() => {
                        stopPlayback(true);
                        flushProgressNow();
                        onOpenLesson(prevChapter.uid);
                      }}
                    >
                      <ChevronLeft size={16} />
                      <span>Previous</span>
                    </button>
                  ) : (
                    <span />
                  )}
                  {nextChapter && (
                    <button
                      type="button"
                      className="m-chapter-nav-btn m-chapter-nav-next"
                      onClick={() => {
                        stopPlayback(true);
                        flushProgressNow();
                        onOpenLesson(nextChapter.uid);
                      }}
                    >
                      <span>Next: {nextChapter.title}</span>
                      <ChevronRight size={16} />
                    </button>
                  )}
                </div>
              )}
            </footer>
          )}
        </article>
      </div>

      {/* Unified Floating Liquid Glass Bottom Dock (Real Audio + Lantern or Text Progress) */}
      <audio
        ref={recordingRef}
        playsInline
        preload="auto"
        aria-label="Lesson recording"
        style={{ display: "none" }}
        onLoadedMetadata={(e) => {
          const player = e.currentTarget;
          const dur = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : lesson.duration || 0;
          setAudioDuration(dur);
          player.playbackRate = prefs.playbackRate;
          const saved = readSavedAudioPos(lesson.uid);
          if (saved > 1 && dur > 3 && saved < dur - 2) {
            player.currentTime = saved;
            syncAudioFrame(saved, dur, true);
          } else {
            syncAudioFrame(0, dur, true);
          }
        }}
        onPlay={() => {
          playbackStateRef.current = "playing";
          setPlaybackState("playing");
          setChromeHidden(false);
        }}
        onPause={(e) => {
          const player = e.currentTarget;
          if (!player.ended) {
            playbackStateRef.current = "paused";
            setPlaybackState("paused");
            writeSavedAudioPos(lesson.uid, player.currentTime);
            if (spokenTokRef.current !== null) {
              commitProgress(spokenTokRef.current, false);
            }
          }
        }}
        onSeeked={(e) => {
          syncAudioFrame(e.currentTarget.currentTime, e.currentTarget.duration, true);
        }}
        onEnded={() => {
          writeSavedAudioPos(lesson.uid, 0);
          playbackStateRef.current = "idle";
          setPlaybackState("idle");
          spokenTokRef.current = null;
          followStateRef.current = "following";
          updateReturnDir(0);
          applyLanternRef.current(null, false);
          syncAudioFrame(0, audioDuration, true);
          commitProgress(Math.max(0, tokens.length - 1), !isPaged || pageIdx >= pages.length - 1);
        }}
        onError={() => {
          if (recordingRef.current?.hasAttribute("src")) {
            setPlaybackState("idle");
            setRecordingState("retry");
          }
        }}
      />
      <div className="m-reader-bottom-dock">
        {showBackToCurrent && (
          <button
            type="button"
            className="m-back-to-current"
            onClick={(e) => {
              e.stopPropagation();
              handleBackToCurrent();
            }}
          >
            {returnDir < 0 ? <ArrowUp size={14} strokeWidth={2} /> : <ArrowDown size={14} strokeWidth={2} />}
            <span>Back to current</span>
          </button>
        )}

        <div
          className="m-reader-bottombar"
          data-audio={recordingState !== "hidden" ? "true" : undefined}
          data-hidden={
            (chromeHidden && playbackState !== "playing") ||
            (prefs.showWordSheet && selectedIndex !== null)
          }
          onClick={(e) => e.stopPropagation()}
        >
          {recordingState !== "hidden" ? (
            <div className="m-audio-dock">
              <div className="m-audio-center" ref={scrubberWrapRef}>
                {recordingState === "ready" ? (
                  <>
                    <span className="m-audio-time" ref={audioTimeTextRef}>0:00</span>
                    <div className="m-scrubber-track">
                      <div className="m-scrubber-fill" />
                      <div className="m-scrubber-thumb" aria-hidden="true" />
                      <input
                        ref={scrubberInputRef}
                        type="range"
                        className="m-audio-scrubber"
                        aria-label="Audio timeline"
                        min={0}
                        max={audioDuration > 0 ? audioDuration : 1}
                        step={0.1}
                        defaultValue={0}
                        onPointerDown={() => {
                          isScrubbingRef.current = true;
                        }}
                        onPointerUp={() => {
                          isScrubbingRef.current = false;
                        }}
                        onPointerCancel={() => {
                          isScrubbingRef.current = false;
                        }}
                        onTouchStart={() => {
                          isScrubbingRef.current = true;
                        }}
                        onTouchEnd={() => {
                          isScrubbingRef.current = false;
                        }}
                        onChange={(e) => {
                          const next = Number(e.currentTarget.value);
                          handleSeekAudio(next);
                        }}
                      />
                    </div>
                    <span className="m-audio-time">{formatAudioTime(audioDuration)}</span>
                  </>
                ) : (
                  <span className="m-audio-status-label">
                    {recordingState === "loading"
                      ? audioDuration > 0
                        ? `Loading audio · ${formatAudioTime(audioDuration)}`
                        : "Loading audio…"
                      : isOnline
                        ? "Tap to retry audio"
                        : "Audio offline"}
                  </span>
                )}
              </div>

              <div className="m-audio-transport">
                <div className="m-audio-transport-side">
                  <span
                    className="m-sync-dot"
                    data-state={!isOnline ? "offline" : syncStatus.phase}
                    title={isOnline ? "Synced" : "Offline"}
                  />
                </div>

                <div className="m-audio-transport-center">
                  <button
                    type="button"
                    className="m-skip-btn"
                    aria-label="Skip back 15 seconds"
                    disabled={recordingState !== "ready"}
                    onClick={() => handleSeekAudio((recordingRef.current?.currentTime ?? 0) - 15)}
                  >
                    <RotateCcw size={18} strokeWidth={1.8} />
                    <span className="m-skip-num">15</span>
                  </button>

                  <button
                    type="button"
                    className="m-play-btn m-play-btn--lg"
                    aria-label={
                      recordingState === "loading"
                        ? "Loading audio"
                        : recordingState === "retry"
                          ? "Retry loading audio"
                          : playbackState === "playing"
                            ? "Pause audio"
                            : "Play audio"
                    }
                    onClick={handleTogglePlayback}
                  >
                    {recordingState === "loading" ? (
                      <Loader2 size={18} strokeWidth={2.2} className="m-spin" />
                    ) : recordingState === "retry" ? (
                      <RotateCw size={17} strokeWidth={2.2} />
                    ) : playbackState === "playing" ? (
                      <Pause size={18} strokeWidth={2.2} fill="currentColor" />
                    ) : (
                      <Play size={18} strokeWidth={2.2} fill="currentColor" style={{ marginInlineStart: 2 }} />
                    )}
                  </button>

                  <button
                    type="button"
                    className="m-skip-btn"
                    aria-label="Skip forward 15 seconds"
                    disabled={recordingState !== "ready"}
                    onClick={() => handleSeekAudio((recordingRef.current?.currentTime ?? 0) + 15)}
                  >
                    <RotateCw size={18} strokeWidth={1.8} />
                    <span className="m-skip-num">15</span>
                  </button>
                </div>

                <div className="m-audio-transport-side m-audio-transport-side--end">
                  <button
                    type="button"
                    className="m-speed-chip"
                    aria-label={`Playback speed ${prefs.playbackRate}x`}
                    onClick={handleCyclePlaybackRate}
                  >
                    {prefs.playbackRate}×
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="m-bottom-center">
                {isPaged ? (
                  <>
                    <button
                      type="button"
                      className="m-page-nav-btn"
                      disabled={pageIdx <= 0}
                      onClick={() => goToPage(pageIdx - 1)}
                    >
                      <ChevronLeft size={15} />
                      <span>Prev</span>
                    </button>
                    <span className="m-bottom-progress">
                      {Math.min(pageIdx + 1, Math.max(1, pages.length))} / {Math.max(1, pages.length)}
                    </span>
                    <button
                      type="button"
                      className="m-page-nav-btn"
                      disabled={pageIdx >= pages.length - 1}
                      onClick={() => goToPage(pageIdx + 1)}
                    >
                      <span>Next</span>
                      <ChevronRight size={15} />
                    </button>
                  </>
                ) : (
                  <div className="m-bottom-progress">
                    <span ref={scrollPctTextRef}>{scrollPct}%</span>
                    <span>·</span>
                    <span>{lesson.word_count.toLocaleString()} words</span>
                  </div>
                )}
              </div>

              <div className="m-bottom-right">
                <div className="m-bottom-progress" title={isOnline ? "Synced" : "Offline ready"}>
                  <span
                    className="m-sync-dot"
                    data-state={!isOnline ? "offline" : syncStatus.phase}
                  />
                  <span>
                    {!isOnline
                      ? syncStatus.pendingCount > 0
                        ? `Offline (${syncStatus.pendingCount})`
                        : "Offline"
                      : syncStatus.pendingCount > 0
                        ? `Syncing ${syncStatus.pendingCount}`
                        : "Synced"}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Non-blocking compact Liquid Glass Word Card with 1:1 swipe-to-dismiss */}
      {prefs.showWordSheet && selectedToken && selectedLookup && (
        <MobileFloatingCard
          ariaLabel="Word translation"
          onDismiss={() => setSelectedIndex(null)}
        >
          <div className="m-word-sheet-top">
            <div className="m-word-heading-col">
              <div className="m-word-heading">
                <span className="m-word-surface" dir="auto">{displayText(selectedToken.t, lesson.lang)}</span>
                {selectedLookup.reading && (
                  <span className="m-word-reading">{selectedLookup.reading}</span>
                )}
                {selectedTerm?.lemma && selectedTerm.lemma !== selectedToken.k && (
                  <span className="m-word-lemma">{selectedTerm.lemma}</span>
                )}
              </div>

              {selectedLookup.gloss ? (
                <div className="m-word-gloss-row">
                  <span className="m-word-gloss-main">{selectedLookup.gloss}</span>
                  {selectedLookup.sourceLabel && (
                    <span className="m-word-badge">{selectedLookup.sourceLabel}</span>
                  )}
                </div>
              ) : (
                <div className="m-word-gloss-empty">
                  No cached translation yet.
                </div>
              )}
            </div>

            <div className="m-word-top-btns">
              {recordingState === "ready" && timing && selectedIndex !== null && (
                <button
                  type="button"
                  className="m-icon-btn m-icon-btn--quiet m-word-close"
                  aria-label="Play audio from this word"
                  onClick={() => handlePlayFromToken(selectedIndex)}
                >
                  <Play size={14} strokeWidth={2} fill="currentColor" style={{ marginInlineStart: 1 }} />
                </button>
              )}
              <button
                type="button"
                className="m-icon-btn m-icon-btn--quiet m-word-close"
                aria-label="Close word card"
                onClick={() => setSelectedIndex(null)}
              >
                <X size={15} strokeWidth={1.9} />
              </button>
            </div>
          </div>

          <div className="m-word-controls">
            <div className="m-segmented" role="group" aria-label="Word status">
              <button
                type="button"
                className="m-seg-btn"
                data-kind="new"
                data-active={selectedStatus === 0}
                onClick={() => {
                  onSetWordStatus(lesson.lang, selectedToken.k, 0, {});
                  if (selectedHasPin) onSetInlinePin(lesson.uid, selectedToken.s, selectedToken.t, null);
                  bumpParagraphsForWord(selectedToken.k, selectedToken.s, selectedHasPin);
                }}
              >
                New
              </button>
              <button
                type="button"
                className="m-seg-btn"
                data-kind="learning"
                data-active={selectedStatus >= 1 && selectedStatus <= 3}
                onClick={() => {
                  onSetWordStatus(lesson.lang, selectedToken.k, 1, {
                    translation: selectedLookup.gloss || undefined,
                    context: extractSentence(lesson.text || "", tokens, selectedIndex ?? 0),
                  });
                  bumpParagraphsForWord(selectedToken.k, selectedToken.s, false);
                }}
              >
                Learning
              </button>
              <button
                type="button"
                className="m-seg-btn"
                data-kind="known"
                data-active={selectedStatus === 4}
                onClick={() => {
                  promotedInLesson.current.add(selectedToken.k);
                  onSetWordStatus(lesson.lang, selectedToken.k, 4, {
                    translation: selectedLookup.gloss || undefined,
                  });
                  if (selectedHasPin) onSetInlinePin(lesson.uid, selectedToken.s, selectedToken.t, null);
                  bumpParagraphsForWord(selectedToken.k, selectedToken.s, selectedHasPin);
                }}
              >
                Known
              </button>
            </div>

            {compactWordGloss(selectedLookup.gloss) && (
              <button
                type="button"
                className="m-pin-btn"
                data-active={selectedHasPin}
                aria-label={selectedHasPin ? "Hide under-word gloss" : "Show under-word gloss"}
                onClick={() => {
                  if (!prefs.showInlineTranslations) {
                    onUpdatePrefs({ showInlineTranslations: true });
                  }
                  onSetInlinePin(
                    lesson.uid,
                    selectedToken.s,
                    selectedToken.t,
                    selectedHasPin ? null : selectedLookup.gloss,
                  );
                  bumpParagraphsForWord(selectedToken.k, selectedToken.s, true);
                }}
              >
                {selectedHasPin ? <PinOff size={14} /> : <Pin size={14} />}
                <span>Gloss</span>
              </button>
            )}
          </div>
        </MobileFloatingCard>
      )}

      {/* In-Reader Chapter Switcher Sheet (1:1 swipe-to-dismiss) */}
      <MobileSheet
        open={chaptersOpen}
        title={lesson.collection || "Chapters"}
        onClose={() => setChaptersOpen(false)}
      >
        <div className="m-chapter-list">
          {chapters.map((ch, idx) => (
            <button
              key={ch.uid}
              type="button"
              className="m-chapter-row"
              data-active={ch.uid === lesson.uid || undefined}
              onClick={() => {
                setChaptersOpen(false);
                if (ch.uid !== lesson.uid) {
                  stopPlayback(true);
                  flushProgressNow();
                  onOpenLesson(ch.uid);
                }
              }}
            >
              <span className="m-chapter-num">{idx + 1}</span>
              <div className="m-chapter-info">
                <div className="m-chapter-title">{ch.title}</div>
                <div className="m-chapter-sub">
                  <span>{ch.word_count.toLocaleString()} words</span>
                  {(ch.preloaded_count || 0) >= 5 && (
                    <span className="m-preloaded-chip">
                      <Sparkles size={10} />
                      Preloaded
                    </span>
                  )}
                </div>
              </div>
              <div className="m-chapter-right">
                {ch.completed && (
                  <span className="m-done-badge">
                    <Check size={13} strokeWidth={2.4} />
                  </span>
                )}
                {ch.downloaded && <span className="m-offline-dot" />}
              </div>
            </button>
          ))}
        </div>
      </MobileSheet>

      {/* Appearance & Study Sheet (1:1 swipe-to-dismiss) */}
      <MobileSheet
        open={appearanceOpen}
        title="Appearance"
        onClose={() => setAppearanceOpen(false)}
      >
        <MobileAppearanceControls
          prefs={prefs}
          onUpdatePrefs={onUpdatePrefs}
          showChineseOption={isChinese}
          hideTypeface={isChinese}
          isRtl={rtl}
        />
      </MobileSheet>
    </div>
  );
}

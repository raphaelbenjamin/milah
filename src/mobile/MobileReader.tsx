import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  List,
  Pause,
  Pin,
  PinOff,
  Play,
  Sparkles,
  Type,
  Volume2,
  X,
} from "lucide-react";
import { annotatedLineHeightPx, readerGlossSize } from "../lib/reading";
import { loadVoices, sayWord, speak, ttsAvailable, type SpeakHandle } from "../lib/tts";
import { resolveClickKnownCycle } from "../views/reader/clickKnownCycle";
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

const PLAYBACK_RATES = [0.8, 1, 1.25, 1.5] as const;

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
  onWordTap: (e: React.MouseEvent, tokenIndex: number) => void;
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
  onWordTap,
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
        const showGloss =
          showInlineTranslations &&
          status !== 4 &&
          status !== 5 &&
          pin &&
          !pin.deleted &&
          pin.translation;
        const glossInfo = glosses?.[token.s];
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
            onClick={(e) => onWordTap(e, index)}
          >
            {showReading && <span className="m-word-pinyin">{glossInfo?.r}</span>}
            {surface}
            {showGloss && <span className="m-word-gloss">{pin.translation}</span>}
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
  prefs: ReaderPrefs;
  syncStatus: SyncStatusState;
  isOnline: boolean;
  onBack: () => void;
  onOpenLesson: (uid: string) => void;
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

interface SpeechWordMap {
  charStart: number;
  charEnd: number;
  tokenIndex: number;
}

function buildParagraphSpeech(
  block: ParagraphBlock,
  lang: string,
  fromTokenIndex: number,
): { text: string; words: SpeechWordMap[] } {
  let text = "";
  const words: SpeechWordMap[] = [];
  for (const { token, index } of block.tokens) {
    if (index < fromTokenIndex) continue;
    const part = displayText(token.t, lang);
    const start = text.length;
    text += part;
    if (token.w) {
      words.push({ charStart: start, charEnd: text.length, tokenIndex: index });
    }
  }
  return { text: text.trimEnd(), words };
}

function findSpokenToken(words: SpeechWordMap[], charIndex: number): number | null {
  if (!words.length) return null;
  let lo = 0;
  let hi = words.length - 1;
  let best = words[0].tokenIndex;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].charStart <= charIndex) {
      best = words[mid].tokenIndex;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export function MobileReader({
  syncConfig,
  lesson,
  chapters,
  termsByKey,
  pinsByKey,
  prefs,
  syncStatus,
  isOnline,
  onBack,
  onOpenLesson,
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

  // Offline Lantern read-aloud state
  const [playbackState, setPlaybackState] = useState<"idle" | "playing" | "paused">("idle");
  const [spokenTokenIndex, setSpokenTokenIndex] = useState<number | null>(null);
  const [followState, setFollowState] = useState<ScrollFollowState>("following");
  const [returnDir, setReturnDir] = useState<-1 | 0 | 1>(0);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const hairlineRef = useRef<HTMLDivElement | null>(null);
  const lanternRef = useRef<HTMLDivElement | null>(null);
  const outgoingLampRef = useRef<HTMLDivElement | null>(null);
  const lampFadesRef = useRef<Animation[]>([]);
  const lastLampPosRef = useRef<{ x: number; y: number; width: number; height: number; tok: number } | null>(null);
  const lampBaseRef = useRef<{ width: number; height: number } | null>(null);

  const scrollDriverRef = useRef<ReaderScrollDriver>(new ReaderScrollDriver());
  const scrollRafRef = useRef<number | null>(null);
  const lastScrollY = useRef(0);
  const restoredKeyRef = useRef<string>("");
  const localEditedAtRef = useRef<number>(0);
  const promotedInLesson = useRef<Set<string>>(new Set());
  const progressTimer = useRef<number | null>(null);
  const latestAnchorRef = useRef<number>(lesson.anchor || 0);

  const speakHandleRef = useRef<SpeakHandle | null>(null);
  const playbackGenRef = useRef(0);
  const activeParaDomRef = useRef<number | null>(null);
  const activeSpokenDomRef = useRef<HTMLElement | null>(null);
  const pageSwipeRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const canSpeak = useMemo(() => ttsAvailable(), []);
  const rtl = isRtlLang(lesson.lang);
  const isChinese = lesson.lang === "zh";
  const isPaged = prefs.layout === "pages";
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

  // Preload system voices once for snappy offline read-aloud
  useEffect(() => {
    if (canSpeak) void loadVoices();
  }, [canSpeak]);

  const recording = useRef<HTMLAudioElement>(null);
  const [recordingState, setRecordingState] = useState<"hidden" | "available" | "loading" | "retry" | "ready">("hidden");
  const [requestAudio, setRequestAudio] = useState(0);
  const audioUrl = syncConfig
    ? syncConfig.url.replace(/\/+$/, "") + "/api/sync/audio/" + encodeURIComponent(lesson.uid)
    : null;
  const token = syncConfig?.token;
  useEffect(() => {
    setRequestAudio(0);
    setRecordingState("hidden");
  }, [audioUrl, token]);

  // A recording may arrive after its text, while this chapter is already open.
  useEffect(() => {
    if (!isOnline || !audioUrl || !token || recordingState !== "hidden") return;
    const controller = new AbortController();
    void fetch(audioUrl, {
      method: "HEAD",
      signal: controller.signal,
      headers: { authorization: "Bearer " + token },
    }).then(response => {
      if (!controller.signal.aborted && response.ok && response.headers.get("content-type")?.startsWith("audio/")) {
        setRecordingState("available");
      }
    }).catch(() => { /* Retry on the next sync. */ });
    return () => controller.abort();
  }, [audioUrl, token, recordingState, isOnline, syncStatus.lastSyncedAt]);

  useEffect(() => {
    const player = recording.current;
    if (!requestAudio || !audioUrl || !token || !player) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    setRecordingState("loading");
    void fetch(audioUrl, {
      signal: controller.signal,
      headers: { authorization: "Bearer " + token },
    }).then(async response => {
      if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/")) {
        throw new Error("Recording unavailable");
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      player.src = objectUrl;
      setRecordingState("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setRecordingState("retry");
    });
    return () => {
      controller.abort();
      if (objectUrl) {
        player.pause();
        player.removeAttribute("src");
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [audioUrl, token, requestAudio]);

  const stopPlayback = useCallback((clearSpoken = true) => {
    playbackGenRef.current += 1;
    speakHandleRef.current?.stop();
    speakHandleRef.current = null;
    scrollDriverRef.current.cancel();
    setPlaybackState(clearSpoken ? "idle" : "paused");
    if (clearSpoken) {
      setSpokenTokenIndex(null);
      setFollowState("following");
      setReturnDir(0);
    }
  }, []);

  // Reset state cleanly when switching chapters
  useEffect(() => {
    stopPlayback(true);
    promotedInLesson.current.clear();
    setSelectedIndex(null);
    setResumeHighlightTok(null);
    setChromeHidden(false);
    setFinishedBanner(false);
    restoredKeyRef.current = "";
    localEditedAtRef.current = 0;
    latestAnchorRef.current = lesson.anchor || 0;
    setPageIdx(pageOfToken(pages, lesson.anchor || 0));
  }, [lesson.uid, pages, stopPlayback]);

  // Stop speech cleanly on unmount or page hide
  useEffect(() => {
    return () => {
      playbackGenRef.current += 1;
      speakHandleRef.current?.stop();
      speakHandleRef.current = null;
      scrollDriverRef.current.cancel();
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
    const bottomInset = 92;
    const top = rect.top + topInset;
    const bottom = Math.max(top + 120, rect.bottom - bottomInset);
    return { top, bottom, height: bottom - top };
  }, []);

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

  // Chain offline Web Speech paragraph-by-paragraph for rock-solid iOS WebKit reliability
  const startSpeakingFrom = useCallback(
    (startToken: number, rateOverride?: number) => {
      if (!canSpeak || !paragraphs.length) return;
      recording.current?.pause();
      playbackGenRef.current += 1;
      const gen = playbackGenRef.current;
      speakHandleRef.current?.stop();
      speakHandleRef.current = null;

      let pIdx = paragraphs.findIndex((p) => startToken >= p.startToken && startToken < p.endToken);
      if (pIdx < 0) {
        pIdx = paragraphs.findIndex((p) => p.endToken > startToken);
      }
      if (pIdx < 0) pIdx = 0;

      const rate = rateOverride ?? prefs.playbackRate;
      setPlaybackState("playing");
      setFollowState("following");
      setReturnDir(0);
      setChromeHidden(false);

      const speakParagraphAt = (idx: number, fromTok: number) => {
        if (gen !== playbackGenRef.current) return;
        if (idx >= paragraphs.length) {
          if (isPaged && pageIdx < pages.length - 1) {
            goToPage(pageIdx + 1, true);
            setPlaybackState("idle");
            setSpokenTokenIndex(null);
            return;
          }
          speakHandleRef.current = null;
          setPlaybackState("idle");
          setSpokenTokenIndex(null);
          return;
        }
        const block = paragraphs[idx];
        const { text, words } = buildParagraphSpeech(block, lesson.lang, fromTok);
        if (!text || !words.length) {
          speakParagraphAt(idx + 1, paragraphs[idx + 1]?.startToken ?? 0);
          return;
        }
        setSpokenTokenIndex(words[0].tokenIndex);
        speakHandleRef.current = speak(text, {
          lang: lesson.lang,
          rate,
          onWord(charIndex) {
            if (gen !== playbackGenRef.current) return;
            const tok = findSpokenToken(words, charIndex);
            if (tok !== null) {
              setSpokenTokenIndex(tok);
              latestAnchorRef.current = tok;
            }
          },
          onEnd(completed) {
            if (gen !== playbackGenRef.current) return;
            if (!completed) return;
            const nextIdx = idx + 1;
            if (nextIdx < paragraphs.length) {
              speakParagraphAt(nextIdx, paragraphs[nextIdx].startToken);
            } else {
              speakHandleRef.current = null;
              setPlaybackState("idle");
              setSpokenTokenIndex(null);
              commitProgress(words[words.length - 1].tokenIndex, !isPaged || pageIdx >= pages.length - 1);
            }
          },
        });
      };

      speakParagraphAt(pIdx, Math.max(startToken, paragraphs[pIdx].startToken));
    },
    [canSpeak, paragraphs, prefs.playbackRate, lesson.lang, isPaged, pageIdx, pages.length, goToPage, commitProgress],
  );

  const handleTogglePlayback = useCallback(() => {
    if (!canSpeak) return;
    if (playbackState === "playing") {
      stopPlayback(false);
      if (spokenTokenIndex !== null) {
        commitProgress(spokenTokenIndex, false);
      }
      return;
    }
    const startTok =
      selectedIndex !== null
        ? selectedIndex
        : spokenTokenIndex !== null
          ? spokenTokenIndex
          : findFirstVisibleToken();
    startSpeakingFrom(startTok);
  }, [canSpeak, playbackState, stopPlayback, spokenTokenIndex, selectedIndex, findFirstVisibleToken, startSpeakingFrom, commitProgress]);

  const handleCyclePlaybackRate = useCallback(() => {
    const idx = PLAYBACK_RATES.findIndex((r) => Math.abs(r - prefs.playbackRate) < 0.05);
    const nextRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    onUpdatePrefs({ playbackRate: nextRate });
    if (playbackState === "playing" && spokenTokenIndex !== null) {
      startSpeakingFrom(spokenTokenIndex, nextRate);
    }
  }, [prefs.playbackRate, onUpdatePrefs, playbackState, spokenTokenIndex, startSpeakingFrom]);

  // O(1) Incremental DOM updates for Read-Along dimming, spoken word, active paragraph, and Lantern lamp
  const isReadAlongActive = spokenTokenIndex !== null && prefs.lanternStyle === "read-along";

  useLayoutEffect(() => {
    const article = articleRef.current;
    const lantern = lanternRef.current;
    const outgoing = outgoingLampRef.current;
    if (!article) return;

    // Clear previous spoken word attribute
    if (activeSpokenDomRef.current) {
      delete activeSpokenDomRef.current.dataset.spoken;
      activeSpokenDomRef.current = null;
    }

    const paraEls = article.querySelectorAll<HTMLElement>(".m-para[data-para]");

    if (spokenTokenIndex === null) {
      // Clean up read-along & active paragraph attributes
      paraEls.forEach((p) => {
        delete p.dataset.read;
        p.classList.remove("is-spoken-para");
      });
      activeParaDomRef.current = null;
      if (lantern) lantern.style.opacity = "0";
      if (outgoing) outgoing.style.opacity = "0";
      lastLampPosRef.current = null;
      return;
    }

    const wordEl = article.querySelector<HTMLElement>(`[data-tok="${spokenTokenIndex}"]`);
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
        paraEls.forEach((p) => {
          const idx = Number(p.dataset.para);
          p.dataset.read = idx < nextParaIdx ? "past" : idx === nextParaIdx ? "active" : "future";
          p.classList.toggle("is-spoken-para", prefs.highlightParagraph && idx === nextParaIdx);
        });
      } else if (prevParaIdx !== nextParaIdx) {
        const lo = Math.min(prevParaIdx, nextParaIdx);
        const hi = Math.max(prevParaIdx, nextParaIdx);
        paraEls.forEach((p) => {
          const idx = Number(p.dataset.para);
          if (idx >= lo && idx <= hi) {
            p.dataset.read = idx < nextParaIdx ? "past" : idx === nextParaIdx ? "active" : "future";
          }
          if (idx === prevParaIdx || idx === nextParaIdx) {
            p.classList.toggle("is-spoken-para", prefs.highlightParagraph && idx === nextParaIdx);
          }
        });
      } else {
        parentPara?.classList.toggle("is-spoken-para", prefs.highlightParagraph);
      }
      activeParaDomRef.current = nextParaIdx;
    }

    // Position GPU-composited Lantern lamp for Highlight & Underline modes (zero text reflow)
    if (!lantern) return;
    if (prefs.lanternStyle === "read-along" || !wordEl) {
      lantern.style.opacity = "0";
      lastLampPosRef.current = null;
      return;
    }

    const articleRect = article.getBoundingClientRect();
    const wordRect = wordEl.getBoundingClientRect();
    const isUnderline = prefs.lanternStyle === "underline";
    const target = {
      x: wordRect.left - articleRect.left - (isUnderline ? 0 : 3),
      y: isUnderline
        ? wordRect.bottom - articleRect.top + 1
        : wordRect.top - articleRect.top - 1.5,
      width: wordRect.width + (isUnderline ? 0 : 6),
      height: isUnderline ? 2.5 : wordRect.height + 3,
      tok: spokenTokenIndex,
    };

    const prev = lastLampPosRef.current;
    const sameLine =
      !reducedMotion &&
      Boolean(prev) &&
      Math.abs(target.y - prev!.y) <= Math.max(12, target.height * 0.55) &&
      Math.abs(target.x - prev!.x) <= Math.max(target.width, prev!.width) + 120;

    // Crossfade on line wraps & jumps (matches macOS c311c19)
    if (!sameLine && prev && prev.tok !== spokenTokenIndex && outgoing && !document.hidden) {
      lampFadesRef.current.forEach((a) => a.cancel());
      outgoing.style.width = `${prev.width}px`;
      outgoing.style.height = `${prev.height}px`;
      outgoing.style.transformOrigin = "0 0";
      outgoing.style.transform = `translate3d(${prev.x}px, ${prev.y}px, 0)`;
      const timing = { duration: 160, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
      lampFadesRef.current = [
        outgoing.animate({ opacity: [1, 0] }, timing),
        lantern.animate({ opacity: [0, 1] }, timing),
      ];
    }

    // Compositor-only transform scaling on same-line glides (matches desktop Reader.tsx)
    lantern.style.transformOrigin = "0 0";
    if (!sameLine || !lampBaseRef.current || lampBaseRef.current.width <= 0 || lampBaseRef.current.height <= 0) {
      lampBaseRef.current = { width: Math.max(1, target.width), height: Math.max(1, target.height) };
      lantern.style.width = `${target.width}px`;
      lantern.style.height = `${target.height}px`;
      lantern.style.transition = "opacity 160ms cubic-bezier(0.22, 1, 0.36, 1)";
      lantern.style.transform = `translate3d(${target.x}px, ${target.y}px, 0) scale(1, 1)`;
    } else {
      const base = lampBaseRef.current;
      const sx = target.width / base.width;
      const sy = target.height / base.height;
      lantern.style.transition =
        "transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms cubic-bezier(0.22, 1, 0.36, 1)";
      lantern.style.transform = `translate3d(${target.x}px, ${target.y}px, 0) scale(${sx}, ${sy})`;
    }
    lantern.style.opacity = "1";
    lastLampPosRef.current = target;
  }, [
    spokenTokenIndex,
    prefs.lanternStyle,
    prefs.highlightParagraph,
    prefs.fontSize,
    prefs.lineSpacing,
    prefs.font,
    prefs.showInlineTranslations,
    reducedMotion,
    paragraphs,
  ]);

  // Auto-follow during continuous playback using macOS ReaderScrollDriver (80% trigger → 18% landing)
  useEffect(() => {
    if (isPaged || playbackState !== "playing" || spokenTokenIndex === null || !prefs.autoFollow) {
      return;
    }
    const scroller = scrollRef.current;
    const article = articleRef.current;
    const view = getUsableViewport();
    if (!scroller || !article || !view) return;
    const wordEl = article.querySelector<HTMLElement>(`[data-tok="${spokenTokenIndex}"]`);
    if (!wordEl) return;

    const wordRect = wordEl.getBoundingClientRect();
    if (followState === "browsing") {
      const vis = tokenVisibility(wordRect, view);
      setReturnDir(vis);
      return;
    }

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
  }, [
    isPaged,
    playbackState,
    spokenTokenIndex,
    prefs.autoFollow,
    followState,
    annotationLanePx,
    reducedMotion,
    getUsableViewport,
  ]);

  const handleBackToCurrent = useCallback(() => {
    const scroller = scrollRef.current;
    const article = articleRef.current;
    const view = getUsableViewport();
    if (!scroller || !article || !view || spokenTokenIndex === null) return;
    const wordEl = article.querySelector<HTMLElement>(`[data-tok="${spokenTokenIndex}"]`);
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
    setFollowState("returning");
    setReturnDir(0);
    if (targetTop !== undefined) {
      scrollDriverRef.current.follow(
        scroller,
        targetTop,
        reducedMotion,
        () => {
          setFollowState("following");
        },
        { kind: "return" },
      );
    } else {
      setFollowState("following");
    }
  }, [spokenTokenIndex, annotationLanePx, reducedMotion, getUsableViewport]);

  const handleUserScrollIntent = useCallback(() => {
    if (scrollDriverRef.current.moving) {
      scrollDriverRef.current.cancel();
    }
    if (playbackState === "playing" && followState !== "browsing") {
      setFollowState("browsing");
    }
  }, [playbackState, followState]);

  const handleScroll = useCallback(() => {
    if (isPaged || scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = scrollRef.current;
      if (!container) return;
      const y = container.scrollTop;
      const delta = y - lastScrollY.current;
      lastScrollY.current = y;

      // Auto-hide chrome smoothly on downward scroll when not actively following playback
      if (!scrollDriverRef.current.moving) {
        if (y < 36) {
          setChromeHidden(false);
        } else if (delta > 16 && playbackState !== "playing") {
          setChromeHidden(true);
        } else if (delta < -22) {
          setChromeHidden(false);
        }
      }

      // Check auto-reattach or Back-to-current direction when user is browsing during playback
      if (playbackState === "playing" && spokenTokenIndex !== null && followState === "browsing") {
        const view = getUsableViewport();
        const wordEl = articleRef.current?.querySelector<HTMLElement>(`[data-tok="${spokenTokenIndex}"]`);
        if (view && wordEl) {
          const rect = wordEl.getBoundingClientRect();
          if (shouldAutoReattach(rect, view)) {
            setFollowState("following");
            setReturnDir(0);
          } else {
            setReturnDir(tokenVisibility(rect, view));
          }
        }
      }

      const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
      const pct = Math.min(100, Math.max(0, Math.round((y / maxScroll) * 100)));
      if (hairlineRef.current) {
        hairlineRef.current.style.width = `${pct}%`;
      }
      setScrollPct((prev) => (prev === pct ? prev : pct));

      if (progressTimer.current !== null) window.clearTimeout(progressTimer.current);
      progressTimer.current = window.setTimeout(() => {
        progressTimer.current = null;
        const anchor = findFirstVisibleToken();
        latestAnchorRef.current = anchor;
        localEditedAtRef.current = Math.floor(Date.now() / 1000);
        commitProgress(anchor, pct >= 99);
      }, 650);
    });
  }, [
    isPaged,
    playbackState,
    spokenTokenIndex,
    followState,
    getUsableViewport,
    findFirstVisibleToken,
    commitProgress,
  ]);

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
      if (savedTerm && !savedTerm.deleted && savedTerm.translation) {
        return {
          gloss: savedTerm.translation,
          reading: preloaded?.r,
          sourceLabel: "Saved",
        };
      }
      if (preloaded?.g) {
        return {
          gloss: preloaded.g,
          reading: preloaded.r,
          sourceLabel: "Dictionary",
        };
      }
      return { gloss: "", reading: preloaded?.r, sourceLabel: "" };
    },
    [lesson.glosses, lesson.lang, termsByKey],
  );

  const handleWordTap = useCallback(
    (e: React.MouseEvent, tokenIndex: number) => {
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > 0) return;
      e.stopPropagation();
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
        if (action.nextStatus !== undefined) {
          onSetWordStatus(lesson.lang, tk.k, action.nextStatus, {
            translation: bestGloss || undefined,
            context: sentence,
          });
        }
        if (action.inline === "show" && prefs.showInlineTranslations && compactWordGloss(bestGloss)) {
          onSetInlinePin(lesson.uid, tk.s, tk.t, bestGloss);
        } else if (action.inline === "hide" && hasPin) {
          onSetInlinePin(lesson.uid, tk.s, tk.t, null);
        }
        return;
      }

      if (currentStatus === 0) {
        onSetWordStatus(lesson.lang, tk.k, 1, {
          translation: bestGloss || undefined,
          context: sentence,
        });
      }
      if (prefs.showInlineTranslations && !hasPin && compactWordGloss(bestGloss)) {
        onSetInlinePin(lesson.uid, tk.s, tk.t, bestGloss);
      }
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
    ],
  );

  const remainingNewWordKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const tk of tokens) {
      if (!tk.w || !tk.k) continue;
      const saved = termsByKey.get(termKey(lesson.lang, tk.k));
      if (!saved || saved.deleted || saved.status === 0) {
        keys.add(tk.k);
      }
    }
    return [...keys];
  }, [tokens, termsByKey, lesson.lang]);

  const handleFinish = () => {
    stopPlayback(true);
    onFinishChapter(lesson.uid, lesson.lang, remainingNewWordKeys);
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
    handleUserScrollIntent();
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

  const isLastPage = !isPaged || pageIdx >= pages.length - 1;
  const showBackToCurrent =
    !isPaged &&
    playbackState === "playing" &&
    spokenTokenIndex !== null &&
    followState === "browsing" &&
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
            style={{ width: `${scrollPct}%` }}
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
        onWheel={handleUserScrollIntent}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          edgeSwipe.onTouchCancel();
          pageSwipeRef.current = null;
        }}
        onClick={(e) => {
          const sel = window.getSelection();
          if (sel && sel.toString().trim().length > 0) return;
          if (selectedIndex !== null) {
            setSelectedIndex(null);
            return;
          }
          if (isPaged) {
            const x = e.clientX;
            const w = window.innerWidth;
            if (x < w * 0.22) {
              const prev = rtl ? pageIdx + 1 : pageIdx - 1;
              if (prev >= 0 && prev < pages.length) {
                goToPage(prev);
                return;
              }
            }
            if (x > w * 0.78) {
              const next = rtl ? pageIdx - 1 : pageIdx + 1;
              if (next >= 0 && next < pages.length) {
                goToPage(next);
                return;
              }
            }
          }
          setChromeHidden((prev) => !prev);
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
          data-read-along={isReadAlongActive ? "1" : "0"}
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
              onWordTap={handleWordTap}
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

      {/* ElevenReader-inspired Floating Bottom Dock: Back-to-Current Pill + Compact Liquid Glass Player/Progress Capsule */}
      <div className="m-reader-bottom-dock">
        <audio
          ref={recording}
          controls
          aria-label="Lesson recording"
          style={{ display: recordingState === "ready" && !chromeHidden ? "block" : "none", pointerEvents: "auto", width: "100%" }}
          onPlay={() => stopPlayback(true)}
          onError={() => { if (recording.current?.hasAttribute("src")) setRecordingState("retry"); }}
        />
        {!chromeHidden && recordingState !== "hidden" && recordingState !== "ready" && (
          <button
            type="button"
            className="m-back-to-current"
            disabled={!isOnline || recordingState === "loading"}
            onClick={() => setRequestAudio(n => n + 1)}
          >
            {recordingState === "loading" ? "Loading recording…" : recordingState === "retry" ? "Retry recording" : "Load recording"}
          </button>
        )}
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
          data-hidden={
            (chromeHidden && playbackState !== "playing") ||
            (prefs.showWordSheet && selectedIndex !== null)
          }
          onClick={(e) => e.stopPropagation()}
        >
          {canSpeak && (
            <button
              type="button"
              className="m-play-btn"
              aria-label={playbackState === "playing" ? "Pause read aloud" : "Read aloud"}
              onClick={handleTogglePlayback}
            >
              {playbackState === "playing" ? (
                <Pause size={16} strokeWidth={2.2} fill="currentColor" />
              ) : (
                <Play size={16} strokeWidth={2.2} fill="currentColor" style={{ marginInlineStart: 2 }} />
              )}
            </button>
          )}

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
                <span>{scrollPct}%</span>
                <span>·</span>
                <span>{lesson.word_count.toLocaleString()} words</span>
              </div>
            )}
          </div>

          <div className="m-bottom-right">
            {canSpeak && playbackState !== "idle" ? (
              <button
                type="button"
                className="m-speed-chip"
                aria-label={`Playback speed ${prefs.playbackRate}x`}
                onClick={handleCyclePlaybackRate}
              >
                {prefs.playbackRate}×
              </button>
            ) : (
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
            )}
          </div>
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
              {canSpeak && (
                <button
                  type="button"
                  className="m-icon-btn m-icon-btn--quiet m-word-close"
                  aria-label="Pronounce word"
                  onClick={() => sayWord(displayText(selectedToken.t, lesson.lang), lesson.lang)}
                >
                  <Volume2 size={15} strokeWidth={1.85} />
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

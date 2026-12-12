import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  List,
  Pin,
  PinOff,
  Sparkles,
  Type,
  X,
} from "lucide-react";
import { resolveClickKnownCycle } from "../views/reader/clickKnownCycle";
import { compactWordGloss } from "../views/reader/wordGloss";
import { MOBILE_FONT_STACKS, MobileAppearanceControls } from "./MobileAppearanceControls";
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
} from "./types";

const LINE_HEIGHTS: Record<LineSpacingPreset, { normal: number; inline: number }> = {
  compact: { normal: 1.54, inline: 2.18 },
  comfortable: { normal: 1.68, inline: 2.34 },
  relaxed: { normal: 1.88, inline: 2.55 },
};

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
  onWordTap,
}: ParagraphProps) {
  return (
    <p className="m-para" data-para={block.index}>
      {block.tokens.map(({ token, index }) => {
        if (!token.w) {
          return <span key={index}>{displayText(token.t, lang)}</span>;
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
        const surface = displayText(token.t, lang);

        return (
          <span
            key={index}
            className="m-word"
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

export function MobileReader({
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
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [scrollPct, setScrollPct] = useState(0);
  const [pageIdx, setPageIdx] = useState(0);
  const [finishedBanner, setFinishedBanner] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const hairlineRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const lastScrollY = useRef(0);
  const restoredKeyRef = useRef<string>("");
  const localEditedAtRef = useRef<number>(0);
  const promotedInLesson = useRef<Set<string>>(new Set());
  const progressTimer = useRef<number | null>(null);
  const latestAnchorRef = useRef<number>(lesson.anchor || 0);

  const rtl = isRtlLang(lesson.lang);
  const isChinese = lesson.lang === "zh";
  const isPaged = prefs.layout === "pages";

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
    // Offset token indexes back to lesson-global indexes so glosses, anchors, and taps match Mac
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
  const nextChapter = chapterIndex >= 0 && chapterIndex < chapters.length - 1 ? chapters[chapterIndex + 1] : null;

  useEffect(() => {
    promotedInLesson.current.clear();
    setSelectedIndex(null);
    setChromeHidden(false);
    setFinishedBanner(false);
    restoredKeyRef.current = "";
    localEditedAtRef.current = 0;
    latestAnchorRef.current = lesson.anchor || 0;
    setPageIdx(pageOfToken(pages, lesson.anchor || 0));
  }, [lesson.uid, pages]);

  // Exact word-token scroll restoration (also handles newer remote Mac anchor arriving via sync)
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !tokens.length) return;

    const remoteTs = lesson.progress_updated_at || 0;
    // Skip re-scrolling if we already restored this exact (uid, anchor, layout) or if user just scrolled locally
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

      // Find exact word span or nearest subsequent word token
      let targetEl = el.querySelector<HTMLElement>(`[data-tok="${targetAnchor}"]`);
      if (!targetEl) {
        for (let i = targetAnchor; i < Math.min(tokens.length, targetAnchor + 40); i++) {
          if (tokens[i]?.w) {
            targetEl = el.querySelector<HTMLElement>(`[data-tok="${i}"]`);
            if (targetEl) break;
          }
        }
      }
      if (!targetEl) {
        for (let i = targetAnchor; i >= Math.max(0, targetAnchor - 40); i--) {
          if (tokens[i]?.w) {
            targetEl = el.querySelector<HTMLElement>(`[data-tok="${i}"]`);
            if (targetEl) break;
          }
        }
      }

      if (targetEl) {
        const containerRect = el.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const desiredTop = el.scrollTop + (targetRect.top - containerRect.top) - 78;
        el.scrollTop = Math.max(0, desiredTop);
      }

      const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
      setScrollPct(Math.min(100, Math.max(0, Math.round((el.scrollTop / maxScroll) * 100))));
      restoredKeyRef.current = restoreSig;
    };

    // Wait one frame + fonts.ready so word vertical positions are 100% settled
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

  const handleScroll = useCallback(() => {
    if (isPaged || scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = scrollRef.current;
      if (!container) return;
      const y = container.scrollTop;
      const delta = y - lastScrollY.current;
      lastScrollY.current = y;

      if (y < 36) {
        setChromeHidden(false);
      } else if (delta > 16) {
        setChromeHidden(true);
      } else if (delta < -22) {
        setChromeHidden(false);
      }

      const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
      const pct = Math.min(100, Math.max(0, Math.round((y / maxScroll) * 100)));
      // Direct DOM update for hairline progress bar (zero React re-renders during 120Hz scroll)
      if (hairlineRef.current) {
        hairlineRef.current.style.width = `${pct}%`;
      }
      setScrollPct((prev) => (prev === pct ? prev : pct));

      if (progressTimer.current !== null) window.clearTimeout(progressTimer.current);
      progressTimer.current = window.setTimeout(() => {
        progressTimer.current = null;
        const el = scrollRef.current;
        if (!el) return;
        const topLine = el.getBoundingClientRect().top + 76;
        const paraEls = el.querySelectorAll<HTMLElement>("[data-para]");
        let foundAnchor: number | null = null;
        for (let i = 0; i < paraEls.length; i++) {
          const rect = paraEls[i].getBoundingClientRect();
          if (rect.bottom >= topLine) {
            const wordEls = paraEls[i].querySelectorAll<HTMLElement>("[data-tok]");
            for (let j = 0; j < wordEls.length; j++) {
              const wRect = wordEls[j].getBoundingClientRect();
              if (wRect.bottom >= topLine) {
                const tok = Number(wordEls[j].dataset.tok);
                if (Number.isFinite(tok)) foundAnchor = tok;
                break;
              }
            }
            if (foundAnchor === null) {
              const block = paragraphs[Number(paraEls[i].dataset.para)];
              if (block) foundAnchor = block.firstWordIndex;
            }
            break;
          }
        }
        if (foundAnchor !== null) {
          latestAnchorRef.current = foundAnchor;
          localEditedAtRef.current = Math.floor(Date.now() / 1000);
        }
        commitProgress(latestAnchorRef.current, pct >= 99);
      }, 650);
    });
  }, [isPaged, paragraphs, commitProgress]);

  const goToPage = useCallback(
    (nextPage: number) => {
      if (!pages.length) return;
      const clamped = Math.min(Math.max(0, nextPage), pages.length - 1);
      setPageIdx(clamped);
      setSelectedIndex(null);
      const startTok = pages[clamped].start;
      const firstWord = tokens.slice(startTok, pages[clamped].end).findIndex((t) => t.w);
      const anchor = firstWord >= 0 ? startTok + firstWord : startTok;
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      setScrollPct(pages.length > 1 ? Math.round((clamped / (pages.length - 1)) * 100) : 100);
      commitProgress(anchor, clamped >= pages.length - 1);
    },
    [pages, tokens, commitProgress],
  );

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
      // Do not intercept if the user is selecting text for native iOS Translate/Copy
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
    onFinishChapter(lesson.uid, lesson.lang, remainingNewWordKeys);
    setFinishedBanner(true);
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

  const lh = LINE_HEIGHTS[prefs.lineSpacing];
  const articleStyle = {
    fontFamily: isChinese ? "var(--m-font-chinese)" : MOBILE_FONT_STACKS[prefs.font],
    fontSize: `${prefs.fontSize}px`,
    lineHeight: lh.normal,
    "--m-lh": lh.normal,
    "--m-lh-inline": lh.inline,
  } as React.CSSProperties;

  const isLastPage = !isPaged || pageIdx >= pages.length - 1;

  return (
    <div className="m-reader-shell">
      <div className="m-safe-top-mask" aria-hidden="true" />

      {chromeHidden && scrollPct > 0 && (
        <div className="m-hairline-progress" aria-hidden="true">
          <div ref={hairlineRef} className="m-hairline-progress-fill" style={{ width: `${scrollPct}%` }} />
        </div>
      )}

      <header className="m-reader-topbar" data-hidden={chromeHidden}>
        <button
          type="button"
          className="m-pill-btn"
          onClick={() => {
            flushProgressNow();
            onBack();
          }}
        >
          <ChevronLeft size={18} strokeWidth={1.9} />
          <span>Library</span>
        </button>

        <div className="m-reader-title-group">
          {lesson.collection && <div className="m-reader-collection">{lesson.collection}</div>}
          <div className="m-reader-chapter">{lesson.title}</div>
        </div>

        <div className="m-reader-top-actions">
          {chapters.length > 1 && (
            <button
              type="button"
              className="m-icon-btn"
              aria-label="Chapters"
              onClick={() => setChaptersOpen(true)}
            >
              <List size={18} strokeWidth={1.7} />
            </button>
          )}
          <button
            type="button"
            className="m-icon-btn"
            aria-label="Appearance and reading settings"
            onClick={() => setAppearanceOpen(true)}
          >
            <Type size={18} strokeWidth={1.7} />
          </button>
        </div>
      </header>

      <div
        ref={scrollRef}
        className="m-reader-scroll"
        onScroll={handleScroll}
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
            if (x < w * 0.22 && pageIdx > 0) {
              goToPage(pageIdx - 1);
              return;
            }
            if (x > w * 0.78 && pageIdx < pages.length - 1) {
              goToPage(pageIdx + 1);
              return;
            }
          }
          setChromeHidden((prev) => !prev);
        }}
      >
        <article
          className="m-reader-article"
          style={articleStyle}
          dir={rtl ? "rtl" : "ltr"}
          lang={lesson.lang}
          data-hl={prefs.highlightWords}
          data-inline={prefs.showInlineTranslations}
        >
          {(!isPaged || pageIdx === 0) && (
            <div className="m-reader-chapter-heading">
              {lesson.collection && (
                <div className="m-reader-chapter-kicker">{lesson.collection}</div>
              )}
              <h1 className="m-reader-chapter-h1">{lesson.title}</h1>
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
              onWordTap={handleWordTap}
            />
          ))}

          {/* End-of-chapter Finish + Next/Previous Chapter footer */}
          {isLastPage && (
            <footer className="m-chapter-footer" onClick={(e) => e.stopPropagation()}>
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
                    ? `Finish Chapter · Mark ${remainingNewWordKeys.length} New Known`
                    : lesson.completed || finishedBanner
                      ? "Chapter Completed"
                      : "Finish Chapter"}
                </span>
              </button>

              {(prevChapter || nextChapter) && (
                <div className="m-chapter-nav-row">
                  {prevChapter ? (
                    <button
                      type="button"
                      className="m-chapter-nav-btn"
                      onClick={() => {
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

      {/* Bottom progress / page-turn bar */}
      <div
        className="m-reader-bottombar"
        data-hidden={chromeHidden || (prefs.showWordSheet && selectedIndex !== null)}
      >
        {isPaged ? (
          <>
            <button
              type="button"
              className="m-page-nav-btn"
              disabled={pageIdx <= 0}
              onClick={() => goToPage(pageIdx - 1)}
            >
              <ChevronLeft size={16} />
              <span>Prev</span>
            </button>
            <span className="m-bottom-progress">
              Page {Math.min(pageIdx + 1, Math.max(1, pages.length))} / {Math.max(1, pages.length)}
            </span>
            <button
              type="button"
              className="m-page-nav-btn"
              disabled={pageIdx >= pages.length - 1}
              onClick={() => goToPage(pageIdx + 1)}
            >
              <span>Next</span>
              <ChevronRight size={16} />
            </button>
          </>
        ) : (
          <>
            <div className="m-bottom-progress">
              <span>{scrollPct}% read</span>
              <span>·</span>
              <span>{lesson.word_count.toLocaleString()} words</span>
            </div>
            <div className="m-bottom-progress">
              <span
                className="m-sync-dot"
                data-state={!isOnline ? "offline" : syncStatus.phase}
              />
              <span>
                {!isOnline
                  ? syncStatus.pendingCount > 0
                    ? `Offline (${syncStatus.pendingCount})`
                    : "Offline ready"
                  : syncStatus.pendingCount > 0
                    ? `Syncing ${syncStatus.pendingCount}…`
                    : "Synced"}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Non-blocking compact Word Lookup Sheet (toggleable via Settings -> Word card on tap) */}
      {prefs.showWordSheet && selectedToken && selectedLookup && (
        <section
          className="m-word-sheet"
          aria-label="Word translation"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="m-word-sheet-top">
            <div className="m-word-heading-col">
              <div className="m-word-heading">
                <span className="m-word-surface">{displayText(selectedToken.t, lesson.lang)}</span>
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
                  No gloss cached yet (preload on Mac or install offline dictionary).
                </div>
              )}
            </div>

            <button
              type="button"
              className="m-icon-btn m-word-close"
              aria-label="Close word card"
              onClick={() => setSelectedIndex(null)}
            >
              <X size={15} strokeWidth={1.9} />
            </button>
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
        </section>
      )}

      {/* In-Reader Chapter Switcher Sheet */}
      {chaptersOpen && (
        <div className="m-backdrop" onClick={() => setChaptersOpen(false)}>
          <div className="m-modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="m-sheet-handle" />
            <div className="m-sheet-header">
              <h2 className="m-sheet-title">{lesson.collection || "Chapters"}</h2>
              <button
                type="button"
                className="m-icon-btn"
                aria-label="Close chapters"
                onClick={() => setChaptersOpen(false)}
              >
                <X size={18} strokeWidth={1.7} />
              </button>
            </div>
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
          </div>
        </div>
      )}

      {/* Simplified Appearance & Study Sheet */}
      {appearanceOpen && (
        <div className="m-backdrop" onClick={() => setAppearanceOpen(false)}>
          <div className="m-modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="m-sheet-handle" />
            <div className="m-sheet-header">
              <h2 className="m-sheet-title">Appearance</h2>
              <button
                type="button"
                className="m-icon-btn"
                aria-label="Close appearance settings"
                onClick={() => setAppearanceOpen(false)}
              >
                <X size={18} strokeWidth={1.7} />
              </button>
            </div>

            <MobileAppearanceControls
              prefs={prefs}
              onUpdatePrefs={onUpdatePrefs}
              showChineseOption={isChinese}
              hideTypeface={isChinese}
            />
          </div>
        </div>
      )}
    </div>
  );
}

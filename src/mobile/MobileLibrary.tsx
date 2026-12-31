import { useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  Play,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import { parsePairingInput } from "../lib/mobilePairing";
import { MobileAppearanceControls } from "./MobileAppearanceControls";
import { MobileSheet, useEdgeSwipeBack } from "./components/MobileGlass";
import { termKey } from "./db";
import { downloadLessonsOffline, testSyncConnection } from "./syncClient";
import { decodeLessonTokens } from "./tokens";
import type { MobileLessonRecord, MobileTermRecord, ReaderPrefs, SyncConfig, SyncStatusState } from "./types";

const LANG_NAMES: Record<string, string> = {
  es: "Spanish",
  it: "Italian",
  fr: "French",
  de: "German",
  he: "Hebrew",
  zh: "Mandarin",
  ja: "Japanese",
  pt: "Portuguese",
  en: "English",
  ru: "Russian",
  ar: "Arabic",
};

export interface BookGroup {
  key: string;
  lang: string;
  title: string;
  cover: string | null;
  chapters: MobileLessonRecord[];
  activeChapter: MobileLessonRecord;
  completedCount: number;
  preloadedCount: number;
  downloadedCount: number;
  lastOpenedAt: number;
  progressPct: number;
}

type ShelfEntry =
  | { kind: "book"; key: string; book: BookGroup; sortAt: number }
  | { kind: "lesson"; key: string; lesson: MobileLessonRecord; cover: string | null; sortAt: number };

function MobileCoverPlaceholder({ kind }: { kind: string }) {
  const k = (kind || "text").toLowerCase();
  const boxStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--m-muted)",
  };
  if (k === "audio" || k === "podcast" || k === "song") {
    const bars = [14, 24, 38, 28, 48, 34, 54, 40, 26, 36, 18];
    return (
      <div className="m-cover-placeholder m-cover-placeholder--audio" style={boxStyle} aria-hidden="true">
        <svg viewBox="0 0 110 64" width="64%" fill="none">
          {bars.map((h, i) => (
            <rect
              key={i}
              x={4 + i * 10}
              y={(64 - h) / 2}
              width="4.5"
              height={h}
              rx="2.25"
              fill="currentColor"
              opacity={i % 2 === 0 ? 0.45 : 0.72}
            />
          ))}
        </svg>
      </div>
    );
  }
  if (k === "video") {
    return (
      <div className="m-cover-placeholder m-cover-placeholder--video" style={boxStyle} aria-hidden="true">
        <Play size={22} strokeWidth={1.5} />
      </div>
    );
  }
  if (k === "book" || k === "epub" || k === "pdf") {
    return (
      <div className="m-cover-placeholder m-cover-placeholder--book" style={boxStyle} aria-hidden="true">
        <BookOpen size={24} strokeWidth={1.5} />
      </div>
    );
  }
  return (
    <div className="m-cover-placeholder m-cover-placeholder--text" style={boxStyle} aria-hidden="true">
      <svg viewBox="0 0 84 64" width="54%" fill="none">
        <rect x="0" y="6" width="52" height="4" rx="2" fill="currentColor" opacity="0.58" />
        <rect x="0" y="18" width="84" height="3" rx="1.5" fill="currentColor" opacity="0.28" />
        <rect x="0" y="28" width="76" height="3" rx="1.5" fill="currentColor" opacity="0.28" />
        <rect x="0" y="38" width="80" height="3" rx="1.5" fill="currentColor" opacity="0.28" />
        <rect x="0" y="48" width="46" height="3" rx="1.5" fill="currentColor" opacity="0.2" />
      </svg>
    </div>
  );
}

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function sortChaptersNaturally(chapters: MobileLessonRecord[]): MobileLessonRecord[] {
  return [...chapters].sort((a, b) => naturalCollator.compare(a.title, b.title));
}

export function lessonProgressPct(lesson: MobileLessonRecord): number {
  if (lesson.completed) return 100;
  const approxTokens = Math.max(lesson.word_count * 2, 1);
  return Math.min(99, Math.max(0, Math.round((lesson.anchor / approxTokens) * 100)));
}

export function resolveLessonCover(
  lesson: MobileLessonRecord,
  coversByKey: Map<string, string>,
): string | null {
  if (lesson.cover_key && coversByKey.has(lesson.cover_key)) {
    return coversByKey.get(lesson.cover_key) ?? null;
  }
  return lesson.cover_data || null;
}

export interface LessonWordStats {
  newWords: number;
  distinctWords: number;
  newPct: number;
}

function computeLessonWordStats(
  lesson: MobileLessonRecord,
  termsByKey: Map<string, MobileTermRecord>,
): LessonWordStats | null {
  if (!lesson.downloaded || !lesson.text) return null;
  const tokens = decodeLessonTokens(lesson.text, lesson.lang, lesson.tokens_json);
  const distinct = new Set<string>();
  const unseen = new Set<string>();
  for (const tk of tokens) {
    if (!tk.w || !tk.k) continue;
    distinct.add(tk.k);
    const saved = termsByKey.get(termKey(lesson.lang, tk.k));
    if (!saved || saved.deleted || saved.status === 0) {
      unseen.add(tk.k);
    }
  }
  const distinctWords = distinct.size;
  const newWords = unseen.size;
  const newPct = distinctWords > 0 ? Math.round((newWords / distinctWords) * 100) : 0;
  return { newWords, distinctWords, newPct };
}

interface Props {
  lessons: MobileLessonRecord[];
  coversByKey: Map<string, string>;
  termsByKey: Map<string, MobileTermRecord>;
  prefs: ReaderPrefs;
  syncConfig: SyncConfig | null;
  syncStatus: SyncStatusState;
  isOnline: boolean;
  onOpenLesson: (uid: string) => void;
  onSyncNow: () => void;
  onLessonsDownloaded: () => Promise<void>;
  onUpdatePrefs: (patch: Partial<ReaderPrefs>) => void;
  onSaveSyncConfig: (config: SyncConfig) => Promise<void>;
}

export function MobileLibrary({
  lessons,
  coversByKey,
  termsByKey,
  prefs,
  syncConfig,
  syncStatus,
  isOnline,
  onOpenLesson,
  onSyncNow,
  onLessonsDownloaded,
  onUpdatePrefs,
  onSaveSyncConfig,
}: Props) {
  const [selectedLang, setSelectedLang] = useState<string>("all");
  const [query, setQuery] = useState<string>("");
  const [openBookKey, setOpenBookKey] = useState<string | null>(null);
  const [downloadingBook, setDownloadingBook] = useState<{ done: number; total: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(!syncConfig);
  const [syncExpanded, setSyncExpanded] = useState<boolean>(!syncConfig);
  const [guideExpanded, setGuideExpanded] = useState<boolean>(false);
  const [pairInput, setPairInput] = useState<string>("");
  const [urlInput, setUrlInput] = useState<string>(
    syncConfig?.url || (typeof window !== "undefined" ? window.location.origin : ""),
  );
  const [tokenInput, setTokenInput] = useState<string>(syncConfig?.token || "");
  const [testing, setTesting] = useState(false);
  const [testMessage, setTestMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const languages = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of lessons) counts.set(l.lang, (counts.get(l.lang) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [lessons]);

  const filteredLessons = useMemo(() => {
    const q = query.trim().toLowerCase();
    return lessons.filter((l) => {
      if (selectedLang !== "all" && l.lang !== selectedLang) return false;
      if (!q) return true;
      return l.title.toLowerCase().includes(q) || l.collection.toLowerCase().includes(q);
    });
  }, [lessons, selectedLang, query]);

  const { entries, booksByKey } = useMemo(() => {
    const groups = new Map<string, MobileLessonRecord[]>();
    const singles: MobileLessonRecord[] = [];

    for (const l of filteredLessons) {
      const col = l.collection.trim();
      if (col) {
        const gKey = `${l.lang}\0${col}`;
        const arr = groups.get(gKey) ?? [];
        arr.push(l);
        groups.set(gKey, arr);
      } else {
        singles.push(l);
      }
    }

    const out: ShelfEntry[] = [];
    const bookMap = new Map<string, BookGroup>();

    for (const [key, rawChapters] of groups.entries()) {
      if (rawChapters.length === 1 && rawChapters[0].kind !== "book") {
        singles.push(rawChapters[0]);
        continue;
      }
      const chapters = sortChaptersNaturally(rawChapters);
      const byRecent = [...chapters].sort((a, b) => (b.opened_at || 0) - (a.opened_at || 0));
      const activeChapter =
        byRecent.find((c) => (c.opened_at || 0) > 0 && !c.completed) ??
        chapters.find((c) => !c.completed) ??
        byRecent[0];
      const cover =
        chapters.map((c) => resolveLessonCover(c, coversByKey)).find(Boolean) ?? null;
      const completedCount = chapters.filter((c) => c.completed).length;
      const preloadedCount = chapters.filter((c) => (c.preloaded_count || 0) >= 5).length;
      const downloadedCount = chapters.filter((c) => c.downloaded).length;
      const lastOpenedAt = Math.max(0, ...chapters.map((c) => c.opened_at || 0));
      const totalPct =
        chapters.reduce((sum, c) => sum + lessonProgressPct(c), 0) / Math.max(1, chapters.length);

      const book: BookGroup = {
        key,
        lang: chapters[0].lang,
        title: chapters[0].collection.trim(),
        cover,
        chapters,
        activeChapter,
        completedCount,
        preloadedCount,
        downloadedCount,
        lastOpenedAt,
        progressPct: Math.round(totalPct),
      };
      bookMap.set(key, book);
      out.push({ kind: "book", key, book, sortAt: lastOpenedAt });
    }

    for (const l of singles) {
      out.push({
        kind: "lesson",
        key: l.uid,
        lesson: l,
        cover: resolveLessonCover(l, coversByKey),
        sortAt: l.opened_at || 0,
      });
    }

    out.sort((a, b) => b.sortAt - a.sortAt || a.key.localeCompare(b.key));
    return { entries: out, booksByKey: bookMap };
  }, [filteredLessons, coversByKey]);

  // Most recently opened lesson in current language filter for 1-tap Continue Reading
  const continueLesson = useMemo(() => {
    if (query.trim()) return null;
    const pool = selectedLang === "all" ? lessons : lessons.filter((l) => l.lang === selectedLang);
    const opened = pool.filter((l) => (l.opened_at || 0) > 0 && !l.completed);
    opened.sort((a, b) => (b.opened_at || 0) - (a.opened_at || 0));
    return opened[0] ?? null;
  }, [lessons, selectedLang, query]);

  const openBook = openBookKey ? booksByKey.get(openBookKey) ?? null : null;
  const openBookWordStats = useMemo(() => {
    const map = new Map<string, LessonWordStats>();
    if (!openBook) return map;
    for (const ch of openBook.chapters) {
      const stats = computeLessonWordStats(ch, termsByKey);
      if (stats) map.set(ch.uid, stats);
    }
    return map;
  }, [openBook, termsByKey]);
  const bookEdgeSwipe = useEdgeSwipeBack(Boolean(openBook), () => setOpenBookKey(null));

  const syncLabel = (() => {
    if (!syncConfig) return "Connect";
    if (!isOnline) {
      return syncStatus.pendingCount > 0 ? `Offline · ${syncStatus.pendingCount}` : "Offline";
    }
    if (syncStatus.phase === "syncing") return "Syncing…";
    if (syncStatus.phase === "error") return "Retry";
    if (syncStatus.pendingCount > 0) return `Sync (${syncStatus.pendingCount})`;
    return "Synced";
  })();

  const dotState = !syncConfig
    ? "unconfigured"
    : !isOnline
      ? "offline"
      : syncStatus.phase;

  function openSettings(expandSync = false) {
    setPairInput("");
    setUrlInput(syncConfig?.url || window.location.origin);
    setTokenInput(syncConfig?.token || "");
    setTestMessage(null);
    setSyncExpanded(expandSync || !syncConfig);
    setSettingsOpen(true);
  }

  async function connectWith(cleanUrl: string, cleanToken: string) {
    setTesting(true);
    setTestMessage(null);
    try {
      const check = await testSyncConnection({ url: cleanUrl, token: cleanToken });
      await onSaveSyncConfig({ url: cleanUrl, token: cleanToken });
      setPairInput("");
      setTestMessage({
        tone: "info",
        text: `Connected (${check.lessons} lesson${check.lessons === 1 ? "" : "s"}, ${check.terms} terms).`,
      });
      setSyncExpanded(false);
    } catch (err) {
      setTestMessage({
        tone: "error",
        text: err instanceof Error ? err.message : "Could not reach sync endpoint.",
      });
    } finally {
      setTesting(false);
    }
  }

  function handlePairPaste(raw: string) {
    setPairInput(raw);
    const parsed = parsePairingInput(raw, window.location.origin);
    if (parsed) {
      setUrlInput(parsed.url);
      setTokenInput(parsed.token);
      void connectWith(parsed.url, parsed.token);
    }
  }

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    const fromPair = pairInput.trim() ? parsePairingInput(pairInput, window.location.origin) : null;
    const cleanUrl = (fromPair?.url || urlInput).trim().replace(/\/+$/, "");
    const cleanToken = (fromPair?.token || tokenInput).trim();
    if (!cleanUrl || cleanToken.length < 16) {
      setTestMessage({
        tone: "error",
        text: "Paste your Mac pairing link, or enter your Sync URL and private token (at least 16 characters).",
      });
      return;
    }
    await connectWith(cleanUrl, cleanToken);
  }

  async function handleDownloadBook(book: BookGroup, maxCount: number) {
    if (!syncConfig || !isOnline || downloadingBook) return;
    const startIdx = Math.max(
      0,
      book.chapters.findIndex((c) => c.uid === book.activeChapter.uid),
    );
    const ordered = [...book.chapters.slice(startIdx), ...book.chapters.slice(0, startIdx)];
    const missing = ordered.filter((c) => !c.downloaded).slice(0, maxCount).map((c) => c.uid);
    if (!missing.length) return;
    setDownloadingBook({ done: 0, total: missing.length });
    try {
      await downloadLessonsOffline(syncConfig, missing, (done, total) => {
        setDownloadingBook({ done, total });
      });
      await onLessonsDownloaded();
    } finally {
      setDownloadingBook(null);
    }
  }

  // Book / Podcast Episodes Drill-Down View
  if (openBook) {
    const remainingToDownload = openBook.chapters.length - openBook.downloadedCount;
    const isAudioSeries = openBook.chapters.some((c) =>
      ["audio", "podcast", "song", "video"].includes((c.kind || "").toLowerCase()) || c.has_audio,
    );
    const unitLabel = isAudioSeries ? "episodes" : "chapters";
    return (
      <div className="m-shell" {...bookEdgeSwipe}>
        <header className="m-lib-header">
          <div className="m-lib-header-row">
            <button type="button" className="m-pill-btn m-pill-btn--glass" onClick={() => setOpenBookKey(null)}>
              <ChevronLeft size={17} strokeWidth={1.9} />
              <span>Library</span>
            </button>
            <button
              type="button"
              className="m-primary-btn m-btn-sm"
              onClick={() => onOpenLesson(openBook.activeChapter.uid)}
            >
              Resume
            </button>
          </div>
        </header>

        <main className="m-lib-main">
          <div className="m-book-hero">
            <div className="m-book-hero-cover">
              {openBook.cover ? (
                <img className="m-cover-img" src={openBook.cover} alt="" />
              ) : (
                <MobileCoverPlaceholder kind={isAudioSeries ? "podcast" : "book"} />
              )}
            </div>
            <div className="m-book-hero-meta">
              <div className="m-book-hero-lang">{LANG_NAMES[openBook.lang] || openBook.lang}</div>
              <h1 className="m-book-hero-title" dir="auto">{openBook.title}</h1>
              <div className="m-book-hero-stats">
                <span>{openBook.chapters.length} {unitLabel}</span>
                <span>·</span>
                <span>{openBook.progressPct}% read</span>
                {openBook.preloadedCount > 0 && (
                  <>
                    <span>·</span>
                    <span className="m-violet-text">
                      {openBook.preloadedCount} preloaded
                    </span>
                  </>
                )}
              </div>

              {remainingToDownload > 0 && syncConfig && isOnline ? (
                <button
                  type="button"
                  className="m-pill-btn"
                  style={{ marginTop: 10 }}
                  disabled={Boolean(downloadingBook)}
                  onClick={() => void handleDownloadBook(openBook, 10)}
                >
                  <Download size={14} />
                  <span>
                    {downloadingBook
                      ? `Downloading ${downloadingBook.done}/${downloadingBook.total}…`
                      : `Download next ${Math.min(10, remainingToDownload)} offline`}
                  </span>
                </button>
              ) : (
                <div className="m-offline-pill">
                  <Check size={13} />
                  <span>
                    {openBook.downloadedCount}/{openBook.chapters.length} cached offline
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="m-chapter-list">
            {openBook.chapters.map((ch, idx) => {
              const pct = lessonProgressPct(ch);
              const isResume = ch.uid === openBook.activeChapter.uid;
              const isPreloaded = (ch.preloaded_count || 0) >= 5;
              const stats = openBookWordStats.get(ch.uid) ?? null;
              const isDone = ch.completed || (stats !== null && stats.newWords === 0);
              return (
                <button
                  key={ch.uid}
                  type="button"
                  className="m-chapter-row"
                  data-active={isResume || undefined}
                  onClick={() => onOpenLesson(ch.uid)}
                >
                  <span className="m-chapter-num">{idx + 1}</span>
                  <div className="m-chapter-info">
                    <div className="m-chapter-title" dir="auto">{ch.title}</div>
                    <div className="m-chapter-sub">
                      {stats !== null ? (
                        <span className={stats.newWords === 0 ? "m-new-chip is-done" : "m-new-chip"}>
                          <span className="m-new-dot" aria-hidden="true" />
                          <span>
                            {stats.newWords === 0
                              ? "0 new"
                              : `${stats.newWords} new (${stats.newPct}%)`}
                          </span>
                        </span>
                      ) : (
                        <span>{ch.word_count.toLocaleString()} words</span>
                      )}
                      {isResume && (
                        <>
                          <span>·</span>
                          <span className="m-accent-text">Resumes here</span>
                        </>
                      )}
                      {isPreloaded && (
                        <span className="m-preloaded-chip">
                          <Sparkles size={10} />
                          Preloaded
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="m-chapter-right">
                    {isDone ? (
                      <span className="m-done-badge" title="Finished">
                        <Check size={13} strokeWidth={2.4} />
                      </span>
                    ) : pct > 0 ? (
                      <span className="m-book-pct">{pct}%</span>
                    ) : null}
                    {ch.downloaded && <span className="m-offline-dot" title="Available offline" />}
                  </div>
                </button>
              );
            })}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="m-shell">
      <header className="m-lib-header">
        <div className="m-lib-header-row">
          <h1 className="m-lib-title">Library</h1>
          <div className="m-lib-actions">
            {languages.length > 1 && (
              <select
                className="m-lang-select"
                aria-label="Language"
                value={selectedLang}
                onChange={(e) => setSelectedLang(e.target.value)}
              >
                <option value="all">All ({lessons.length})</option>
                {languages.map(([code, count]) => (
                  <option key={code} value={code}>
                    {LANG_NAMES[code] || code.toUpperCase()} ({count})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="m-pill-btn m-pill-btn--glass"
              onClick={() => (syncConfig ? onSyncNow() : openSettings(true))}
              disabled={syncStatus.phase === "syncing"}
            >
              <span className="m-sync-dot" data-state={dotState} />
              {syncStatus.phase === "syncing" ? (
                <RefreshCw size={14} strokeWidth={1.7} />
              ) : isOnline ? (
                <Cloud size={14} strokeWidth={1.7} />
              ) : (
                <CloudOff size={14} strokeWidth={1.7} />
              )}
              <span>{syncLabel}</span>
            </button>
            <button
              type="button"
              className="m-icon-btn m-icon-btn--glass"
              aria-label="Settings"
              onClick={() => openSettings(false)}
            >
              <Settings2 size={18} strokeWidth={1.6} />
            </button>
          </div>
        </div>
      </header>

      <main className="m-lib-main">
        {syncStatus.error && isOnline && (
          <div className="m-status-note" data-tone="error">
            Sync error: {syncStatus.error}
          </div>
        )}

        {lessons.length > 6 && (
          <div className="m-search-wrap">
            <Search size={16} className="m-search-icon" />
            <input
              type="search"
              className="m-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search books or chapters…"
              enterKeyHint="search"
            />
            {query && (
              <button
                type="button"
                className="m-search-clear"
                aria-label="Clear search"
                onClick={() => setQuery("")}
              >
                <X size={15} />
              </button>
            )}
          </div>
        )}

        {continueLesson && (
          <button
            type="button"
            className="m-continue-card"
            onClick={() => onOpenLesson(continueLesson.uid)}
          >
            <div className="m-continue-cover">
              {resolveLessonCover(continueLesson, coversByKey) ? (
                <img
                  className="m-cover-img"
                  src={resolveLessonCover(continueLesson, coversByKey)!}
                  alt=""
                />
              ) : (
                <MobileCoverPlaceholder kind={continueLesson.kind} />
              )}
            </div>
            <div className="m-continue-body">
              <div className="m-continue-kicker">Continue reading</div>
              <div className="m-continue-title" dir="auto">{continueLesson.title}</div>
              <div className="m-continue-sub">
                {continueLesson.collection || LANG_NAMES[continueLesson.lang] || continueLesson.lang}
                {(continueLesson.preloaded_count || 0) >= 5 ? " · Preloaded" : ""}
              </div>
              <div className="m-book-foot" style={{ marginTop: 8 }}>
                <div className="m-progress-track">
                  <div
                    className="m-progress-fill"
                    style={{ width: `${lessonProgressPct(continueLesson)}%` }}
                  />
                </div>
                <span className="m-book-pct">{lessonProgressPct(continueLesson)}%</span>
              </div>
            </div>
            <ChevronRight size={18} className="m-continue-chevron" />
          </button>
        )}

        {entries.length === 0 ? (
          <div className="m-empty-card">
            <h2>{syncConfig ? (query ? "No matching books" : "No synced books yet") : "Connect your Mac library"}</h2>
            <p>
              {syncConfig
                ? query
                  ? "Try another title or clear your search."
                  : "Turn on Sync with your iPhone in Milah on your Mac, then tap Sync above."
                : "On your Mac, open Settings › Backup & sync and scan the QR code with your iPhone Camera—or paste your pairing link below."}
            </p>
            {!query && (
              <button
                type="button"
                className="m-primary-btn"
                onClick={() => (syncConfig ? onSyncNow() : openSettings(true))}
              >
                {syncConfig ? "Check for books" : "Connect to Mac"}
              </button>
            )}
          </div>
        ) : (
          <div className="m-book-grid">
            {entries.map((entry) => {
              if (entry.kind === "book") {
                const { book } = entry;
                const isAudioBook = book.chapters.some((c) =>
                  ["audio", "podcast", "song", "video"].includes((c.kind || "").toLowerCase()) || c.has_audio,
                );
                return (
                  <button
                    key={book.key}
                    type="button"
                    className="m-book-card"
                    onClick={() => setOpenBookKey(book.key)}
                  >
                    <div className="m-cover-frame">
                      {book.cover ? (
                        <img className="m-cover-img" src={book.cover} alt="" loading="lazy" decoding="async" />
                      ) : (
                        <MobileCoverPlaceholder kind={isAudioBook ? "podcast" : "book"} />
                      )}
                    </div>
                    <div className="m-book-meta">
                      <div className="m-book-title" dir="auto">{book.title}</div>
                      <div className="m-book-sub">
                        {book.chapters.length} {isAudioBook ? (book.chapters.length === 1 ? "episode" : "episodes") : (book.chapters.length === 1 ? "chapter" : "chapters")}
                        {book.preloadedCount > 0 ? (
                          <>
                            {" · "}
                            <Sparkles size={11} strokeWidth={1.5} aria-hidden="true" />
                            {" "}
                            {book.preloadedCount}
                          </>
                        ) : null}
                      </div>
                      <div className="m-book-foot">
                        <div className="m-progress-track">
                          <div className="m-progress-fill" style={{ width: `${book.progressPct}%` }} />
                        </div>
                        <span className="m-book-pct">{book.progressPct}%</span>
                      </div>
                    </div>
                  </button>
                );
              }

              const { lesson, cover } = entry;
              const pct = lessonProgressPct(lesson);
              const isPreloaded = (lesson.preloaded_count || 0) >= 5;
              return (
                <button
                  key={lesson.uid}
                  type="button"
                  className="m-book-card"
                  onClick={() => onOpenLesson(lesson.uid)}
                >
                  <div className="m-cover-frame">
                    {cover ? (
                      <img className="m-cover-img" src={cover} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <MobileCoverPlaceholder kind={lesson.kind} />
                    )}
                  </div>
                  <div className="m-book-meta">
                    <div className="m-book-title" dir="auto">{lesson.title}</div>
                    <div className="m-book-sub">
                      {lesson.collection || LANG_NAMES[lesson.lang] || lesson.lang}
                      {isPreloaded ? (
                        <>
                          {" · "}
                          <Sparkles size={11} strokeWidth={1.5} aria-hidden="true" />
                          {" Preloaded"}
                        </>
                      ) : null}
                    </div>
                    <div className="m-book-foot">
                      <div className="m-progress-track">
                        <div className="m-progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="m-book-pct">
                        {lesson.downloaded ? `${pct}%` : "Cloud"}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      <MobileSheet
        open={settingsOpen}
        title="Settings"
        onClose={() => setSettingsOpen(false)}
      >
        <MobileAppearanceControls prefs={prefs} onUpdatePrefs={onUpdatePrefs} />

        <div className="m-pref-section" style={{ marginBottom: 10 }}>
          <button
            type="button"
            className="m-disclosure-btn"
            aria-expanded={syncExpanded}
            onClick={() => setSyncExpanded((prev) => !prev)}
          >
            <div className="m-disclosure-left">
              <span className="m-sync-dot" data-state={dotState} />
              <div>
                <div className="m-toggle-title">Mac &amp; iPhone sync</div>
                <div className="m-toggle-desc">
                  {syncConfig
                    ? `${syncLabel} · ${syncStatus.persistedStorage ? "Persistent offline storage" : "Local storage"}`
                    : "Scan QR from Mac or paste pairing link"}
                </div>
              </div>
            </div>
            {syncExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          </button>

          {syncExpanded && (
            <form className="m-subpanel" onSubmit={handleConnect}>
              <div className="m-field">
                <label htmlFor="milah-pair-link">Quick pairing link (from Mac Settings)</label>
                <input
                  id="milah-pair-link"
                  className="m-input"
                  type="text"
                  value={pairInput}
                  onChange={(e) => handlePairPaste(e.target.value)}
                  placeholder="Paste https://…/#pair=…"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
              <div className="m-field">
                <label htmlFor="milah-sync-url">Or Sync URL</label>
                <input
                  id="milah-sync-url"
                  className="m-input"
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://milah-mobile.yourname.workers.dev"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
              <div className="m-field">
                <label htmlFor="milah-sync-token">Private sync token</label>
                <input
                  id="milah-sync-token"
                  className="m-input"
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste your MILAH_SYNC_TOKEN"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>

              {testMessage && (
                <div className="m-status-note" data-tone={testMessage.tone}>
                  {testMessage.text}
                </div>
              )}

              <button
                type="submit"
                className="m-primary-btn"
                style={{ width: "100%" }}
                disabled={testing}
              >
                {testing ? "Connecting…" : "Save & sync"}
              </button>
            </form>
          )}
        </div>

        <div className="m-pref-section" style={{ marginBottom: 4 }}>
          <button
            type="button"
            className="m-disclosure-btn"
            aria-expanded={guideExpanded}
            onClick={() => setGuideExpanded((prev) => !prev)}
          >
            <div className="m-disclosure-left">
              <BookOpen size={17} strokeWidth={1.7} />
              <div>
                <div className="m-toggle-title">How Milah works</div>
                <div className="m-toggle-desc">Word colors, tap lookup, audio &amp; Home Screen</div>
              </div>
            </div>
            {guideExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          </button>

          {guideExpanded && (
            <div className="m-subpanel" style={{ gap: 10, fontSize: 13.5, lineHeight: 1.5, color: "var(--m-muted)" }}>
              <div>
                <strong style={{ color: "var(--m-text)" }}>Word colors:</strong> Blue words are new, amber words are learning, and known words blend cleanly into prose.
              </div>
              <div>
                <strong style={{ color: "var(--m-text)" }}>Tap any word:</strong> See its contextual meaning from your Mac, pin it inline, or mark it Learning or Known.
              </div>
              <div>
                <strong style={{ color: "var(--m-text)" }}>Listen &amp; finish:</strong> Press Play for Lantern read-along, tap <strong style={{ color: "var(--m-text)" }}>Aa</strong> for Paper or Dark themes, and finish a chapter to sync known words back to Mac.
              </div>
              <div>
                <strong style={{ color: "var(--m-text)" }}>Install on iPhone:</strong> In Safari, tap <strong style={{ color: "var(--m-text)" }}>Share → Add to Home Screen</strong> for a full-screen offline reading app.
              </div>
            </div>
          )}
        </div>
      </MobileSheet>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_READER_PREFS,
  enqueueOutbox,
  enqueueOutboxBatch,
  getAllCovers,
  getAllInlinePins,
  getAllLessons,
  getAllTerms,
  getMeta,
  getOutbox,
  loadReaderPrefs,
  loadSyncConfig,
  pinKey,
  putInlinePins,
  putLessons,
  putTerms,
  requestPersistentStorage,
  saveReaderPrefs,
  saveSyncConfig,
  termKey,
} from "./db";
import { parsePairingHash } from "../lib/mobilePairing";
import { MobileLibrary, sortChaptersNaturally } from "./MobileLibrary";
import { MobileReader } from "./MobileReader";
import { downloadLessonContent, runBidirectionalSync } from "./syncClient";
import type {
  MobileInlinePinRecord,
  MobileLessonRecord,
  MobileTermRecord,
  PaperTheme,
  ReaderPrefs,
  ResolvedPaperTheme,
  SyncConfig,
  SyncStatusState,
} from "./types";

const THEME_COLORS: Record<ResolvedPaperTheme, string> = {
  light: "#ffffff",
  paper: "#f6f1e6",
  dark: "#000000",
};

function resolveTheme(theme: PaperTheme): ResolvedPaperTheme {
  if (theme !== "auto") return theme;
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function applyPaperTheme(theme: PaperTheme) {
  const resolved = resolveTheme(theme);
  document.documentElement.dataset.paper = resolved;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved === "dark" ? "dark" : "light";
  const color = THEME_COLORS[resolved];
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((tag) => {
      if (!tag.media) tag.content = color;
    });
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = color;
  const statusBar = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (statusBar) {
    statusBar.content = resolved === "dark" ? "black-translucent" : "default";
  }
}

export function MobileApp() {
  const [hydrated, setHydrated] = useState(false);
  const [lessons, setLessons] = useState<MobileLessonRecord[]>([]);
  const [coversByKey, setCoversByKey] = useState<Map<string, string>>(new Map());
  // Keep large vocab (~40k terms) & pin maps in stable mutable refs so word taps never clone 40k-entry Maps.
  const termsMapRef = useRef<Map<string, MobileTermRecord>>(new Map());
  const pinsMapRef = useRef<Map<string, MobileInlinePinRecord>>(new Map());
  const [remoteSyncRev, setRemoteSyncRev] = useState(0);
  const [activeUid, setActiveUid] = useState<string | null>(null);
  const [loadingLessonUid, setLoadingLessonUid] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<ReaderPrefs>(DEFAULT_READER_PREFS);
  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>({
    phase: "idle",
    pendingCount: 0,
    lastSyncedAt: null,
    error: null,
    persistedStorage: null,
  });

  const syncingRef = useRef(false);
  const syncDebounceRef = useRef<number | null>(null);
  const configRef = useRef<SyncConfig | null>(null);
  configRef.current = syncConfig;
  const activeUidRef = useRef<string | null>(null);
  activeUidRef.current = activeUid;

  const hydrateFromIndexedDb = useCallback(async () => {
    const [allLessons, allCovers, allTerms, allPins, outbox, lastSyncedAt] = await Promise.all([
      getAllLessons(),
      getAllCovers(),
      getAllTerms(),
      getAllInlinePins(),
      getOutbox(),
      getMeta<number | null>("lastSyncedAt", null),
    ]);
    termsMapRef.current = new Map(allTerms.map((t) => [t.key, t]));
    pinsMapRef.current = new Map(allPins.map((p) => [p.key, p]));
    setLessons(allLessons);
    setCoversByKey(new Map(allCovers.map((c) => [c.key, c.data])));
    setRemoteSyncRev((r) => r + 1);
    setSyncStatus((prev) => ({
      ...prev,
      pendingCount: outbox.length,
      lastSyncedAt,
    }));
  }, []);

  const triggerSync = useCallback(
    async (explicitConfig?: SyncConfig) => {
      const cfg = explicitConfig ?? configRef.current;
      if (!cfg) {
        setSyncStatus((prev) => ({ ...prev, phase: "unconfigured" }));
        return;
      }
      if (!navigator.onLine) {
        setSyncStatus((prev) => ({ ...prev, phase: "offline" }));
        return;
      }
      if (syncingRef.current) return;
      syncingRef.current = true;
      // Avoid unnecessary full-reader re-renders while actively reading; update sync indicator once finished.
      if (!activeUidRef.current) {
        setSyncStatus((prev) => ({ ...prev, phase: "syncing", error: null }));
      }
      try {
        const res = await runBidirectionalSync(cfg);
        if (res.lessonsChanged || res.coversChanged) {
          const [allLessons, allCovers] = await Promise.all([
            res.lessonsChanged ? getAllLessons() : Promise.resolve(null),
            res.coversChanged ? getAllCovers() : Promise.resolve(null),
          ]);
          if (allLessons) setLessons(allLessons);
          if (allCovers) setCoversByKey(new Map(allCovers.map((c) => [c.key, c.data])));
        }
        if (res.mergedTerms.length) {
          for (const t of res.mergedTerms) termsMapRef.current.set(t.key, t);
        }
        if (res.mergedPins.length) {
          for (const p of res.mergedPins) pinsMapRef.current.set(p.key, p);
        }
        if (res.mergedTerms.length || res.mergedPins.length) {
          setRemoteSyncRev((r) => r + 1);
        }
        setSyncStatus((prev) => ({
          ...prev,
          phase: "idle",
          error: null,
          pendingCount: res.remainingOutbox,
          lastSyncedAt: Date.now(),
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Sync failed";
        setSyncStatus((prev) => ({ ...prev, phase: "error", error: msg }));
      } finally {
        syncingRef.current = false;
      }
    },
    [],
  );

  const scheduleSync = useCallback(() => {
    if (syncDebounceRef.current !== null) window.clearTimeout(syncDebounceRef.current);
    syncDebounceRef.current = window.setTimeout(() => {
      syncDebounceRef.current = null;
      void triggerSync();
    }, 3000);
  }, [triggerSync]);

  useEffect(() => {
    let active = true;
    (async () => {
      const [loadedPrefs, storedCfg, persisted] = await Promise.all([
        loadReaderPrefs(),
        loadSyncConfig(),
        requestPersistentStorage(),
      ]);
      if (!active) return;

      // Support one-tap QR / pairing link (#pair=...) without leaking tokens to server logs
      let loadedCfg = storedCfg;
      if (typeof window !== "undefined" && window.location.hash.startsWith("#pair=")) {
        const paired = parsePairingHash(window.location.hash, window.location.origin);
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        if (paired) {
          await saveSyncConfig(paired);
          loadedCfg = paired;
        }
      }

      setPrefs(loadedPrefs);
      applyPaperTheme(loadedPrefs.theme);
      setSyncConfig(loadedCfg);
      await hydrateFromIndexedDb();
      if (!active) return;
      setSyncStatus((prev) => ({
        ...prev,
        persistedStorage: persisted,
        phase: loadedCfg ? (navigator.onLine ? "idle" : "offline") : "unconfigured",
      }));
      setHydrated(true);
      if (loadedCfg && navigator.onLine) {
        void triggerSync(loadedCfg);
      }
    })();
    return () => {
      active = false;
    };
  }, [hydrateFromIndexedDb, triggerSync]);

  useEffect(() => {
    applyPaperTheme(prefs.theme);
    if (prefs.theme !== "auto" || typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyPaperTheme("auto");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [prefs.theme]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void triggerSync();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus((prev) => ({ ...prev, phase: "offline" }));
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void triggerSync();
      }
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [triggerSync]);

  const handleSaveSyncConfig = useCallback(
    async (cfg: SyncConfig) => {
      await saveSyncConfig(cfg);
      setSyncConfig(cfg);
      configRef.current = cfg;
      await triggerSync(cfg);
    },
    [triggerSync],
  );

  const handleUpdatePrefs = useCallback((patch: Partial<ReaderPrefs>) => {
    setPrefs((prev) => {
      const next: ReaderPrefs = {
        ...prev,
        ...patch,
      };
      if (patch.wordStyle !== undefined) {
        next.highlightWords = patch.wordStyle !== "off";
      } else if (patch.highlightWords !== undefined) {
        next.wordStyle = patch.highlightWords
          ? prev.wordStyle === "off"
            ? "line"
            : prev.wordStyle
          : "off";
      }
      applyPaperTheme(next.theme);
      void saveReaderPrefs(next);
      return next;
    });
  }, []);

  const handleOpenLesson = useCallback(
    async (uid: string) => {
      const existing = lessons.find((l) => l.uid === uid);
      if (existing && !existing.downloaded) {
        if (!configRef.current || !navigator.onLine) {
          setSyncStatus((prev) => ({
            ...prev,
            error: "This chapter hasn't been downloaded for offline reading yet.",
          }));
          return;
        }
        setLoadingLessonUid(uid);
        try {
          const full = await downloadLessonContent(configRef.current, uid);
          setLessons((prev) => prev.map((l) => (l.uid === uid ? full : l)));
          setActiveUid(uid);
        } catch (err) {
          setSyncStatus((prev) => ({
            ...prev,
            error: err instanceof Error ? err.message : "Could not download chapter.",
          }));
        } finally {
          setLoadingLessonUid(null);
        }
        return;
      }
      setActiveUid(uid);
    },
    [lessons],
  );

  const handleRefreshLesson = useCallback(async (uid: string) => {
    if (!configRef.current || !navigator.onLine) return;
    try {
      const full = await downloadLessonContent(configRef.current, uid);
      setLessons((prev) => prev.map((l) => (l.uid === uid ? full : l)));
    } catch {
      // best-effort background refresh for updated timings/glosses
    }
  }, []);

  const handleSetWordStatus = useCallback(
    (
      lang: string,
      normalizedTerm: string,
      status: number,
      meta: { translation?: string; context?: string },
    ) => {
      const nowSec = Math.floor(Date.now() / 1000);
      const k = termKey(lang, normalizedTerm);
      const existing = termsMapRef.current.get(k);
      const deleted = status === 0;
      const record: MobileTermRecord = {
        key: k,
        lang,
        term: normalizedTerm,
        status: deleted ? 0 : status,
        translation: deleted ? "" : (meta.translation || existing?.translation || ""),
        note: deleted ? "" : (existing?.note || ""),
        lemma: deleted ? "" : (existing?.lemma || ""),
        context: deleted ? "" : (meta.context || existing?.context || ""),
        updated_at: nowSec,
        deleted,
      };

      // O(1) in-place update — zero 40k-entry Map cloning, zero MobileApp re-render during reading
      termsMapRef.current.set(k, record);

      // Defer IndexedDB write after paint so tap feedback hits the very next 120Hz frame
      window.setTimeout(() => {
        void (async () => {
          await putTerms([record]);
          await enqueueOutbox({
            id: `term:${k}`,
            kind: "term",
            updated_at: nowSec,
            payload: {
              lang: record.lang,
              term: record.term,
              status: record.status,
              translation: record.translation,
              note: record.note,
              lemma: record.lemma,
              context: record.context,
              updated_at: record.updated_at,
              deleted: record.deleted ? 1 : 0,
            },
          });
          scheduleSync();
        })();
      }, 0);
    },
    [scheduleSync],
  );

  const handleFinishChapter = useCallback(
    (lessonUid: string, lang: string, remainingNewKeys: string[]) => {
      const nowSec = Math.floor(Date.now() / 1000);
      const newRecords: MobileTermRecord[] = remainingNewKeys.map((term) => ({
        key: termKey(lang, term),
        lang,
        term,
        status: 4,
        translation: "",
        note: "",
        lemma: "",
        context: "",
        updated_at: nowSec,
        deleted: false,
      }));

      if (newRecords.length) {
        for (const rec of newRecords) termsMapRef.current.set(rec.key, rec);
        setRemoteSyncRev((r) => r + 1);
      }

      setLessons((prev) =>
        prev.map((l) => {
          if (l.uid !== lessonUid) return l;
          const updated: MobileLessonRecord = {
            ...l,
            completed: true,
            opened_at: Math.max(l.opened_at || 0, nowSec),
            progress_updated_at: nowSec,
          };
          void putLessons([updated]);
          return updated;
        }),
      );

      void (async () => {
        if (newRecords.length) {
          await putTerms(newRecords);
        }
        await enqueueOutboxBatch([
          ...newRecords.map((rec) => ({
            id: `term:${rec.key}`,
            kind: "term" as const,
            updated_at: nowSec,
            payload: {
              lang: rec.lang,
              term: rec.term,
              status: 4,
              translation: "",
              note: "",
              lemma: "",
              context: "",
              updated_at: nowSec,
              deleted: 0,
            },
          })),
          {
            id: `progress:${lessonUid}`,
            kind: "progress" as const,
            updated_at: nowSec,
            payload: {
              lesson_uid: lessonUid,
              page: 0,
              anchor: 0,
              completed: true,
              opened_at: nowSec,
              progress_updated_at: nowSec,
            },
          },
        ]);
        const outbox = await getOutbox();
        setSyncStatus((prev) => ({ ...prev, pendingCount: outbox.length }));
        void triggerSync();
      })();
    },
    [triggerSync],
  );

  const handleSetInlinePin = useCallback(
    (lessonUid: string, tokenS: number, word: string, translation: string | null) => {
      const nowMs = Date.now();
      const k = pinKey(lessonUid, tokenS);
      const deleted = !translation;
      const record: MobileInlinePinRecord = {
        key: k,
        lesson_uid: lessonUid,
        token_s: tokenS,
        word,
        translation: translation || "",
        updated_at: nowMs,
        deleted,
      };

      // O(1) in-place update — zero Map cloning, zero MobileApp re-render during reading
      pinsMapRef.current.set(k, record);

      window.setTimeout(() => {
        void (async () => {
          await putInlinePins([record]);
          await enqueueOutbox({
            id: `pin:${k}`,
            kind: "pin",
            updated_at: nowMs,
            payload: {
              lesson_uid: lessonUid,
              token_s: tokenS,
              word,
              translation: translation || "",
              updated_at: nowMs,
              deleted: deleted ? 1 : 0,
            },
          });
          scheduleSync();
        })();
      }, 0);
    },
    [scheduleSync],
  );

  const handleProgressChange = useCallback(
    (lessonUid: string, anchor: number, page: number, completed: boolean) => {
      const nowSec = Math.floor(Date.now() / 1000);
      setLessons((prev) =>
        prev.map((l) => {
          if (l.uid !== lessonUid) return l;
          const updated: MobileLessonRecord = {
            ...l,
            anchor,
            page,
            completed: l.completed || completed,
            opened_at: Math.max(l.opened_at || 0, nowSec),
            progress_updated_at: nowSec,
          };
          void putLessons([updated]);
          return updated;
        }),
      );

      void (async () => {
        await enqueueOutbox({
          id: `progress:${lessonUid}`,
          kind: "progress",
          updated_at: nowSec,
          payload: {
            lesson_uid: lessonUid,
            page,
            anchor,
            completed,
            opened_at: nowSec,
            progress_updated_at: nowSec,
          },
        });
        const outbox = await getOutbox();
        setSyncStatus((prev) => ({ ...prev, pendingCount: outbox.length }));
        scheduleSync();
      })();
    },
    [scheduleSync],
  );

  const activeLesson = activeUid ? lessons.find((l) => l.uid === activeUid) ?? null : null;

  const activeBookChapters = useMemo(() => {
    if (!activeLesson?.collection.trim()) return [];
    const col = activeLesson.collection.trim();
    const sibs = lessons.filter(
      (l) => l.lang === activeLesson.lang && l.collection.trim() === col,
    );
    return sibs.length > 1 ? sortChaptersNaturally(sibs) : [];
  }, [activeLesson, lessons]);

  if (!hydrated) {
    return <div className="m-shell" />;
  }

  if (loadingLessonUid) {
    return (
      <div className="m-shell m-loading-screen">
        <div className="m-loading-pill">Loading chapter…</div>
      </div>
    );
  }

  if (activeLesson && activeLesson.downloaded) {
    return (
      <MobileReader
        syncConfig={syncConfig}
        lesson={activeLesson}
        chapters={activeBookChapters}
        termsByKey={termsMapRef.current}
        pinsByKey={pinsMapRef.current}
        remoteSyncRev={remoteSyncRev}
        prefs={prefs}
        syncStatus={syncStatus}
        isOnline={isOnline}
        onBack={() => {
          setActiveUid(null);
          setRemoteSyncRev((r) => r + 1);
          void triggerSync();
        }}
        onOpenLesson={(uid) => void handleOpenLesson(uid)}
        onRefreshLesson={handleRefreshLesson}
        onUpdatePrefs={handleUpdatePrefs}
        onSetWordStatus={handleSetWordStatus}
        onFinishChapter={handleFinishChapter}
        onSetInlinePin={handleSetInlinePin}
        onProgressChange={handleProgressChange}
      />
    );
  }

  return (
    <MobileLibrary
      lessons={lessons}
      coversByKey={coversByKey}
      termsByKey={termsMapRef.current}
      prefs={prefs}
      syncConfig={syncConfig}
      syncStatus={syncStatus}
      isOnline={isOnline}
      onOpenLesson={(uid) => void handleOpenLesson(uid)}
      onSyncNow={() => void triggerSync()}
      onLessonsDownloaded={hydrateFromIndexedDb}
      onUpdatePrefs={handleUpdatePrefs}
      onSaveSyncConfig={handleSaveSyncConfig}
    />
  );
}

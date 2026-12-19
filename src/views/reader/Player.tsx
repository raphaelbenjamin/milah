import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Dock } from "open-glass-ui";
import { RotateCcw, RotateCw } from "lucide-react";
import { phraseTiming } from "./phrase";
import { lastLE, playbackTiming } from "./playbackTiming";
export { lastLE } from "./playbackTiming";
import {
  alignLessonFingerprint,
  buildAlignChunks,
  computeChunkClipHint,
  decodeAlignedChunks,
  encodeAlignedChunks,
  findActiveChunk,
  pickNextAlignChunk,
  type AlignChunk,
  type ChunkAnchor,
} from "./audioAlignChunks";
import { Icon } from "../../components/Icon";
import { Switch } from "../../components/ui";
import { api, errorText, isNoModel, isTauri } from "../../lib/api";
import { confirmAsk } from "../../lib/dialogs";
import { t } from "../../lib/i18n";
import { ReaderClips, ReaderPosition } from "./playbackSession";
import { NativeReaderAudio } from "./NativeReaderAudio";
import { isIOS, isWindows } from "../../lib/platform";
import { naturalVoiceSpeaks, stopPronunciation } from "../../lib/pronounce";
import { playbackRates } from "../../lib/reading";
import { formatDuration, useApp } from "../../lib/store";
import { RUN_ON_WORDS, longestRun, type PageRange } from "../../lib/tokenize";
import { loadVoices, speak, ttsAvailable, voicesFor, type SpeakHandle } from "../../lib/tts";
import type { Lesson, Resynced, Token, VoicedLesson } from "../../lib/types";

export interface PlayerHandle {
  phraseTime(a: number, b: number, full?: boolean): { start: number; end: number } | null;
  replayPhrase(start: number, end: number): void;
  toggleShadowLoop(start: number, end: number): boolean;
  stopShadowLoop(): void;
  toggle(): void;
  playFrom(tokenIndex: number): void;
  pause(): void;
  stop(): void;
  isPlaying(): boolean;
  /** avance ou recule dans l'audio ou la vidéo (secondes) */
  skip(secs: number): void;
  /** oublie la position mémorisée (leçon terminée : la prochaine lecture repart du début) */
  forget(): Promise<void>;
  /** repart du tout début et lit (playlist d'une seule leçon, en boucle) */
  restart(): void;
}

export interface PlaybackState {
  playing: boolean;
  time: number;
  duration: number;
}

interface Props {
  lesson: Lesson;
  tokens: Token[];
  pages: PageRange[];
  page: number;
  paged: boolean;
  onPage(p: number): void;
  onCursor(i: number): void;
  onSeek?(): void;
  onAudioBusy?(busy: boolean): void;
  settingsHost: HTMLDivElement | null;
  pageControls?: ReactNode;
  followPill?: ReactNode;
  /** emplacement (dans la scène vidéo) où afficher l'image */
  videoHost?: HTMLElement | null;
  /** vidéo fermée par l'apprenant : une image à part (son séparé) s'arrête, le son continue */
  videoOff?: boolean;
  onState?(s: PlaybackState): void;
  /** nouveaux horodatages après un recalage de la lanterne */
  /** lanterne recalée ; `text` : le texte a été reponctué */
  onResynced?(r: Resynced): void;
  /** audio créé par la voix naturelle pour une leçon de texte */
  onVoiced?(v: VoicedLesson): void;
  /** la lecture démarre d'elle-même à l'ouverture (playlist qui s'enchaîne) */
  autoplay?: boolean;
  /** la leçon a été écoutée jusqu'au bout */
  onFinished?(): void;
}

/** Identifiant du modèle de voix naturelle (Réglages › Voix). */
const VOICE_MODEL = "supertonic-3";

/**
 * « Créer l'audio » : la voix naturelle lit toute la leçon, la lanterne suit.
 * Sans voix installée, le premier clic lance son téléchargement.
 */
function MakeAudio({ lesson, again, onVoiced }: { lesson: Lesson; again?: boolean; onVoiced?(v: VoicedLesson): void }) {
  const ready = useApp((s) => s.models.some((m) => m.kind === "tts" && m.installed));
  const dl = useApp((s) => s.downloads[VOICE_MODEL]);
  const [busy, setBusy] = useState<{ stage: string; pct: number } | null>(null);
  const toast = useApp((s) => s.toast);

  const start = async () => {
    if (!isTauri) {
      toast(t("La voix naturelle fonctionne dans l'application Mac.", "The natural voice works in the Mac app."), "error");
      return;
    }
    if (!ready) {
      toast(t("La voix naturelle se télécharge (149 Mo). Vous pourrez ensuite créer l'audio d'un clic.", "The natural voice is downloading (149 MB). Then you can create the audio in one click."), "light");
      void useApp.getState().download(VOICE_MODEL);
      return;
    }
    if (
      again &&
      !(await confirmAsk(
        t("Recréer l'audio de cette leçon avec la voix choisie dans les Réglages ?", "Recreate the audio for this lesson with the voice chosen in Settings?"),
        t("Recréer l'audio", "Recreate the audio"),
        t("Recréer", "Recreate"),
      ))
    )
      return;
    setBusy({ stage: "voice", pct: 0 });
    try {
      const v = await api().lessonVoice(lesson.id, (e) =>
        setBusy((b) => (e.type === "stage" ? { stage: e.stage, pct: b?.pct ?? 0 } : { stage: b?.stage ?? "voice", pct: e.value })),
      );
      onVoiced?.(v);
      useApp.getState().bumpLibrary();
      toast(t("L'audio est prêt : la lanterne suit la voix", "The audio is ready: the lantern follows the voice"), "light");
    } catch (e) {
      const msg = errorText(e);
      if (msg !== "annulé") toast(msg, "error");
    } finally {
      setBusy(null);
    }
  };

  if (busy) {
    return (
      <span className="player-voice busy num" role="status">
        <span className="dot busy" /> {busy.stage === "align" ? t("Calage de la lanterne", "Aligning the lantern") : t("Création de l'audio", "Creating the audio")}{" "}
        {t(`${Math.round(busy.pct)} %`, `${Math.round(busy.pct)}%`)}
        <button
          className="icon-btn"
          onClick={() => void api().lessonVoiceCancel(lesson.id)}
          aria-label={t("Annuler la création de l'audio", "Cancel creating the audio")}
          title={t("Annuler", "Cancel")}
        >
          <Icon name="close" size={12} />
        </button>
      </span>
    );
  }
  if (dl && !dl.error) {
    return (
      <span className="player-voice busy num" role="status">
        <span className="dot busy" /> {t("Voix naturelle", "Natural voice")} {t(`${Math.round((dl.received / Math.max(1, dl.total)) * 100)} %`, `${Math.round((dl.received / Math.max(1, dl.total)) * 100)}%`)}
      </span>
    );
  }
  return again ? (
    <button
      className="icon-btn player-voice"
      onClick={start}
      aria-label={t("Recréer l'audio", "Recreate the audio")}
      title={t("Recréer l'audio avec la voix choisie dans les Réglages", "Recreate the audio with the voice chosen in Settings")}
    >
      <Icon name="wave" size={16} />
    </button>
  ) : (
    <button
      className="btn sm soft player-voice"
      onClick={start}
      title={t("La voix naturelle lit toute la leçon, calculée sur votre Mac ; la lanterne suit chaque mot", "The natural voice reads the whole lesson, computed on your Mac; the lantern follows every word")}
    >
      <Icon name="wave" size={14} /> <span className="voice-label">{t("Créer l'audio", "Create audio")}</span>
    </button>
  );
}

/**
 * Avance de la lanterne sur le son : elle part un peu avant le mot pour y
 * arriver au moment où il commence (son déplacement dure environ 60 ms).
 */
const LANTERN_LEAD = 0.06;
const RESUME_REWIND = 0.2;

export const Player = forwardRef<PlayerHandle, Props>(function Player({ lesson, tokens, pages, page, paged, onPage, onCursor, onSeek, onAudioBusy, settingsHost, pageControls, followPill, videoHost, videoOff, onState, onResynced, onVoiced, autoplay, onFinished }, ref) {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const hasMedia = !!lesson.media_path;
  const canSpeak = !hasMedia && settings.reader_read_aloud === "1" && ttsAvailable();
  const lanternLead = lesson.lang === "zh" ? 0 : LANTERN_LEAD;
  const videoPath = lesson.video_path;
  // une seule source (vidéo locale avec son) ou deux (image + son téléchargés séparément)
  const single = !!videoPath && videoPath === lesson.media_path;
  const dual = !!videoPath && !single;

  const audioRef = useRef<HTMLAudioElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [clips] = useState(() => new ReaderClips());
  const playStartSeconds = useRef(0);
  const pauseRewindTimer = useRef(0);
  const [shadowLooping, setShadowLooping] = useState(false);
  const clearShadowLoop = useCallback(() => {
    clips.clear();
    setShadowLooping(false);
  }, [clips]);
  const nativeRef = useRef<NativeReaderAudio | null>(null);
  const master = () => nativeRef.current ?? (single ? videoRef.current : audioRef.current);
  // image seule et fermée : elle ne suit plus le son (une vidéo qui porte le son, elle, continue)
  const idle = dual && !!videoOff;
  const idleRef = useRef(idle);
  idleRef.current = idle;
  useEffect(() => {
    const v = videoRef.current;
    const a = master();
    if (!dual || !v) return;
    if (idle) v.pause();
    else if (a) {
      // rouverte : l'image rejoint le son là où il en est
      if (v.readyState >= 1) v.currentTime = a.currentTime;
      if (!a.paused) void v.play().catch(() => {});
    }
  }, [idle, dual]);

  const [transport, setTransport] = useState<"paused" | "starting" | "playing" | "buffering">("paused");
  const transportSeq = useRef(0);
  const playing = transport !== "paused";
  const setPlaying = useCallback((next: boolean) => setTransport(next ? "playing" : "paused"), []);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [voiceName, setVoiceName] = useState<string>("");
  const [ttsPos, setTtsPos] = useState(0);
  const speakRef = useRef<SpeakHandle | null>(null);
  const nextSpeech = useRef(0);
  const cursorRef = useRef(-1);
  const pageRef = useRef(page);
  pageRef.current = page;
  // pages du moment : elles se recomposent (fenêtre, police) pendant que la voix lit
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  // la page tourne avec la lecture (réglage auto_turn) ; sinon elle reste où l'on lit
  const follow = settings.auto_turn !== "0";
  const followRef = useRef(follow);
  followRef.current = follow;
  // début de la page affichée quand la lecture s'est arrêtée : la page n'a pas
  // bougé depuis, la lecture reprend là où elle en était, même sur une autre page
  const pausedOn = useRef<number | null>(null);
  const listenSecs = useRef(0);
  // lu une seule fois, à l'ouverture de la leçon
  const autoplayRef = useRef(!!autoplay);
  const finishedRef = useRef(onFinished);
  finishedRef.current = onFinished;

  // ---------- mémoire de la position, à la seconde près ----------
  // La seconde atteinte est écrite au plus une fois par seconde pendant
  // l'écoute, puis à chaque pause, saut ou sortie : fermer Milah n'en
  // perd au pire qu'une seconde.
  const [position] = useState(() => new ReaderPosition(lesson.position || 0));
  const savedDuration = useRef(lesson.duration || 0);
  // voix du système : mot où la lecture s'était arrêtée
  const resumeRef = useRef(hasMedia ? -1 : lesson.anchor || -1);
  const remember = useCallback(
    (t: number, force = false) => {
      if (hasMedia) position.remember(t, force, value => api().lessonUpdate(lesson.id, { position: value }));
    },
    [hasMedia, lesson.id, position],
  );
  useEffect(() => {
    const flush = () => remember(position.current, true);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [remember, position]);

  // ---------- recalage de la lanterne (Whisper), ponctuation oubliée ----------
  const offsetKey = `lantern_offset_${lesson.id}`;
  const parsedOffset = Number(settings[offsetKey] ?? "0");
  const lanternOffset = Number.isFinite(parsedOffset) ? Math.max(-10, Math.min(10, parsedOffset)) : 0;
  const [alignScope, setAlignScope] = useState<"page" | "next2" | "next5" | "lesson">("page");
  const [pageSync, setPageSync] = useState<{ stage: string; progress?: number; stopping?: boolean } | null>(null);
  const pageSyncActive = useRef(false);
  const pageSyncKey = `lantern-pages:${lesson.id}`;
  const fullResyncKey = `lantern-resync:${lesson.id}`;
  const chunkSyncKey = `lantern-chunk:${lesson.id}`;
  const fullResyncActive = useRef(false);
  const autoAlignKey = `align_auto_${lesson.id}`;
  const chunkLedgerKey = `align_chunks_${lesson.id}`;
  const autoAlign = !isIOS && hasMedia && settings[autoAlignKey] === "1";
  const [autoChunkSync, setAutoChunkSync] = useState<{ index: number; total: number; stage: string; progress?: number } | null>(null);
  const [alignedCount, setAlignedCount] = useState(0);
  const [autoPumpTick, setAutoPumpTick] = useState(0);
  const inFlightChunkRef = useRef<{ index: number; done: Promise<void>; cancelling: boolean } | null>(null);
  const alignmentSession = useRef(0);
  const stopRequested = useRef(false);
  const cancelChunk = useCallback(async () => {
    const job = inFlightChunkRef.current;
    if (!job) return;
    if (!job.cancelling) {
      job.cancelling = true;
      await api().modelCancel(chunkSyncKey).catch(() => {});
    }
    await job.done;
  }, [chunkSyncKey]);
  const alignedChunksRef = useRef<Set<number>>(new Set());
  const failedChunksRef = useRef<Set<number>>(new Set());
  const chunkAnchorsRef = useRef<Map<number, ChunkAnchor>>(new Map());
  const chunkLayoutRef = useRef<{ key: string; chunks: AlignChunk[] }>({ key: "", chunks: [] });
  useEffect(() => () => {
    alignmentSession.current++;
    if (pageSyncActive.current) void api().modelCancel(pageSyncKey).catch(() => {});
    if (fullResyncActive.current) void api().modelCancel(fullResyncKey).catch(() => {});
    void cancelChunk();
    if (!isIOS) void api().lessonAlignRelease().catch(() => {});
  }, [pageSyncKey, fullResyncKey, cancelChunk]);
  const maxAhead = Math.max(0, Math.min(20, pages.length - page - 1));
  const effectiveScope = !isIOS && !!lesson.timings
    ? (alignScope === "next5" && maxAhead < 3 ? (maxAhead >= 1 ? "next2" : "page")
      : alignScope === "next2" && maxAhead < 1 ? "page" : alignScope)
    : "lesson";
  const ahead = effectiveScope === "next5" ? Math.min(maxAhead, 5) : effectiveScope === "next2" ? Math.min(maxAhead, 2) : 0;
  const endPage = page + ahead;
  const pageSyncStart = tokens[pages[page]?.start]?.s;
  const pageSyncEnd = tokens[(pages[endPage]?.end ?? 0) - 1]?.e;
  const syncPages = async () => {
    if (pageSyncActive.current || fullResyncActive.current || pageSyncStart == null || pageSyncEnd == null) return;
    const session = alignmentSession.current;
    stopRequested.current = false;
    pageSyncActive.current = true;
    setPageSync({ stage: "decode" });
    const app = useApp.getState();
    try {
      await cancelChunk();
      if (stopRequested.current || alignmentSession.current !== session) return;
      const result = await api().lessonResyncPages(lesson.id, pageSyncStart, pageSyncEnd, (event) => {
        setPageSync((s) => s?.stopping ? s : event.type === "stage"
          ? { stage: event.stage, progress: event.stage === "transcribe" ? 0 : undefined }
          : { stage: "transcribe", progress: event.value });
      });
      if (result && session === alignmentSession.current && lesson.id === useApp.getState().lessonId) {
        onResynced?.(result);
        app.toast(
          ahead === 0
            ? t(`Page ${page + 1} recalée.`, `Page ${page + 1} realigned.`)
            : t(`Pages ${page + 1}–${endPage + 1} recalées.`, `Pages ${page + 1}–${endPage + 1} realigned.`),
          "light",
        );
      }
    } catch (e) {
      const msg = errorText(e);
      if (msg !== "annulé") {
        app.toast(msg, "error");
        if (isNoModel(e)) app.openSettings("ai");
      }
    } finally {
      pageSyncActive.current = false;
      setPageSync(null);
    }
  };
  const stopPageSync = () => {
    stopRequested.current = true;
    setPageSync((job) => job && { ...job, stopping: true });
    void api().modelCancel(pageSyncKey).catch((error) => useApp.getState().toast(errorText(error), "error"));
  };
  const changeOffset = (value: number) => {
    void setSetting(offsetKey, value.toFixed(1)).catch((error) => useApp.getState().toast(errorText(error), "error"));
  };
  const [resync, setResync] = useState<{ stage: string; progress?: number; stopping?: boolean } | null>(null);
  // transcription d'avant la reprise de la ponctuation : de longs passages sans un point
  // (proposé seulement quand c'est flagrant, et une fois : Whisper n'a peut-être rien à prêter)
  const [punctTried, setPunctTried] = useState(false);
  const runOn = useMemo(() => hasMedia && longestRun(tokens) > RUN_ON_WORDS * 2, [hasMedia, tokens]);
  const punctuate = lesson.lang !== "zh" && runOn && !punctTried;
  const recaler = async () => {
    if (fullResyncActive.current || pageSyncActive.current) return;
    const session = alignmentSession.current;
    stopRequested.current = false;
    fullResyncActive.current = true;
    setResync({ stage: "decode" });
    try {
      await cancelChunk();
      if (stopRequested.current || alignmentSession.current !== session) return;
      const r = await api().lessonResync(lesson.id, (e) => {
        setResync((s) => s?.stopping ? s : e.type === "stage"
          ? { stage: e.stage, progress: e.stage === "transcribe" ? 0 : undefined }
          : { stage: "transcribe", progress: e.value });
      });
      if (session !== alignmentSession.current || useApp.getState().lessonId !== lesson.id) return;
      onResynced?.(r);
      if (lanternOffset) changeOffset(0);
      if (autoAlign) void setSetting(autoAlignKey, "0").catch(() => {});
      void setSetting(chunkLedgerKey, "").catch(() => {});
      alignedChunksRef.current.clear();
      failedChunksRef.current.clear();
      chunkAnchorsRef.current.clear();
      setAlignedCount(0);
      setPunctTried(true);
      useApp
        .getState()
        .toast(
          r.text
            ? t("Le texte a retrouvé ses points et ses phrases, et la lanterne suit la voix", "The text has its full stops and sentences back, and the lantern follows the voice")
            : t("Minutage de la lanterne mis à jour pour toute la leçon.", "Lantern timings updated for the whole lesson."),
          "light",
        );
    } catch (e) {
      const msg = errorText(e);
      if (msg !== "annulé") {
        useApp.getState().toast(msg, "error");
        if (isNoModel(e)) useApp.getState().openSettings("ai");
      }
    } finally {
      fullResyncActive.current = false;
      setResync(null);
    }
  };
  const stopFullResync = () => {
    stopRequested.current = true;
    setResync((job) => job && { ...job, stopping: true });
    void api().modelCancel(fullResyncKey).catch((error) => useApp.getState().toast(errorText(error), "error"));
  };
  const alignBusy = !!pageSync || !!resync || !!autoChunkSync;
  useEffect(() => {
    onAudioBusy?.(alignBusy);
    return () => onAudioBusy?.(false);
  }, [alignBusy, onAudioBusy]);

  const rateKey = hasMedia ? "media_rate" : "tts_rate";
  const rates = playbackRates(hasMedia);
  const savedRate = settings[rateKey];
  const rate = hasMedia && !rates.includes(savedRate) ? 1 : parseFloat(savedRate ?? "0.95") || 1;

  useEffect(() => {
    onState?.({ playing, time: position.current, duration });
  }, [playing, duration, onState, position]);

  // ---------- horodatages ----------
  const timing = useMemo(() => playbackTiming(lesson.timings, lesson.lang, tokens),
    [lesson.timings, lesson.lang, tokens]);

  // ---------- automatic chunk lookahead ("Minecraft chunks", opt-in per lesson) ----------
  const alignChunks = useMemo(() => {
    if (isIOS || !hasMedia || !timing?.raw.length) return [];
    const layoutKey = `${lesson.id}:${lesson.text.length}:${tokens.length}`;
    if (chunkLayoutRef.current.key === layoutKey && chunkLayoutRef.current.chunks.length > 0) {
      return chunkLayoutRef.current.chunks;
    }
    const built = buildAlignChunks(tokens, timing.raw, 22);
    chunkLayoutRef.current = { key: layoutKey, chunks: built };
    return built;
  }, [hasMedia, lesson.id, lesson.text.length, tokens, timing]);

  const chunkFingerprint = useMemo(
    () => alignLessonFingerprint(lesson.text.length, alignChunks.length),
    [lesson.text.length, alignChunks.length],
  );

  useEffect(() => {
    const saved = useApp.getState().settings[chunkLedgerKey];
    const hydrated = decodeAlignedChunks(saved, chunkFingerprint);
    alignedChunksRef.current = hydrated;
    failedChunksRef.current = new Set();
    chunkAnchorsRef.current = new Map();
    setAlignedCount(hydrated.size);
  }, [chunkLedgerKey, chunkFingerprint]);

  const activeChunkIdx = useMemo(
    () => (alignChunks.length ? findActiveChunk(alignChunks, time, cursorRef.current) : -1),
    [alignChunks, time],
  );

  const toggleAutoAlign = useCallback(
    (on: boolean) => {
      void setSetting(autoAlignKey, on ? "1" : "0").catch((error) => useApp.getState().toast(errorText(error), "error"));
      if (!on) {
        void cancelChunk();
        void api().lessonAlignRelease().catch(() => {});
        setAutoChunkSync(null);
      } else {
        failedChunksRef.current.clear();
        setAutoPumpTick((n) => n + 1);
      }
    },
    [autoAlignKey, cancelChunk, setSetting],
  );

  useEffect(() => {
    if (!autoAlign || !alignChunks.length || activeChunkIdx < 0) return;
    if (pageSyncActive.current || fullResyncActive.current) return;

    // Preempt stale lookahead immediately when the learner scrubs/jumps to another region.
    const inFlight = inFlightChunkRef.current;
    if (inFlight) {
      if (inFlight.index < activeChunkIdx || inFlight.index > activeChunkIdx + 2) {
        void cancelChunk();
      }
      return;
    }

    const next = pickNextAlignChunk(alignChunks, activeChunkIdx, alignedChunksRef.current, failedChunksRef.current, 2);
    if (!next) return;

    const session = alignmentSession.current;
    const job = { index: next.index, done: Promise.resolve(), cancelling: false };
    inFlightChunkRef.current = job;
    setAutoChunkSync({ index: next.index, total: alignChunks.length, stage: "decode" });
    const clipHint = computeChunkClipHint(alignChunks, next.index, chunkAnchorsRef.current, duration || undefined);
    const activeLessonId = lesson.id;

    job.done = (async () => {
      try {
        const result = await api().lessonAlignChunk(
          activeLessonId,
          next.startChar,
          next.endChar,
          clipHint ? clipHint[0] : null,
          clipHint ? clipHint[1] : null,
          (event) => {
            if (session !== alignmentSession.current || inFlightChunkRef.current !== job || job.cancelling) return;
            setAutoChunkSync((cur) => {
              if (!cur || cur.index !== next.index) return cur;
              return event.type === "stage"
                ? { ...cur, stage: event.stage, progress: event.stage === "transcribe" ? 0 : undefined }
                : { ...cur, stage: "transcribe", progress: event.value };
            });
          },
        );
        if (result && session === alignmentSession.current && useApp.getState().lessonId === activeLessonId) {
          alignedChunksRef.current.add(next.index);
          chunkAnchorsRef.current.set(next.index, {
            alignedStart: result.aligned_start,
            alignedEnd: result.aligned_end,
            driftSec: result.aligned_end - next.approxEndSec,
          });
          setAlignedCount(alignedChunksRef.current.size);
          void setSetting(chunkLedgerKey, encodeAlignedChunks(chunkFingerprint, alignedChunksRef.current)).catch(() => {});
          onResynced?.({ timings: result.timings, timing_v: result.timing_v, text: null });
        }
      } catch (e) {
        if (session !== alignmentSession.current || job.cancelling) return;
        const msg = errorText(e);
        if (isNoModel(e)) {
          void setSetting(autoAlignKey, "0").catch(() => {});
          useApp.getState().toast(msg, "error");
          useApp.getState().openSettings("ai");
        } else if (msg !== "annulé") {
          failedChunksRef.current.add(next.index);
        }
      } finally {
        if (inFlightChunkRef.current === job) {
          inFlightChunkRef.current = null;
        }
        setAutoChunkSync(null);
        setAutoPumpTick((n) => n + 1);
      }
    })();
  }, [autoAlign, alignChunks, activeChunkIdx, autoPumpTick, pageSync, resync, cancelChunk, chunkLedgerKey, chunkFingerprint, autoAlignKey, duration, lesson.id, onResynced, setSetting]);

  const pageOf = useCallback((i: number) => {
    const p = pagesRef.current.findIndex((r) => i >= r.start && i < r.end);
    return p === -1 ? pageRef.current : p;
  }, []);

  const setCursor = useCallback(
    (i: number) => {
      if (i === cursorRef.current) return;
      cursorRef.current = i;
      onCursor(i);
      if (i >= 0 && followRef.current) {
        const p = pageOf(i);
        if (p !== pageRef.current) onPage(p);
      }
    },
    [onCursor, onPage, pageOf],
  );

  const trackRef = useRef<HTMLDivElement>(null);
  const displayedSecond = useRef(0);
  const updateMediaTime = useCallback((media: HTMLMediaElement | NativeReaderAudio, exact = false) => {
    const seconds = media.currentTime;
    const fraction = Number.isFinite(media.duration) && media.duration > 0 ? seconds / media.duration : 0;
    const percent = `${(Math.min(1, Math.max(0, fraction)) * 100).toFixed(2)}%`;
    const style = trackRef.current?.style;
    if (style && style.getPropertyValue("--playback-progress") !== percent) {
      style.setProperty("--playback-progress", percent);
    }
    const second = Math.round(seconds);
    if (exact || second !== displayedSecond.current) {
      displayedSecond.current = second;
      setTime(seconds);
    }
  }, []);

  const resumeClip = useCallback((start: number) => {
    const m = master();
    if (!m || !clips.looping) return;
    m.currentTime = start;
    if (dual && videoRef.current) videoRef.current.currentTime = start;
    if (nativeRef.current) setPlaying(true);
    void m.play().catch(() => {
      if (master() === m && m.paused) clearShadowLoop();
    });
    if (dual && !idleRef.current) void videoRef.current?.play().catch(() => {});
  }, [clips, single, dual, clearShadowLoop]);

  const finishMedia = useCallback((media: HTMLMediaElement | NativeReaderAudio) => {
    setPlaying(false);
    if (dual) videoRef.current?.pause();
    updateMediaTime(media, true);
    if (clips.reached(Infinity, resumeClip)) return;
    remember(0, true);
    finishedRef.current?.();
  }, [clips, dual, remember, resumeClip, updateMediaTime]);

  // ---------- boucle de synchronisation (texte et image) ----------
  useEffect(() => {
    if (!hasMedia || !playing) return;
    let raf = 0;
    let nextPoll = 0;
    const sync = (now: number) => {
      const el = master();
      if (el && !el.paused) {
        // Interpolate every display frame, sample the engine at most ~30 Hz.
        if (nativeRef.current && now >= nextPoll) {
          nativeRef.current.poll();
          nextPoll = now + 32;
        }
        const t = el.currentTime;
        if (clips.reached(t, resumeClip)) {
          el.pause();
          if (dual) videoRef.current?.pause();
        }
        updateMediaTime(el);
        remember(t);
        if (timing) setCursor(timing.at(t, lanternLead, lanternOffset));
        // l'image suit le son : petite correction de vitesse, ou saut si l'écart est grand
        const v = videoRef.current;
        if (!el.paused && dual && v && !v.ended && !idleRef.current && v.readyState >= 2) {
          const d = v.currentTime - t;
          if (Math.abs(d) > 0.35) {
            v.currentTime = t;
            v.playbackRate = rate;
          } else if (Math.abs(d) > 0.06) {
            v.playbackRate = rate * (d > 0 ? 0.96 : 1.04);
          } else if (v.playbackRate !== rate) {
            v.playbackRate = rate;
          }
          if (v.paused) void v.play().catch(() => {});
        }
      }
    };
    const tick = (now: number) => {
      sync(now);
      raf = requestAnimationFrame(tick);
    };
    // WKWebView suspends animation frames for a hidden window. Keep end,
    // loop and position handling alive without running two clocks at once.
    let background = 0;
    const visibility = () => {
      cancelAnimationFrame(raf);
      window.clearInterval(background);
      if (document.hidden) background = window.setInterval(() => sync(performance.now()), 100);
      else raf = requestAnimationFrame(tick);
    };
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.clearInterval(background);
      cancelAnimationFrame(raf);
    };
  }, [hasMedia, playing, timing, setCursor, single, dual, rate, remember, lanternOffset, lanternLead, updateMediaTime, clips, resumeClip]);

  useEffect(() => {
    if (!hasMedia) return;
    if (!timing) setCursor(-1);
    else if (!playing) setCursor(timing.at(time, lanternLead, lanternOffset));
  }, [hasMedia, timing, playing, time, lanternOffset, lanternLead, setCursor]);

  // temps d'écoute
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      listenSecs.current += 1;
      if (listenSecs.current >= 30) {
        void api().activityAdd(lesson.lang, 0, listenSecs.current);
        listenSecs.current = 0;
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [playing, lesson.lang]);

  useEffect(
    () => () => {
      if (listenSecs.current > 0) void api().activityAdd(lesson.lang, 0, listenSecs.current);
      window.clearTimeout(nextSpeech.current);
      clips.clear();
      speakRef.current?.stop();
    },
    [lesson.lang],
  );

  // ---------- voix ----------
  useEffect(() => {
    if (!canSpeak) return;
    loadVoices().then(() => {
      const vs = voicesFor(lesson.lang);
      const chosen = vs.find((v) => v.voiceURI === settings[`voice_${lesson.lang}`]) ?? vs[0];
      setVoiceName(chosen ? chosen.name : "");
    });
  }, [canSpeak, lesson.lang, settings]);

  const speakFrom = useCallback(
    (start: number) => {
      if (!canSpeak) return false;
      window.clearTimeout(nextSpeech.current);
      clips.clear();
      speakRef.current?.stop();
      // le mot touché se tait : la leçon reprend la parole
      stopPronunciation();
      const p = pageOf(start);
      const range = pagesRef.current[p];
      if (!range) return false;
      let a = Math.max(0, start);
      while (a < range.end && !tokens[a]?.w) a++;
      if (a >= range.end) return false;
      const base = tokens[a].s;
      const text = lesson.text.slice(base, tokens[range.end - 1].e);
      const words = tokens.slice(a, range.end).map((t, i) => ({ t, i: a + i })).filter(x => x.t.w);
      setPlaying(true);
      setCursor(a);
      speakRef.current = speak(text, {
        lang: lesson.lang,
        voiceURI: settings[`voice_${lesson.lang}`],
        rate,
        onWord(ci) {
          const abs = base + ci;
          const k = lastLE(words.length, (j) => words[j].t.s, abs);
          if (k >= 0) {
            setCursor(words[k].i);
            setTtsPos((words[k].i - range.start) / Math.max(1, range.end - range.start));
          }
        },
        onEnd(completed) {
          speakRef.current = null;
          // la suite : le premier mot après la page lue, dans les pages du moment
          // (la page affichée ne la suit que si elle tourne avec la lecture)
          const next = range.end;
          if (completed && next < tokens.length) {
            nextSpeech.current = window.setTimeout(() => {
              if (followRef.current) onPage(pageOf(next));
              if (speakFromRef.current(next)) return;
              setPlaying(false);
              setCursor(-1);
              finishedRef.current?.();
            }, 650);
          } else {
            setPlaying(false);
            if (completed) {
              setCursor(-1);
              finishedRef.current?.();
            }
          }
        },
      });
      return true;
    },
    [canSpeak, lesson, tokens, rate, settings, onPage, pageOf, setCursor],
  );
  const speakFromRef = useRef(speakFrom);
  speakFromRef.current = speakFrom;

  useLayoutEffect(() => {
    if (hasMedia || canSpeak) return;
    window.clearTimeout(nextSpeech.current);
    speakRef.current?.stop();
    setPlaying(false);
    setCursor(-1);
    setTtsPos(0);
  }, [hasMedia, canSpeak, setCursor]);

  // ---------- commandes ----------
  const toggleRef = useRef<() => void>(() => {});
  const seekTo = useCallback(
    (t: number) => {
      const m = master();
      if (!m) return;
      window.clearTimeout(pauseRewindTimer.current);
      clearShadowLoop();
      position.resume();
      if (!Number.isFinite(t)) return;
      m.currentTime = Math.max(0, Number.isFinite(m.duration) && m.duration > 0 ? Math.min(t, m.duration) : t);
      if (dual && videoRef.current) videoRef.current.currentTime = m.currentTime;
      updateMediaTime(m, true);
      if (timing) setCursor(timing.at(m.currentTime, lanternLead, lanternOffset));
      remember(m.currentTime, true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dual, single, remember, updateMediaTime, timing, setCursor, lanternLead, lanternOffset],
  );

  const seekToToken = useCallback(
    (i: number) => {
      // aucun mot minuté (chanson sans paroles minutées) : rien où sauter
      if (!timing || !timing.raw.length) return;
      const idx = timing.seekIndex(i);
      seekTo(timing.raw[idx][2] + lanternOffset - Math.min(0.05, lanternLead));
    },
    [timing, seekTo, lanternOffset, lanternLead],
  );

  const playMedia = (userInitiated = false) => {
    const m = master();
    if (!m) return;
    autoplayRef.current = false;
    window.clearTimeout(pauseRewindTimer.current);
    pauseRewindTimer.current = 0;
    position.resume();
    playStartSeconds.current = m.currentTime;
    const seq = ++transportSeq.current;
    stopPronunciation();
    setTransport(nativeRef.current ? "playing" : "starting");
    void m.play().then(
      () => {
        if (seq !== transportSeq.current || master() !== m) return;
        setTransport(m.paused ? "paused" : "playing");
      },
      (error: unknown) => {
        if (seq !== transportSeq.current || master() !== m) return;
        setTransport("paused");
        if (!userInitiated || (error instanceof DOMException && error.name === "AbortError")) return;
        const code = m.error?.code;
        const message = code === 3 || code === 4
          ? t("Le fichier audio est illisible ou introuvable.", "The audio file is unreadable or missing.")
          : t("Impossible de démarrer la lecture audio.", "Couldn't start audio playback.");
        useApp.getState().toast(message, "error");
      },
    );
    if (dual && !idleRef.current) void videoRef.current?.play().catch(() => {});
  };
  const pauseMedia = () => {
    autoplayRef.current = false;
    clearShadowLoop();
    window.clearTimeout(pauseRewindTimer.current);
    pauseRewindTimer.current = 0;
    transportSeq.current++;
    const m = master();
    const playedForMs = ((m?.currentTime ?? 0) - playStartSeconds.current) * 1000;
    const wasPlaying = !!(m && !m.paused && !m.ended);
    if (wasPlaying) {
      markPause();
    }
    m?.pause();
    if (m) {
      // Publish the last rendered sample synchronously with pause so highlighting
      // freezes on the exact current word without waiting for async pause events.
      updateMediaTime(m, true);
    }
    setTransport("paused");
    if (dual) videoRef.current?.pause();
    // Optional study preference. Normal resume never seeks.
    const rewindOnResume = useApp.getState().settings.reader_resume_rewind === "1";
    if (wasPlaying && rewindOnResume && playedForMs >= 400 && m) {
      const expectedAt = m.currentTime;
      pauseRewindTimer.current = window.setTimeout(() => {
        pauseRewindTimer.current = 0;
        const cur = master();
        if (!cur || !cur.paused || cur.ended || Math.abs(cur.currentTime - expectedAt) > 0.05) return;
        const targetTime = Math.max(0, cur.currentTime - RESUME_REWIND);
        cur.currentTime = targetTime;
        if (dual && videoRef.current) videoRef.current.currentTime = targetTime;
        updateMediaTime(cur, true);
        remember(cur.currentTime, true);
      }, 180);
    }
  };
  useEffect(() => () => {
    window.clearTimeout(pauseRewindTimer.current);
  }, []);
  const markPause = () => {
    pausedOn.current = pagesRef.current[pageRef.current]?.start ?? null;
  };
  /**
   * Reprise quand la page ne tourne pas avec la lecture : si l'on n'a pas tourné
   * la page depuis l'arrêt, la lecture repart du mot où elle en était (même sur
   * une autre page) ; sinon, du début de la page affichée, comme d'habitude.
   */
  const resumesAway = (cur: number) => !followRef.current && cur >= 0 && (pausedOn.current === null || pausedOn.current === pagesRef.current[pageRef.current]?.start);

  const toggle = useCallback(() => {
    if (hasMedia) {
      const m = master();
      if (!m) return;
      clearShadowLoop();
      if (m.paused) {
        const cur = cursorRef.current;
        const r = pages[pageRef.current];
        // Never seek before play on rapid toggles or in scroll mode — keeps Spacebar latency instant like YouTube.
        if (paged && !m.ended && timing && r && !resumesAway(cur) && pausedOn.current !== r.start && (cur < r.start || cur >= r.end)) {
          seekToToken(r.start);
        }
        playMedia(true);
      } else pauseMedia();
      return;
    }
    if (!canSpeak) return;
    if (!playing && voicesFor(lesson.lang).length === 0) {
      useApp
        .getState()
        .toast(
          t(
            "Aucune voix n'est installée pour cette langue. Ajoutez-en une dans Réglages Système › Accessibilité › Contenu énoncé.",
            "No voice is installed for this language. Add one in System Settings › Accessibility › Spoken Content.",
          ),
          "error",
        );
      return;
    }
    if (playing) {
      window.clearTimeout(nextSpeech.current);
      clips.clear();
      speakRef.current?.stop();
      setPlaying(false);
      markPause();
    } else {
      const cur = cursorRef.current >= 0 ? cursorRef.current : resumeRef.current;
      const r = pages[pageRef.current];
      speakFrom(resumesAway(cur) || (cur >= r.start && cur < r.end) ? cur : r.start);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMedia, canSpeak, playing, pages, paged, timing, seekTo, seekToToken, speakFrom, lesson.lang, single, dual]);

  toggleRef.current = toggle;

  // leçon de texte dans une playlist : la voix du système démarre d'elle-même
  useEffect(() => {
    if (!autoplayRef.current || !canSpeak) return;
    let alive = true;
    void loadVoices().then(() => {
      if (!alive || !autoplayRef.current) return;
      autoplayRef.current = false;
      toggleRef.current();
    });
    return () => {
      alive = false;
    };
  }, [canSpeak]);

  useImperativeHandle(
    ref,
    () => ({
      toggle,
      phraseTime: (a, b, full) => timing ? phraseTiming(timing.raw, tokens, a, b, lanternOffset, full) : null,
      replayPhrase(start, end) {
        if (!master() || end <= start) return;
        onSeek?.();
        seekTo(start);
        clips.start(end);
        playMedia(true);
      },
      toggleShadowLoop(start, end) {
        if (clips.looping) {
          clearShadowLoop();
          return false;
        }
        if (!master() || end <= start) return false;
        onSeek?.();
        seekTo(start);
        clips.start(end, start);
        setShadowLooping(true);
        playMedia(true);
        return true;
      },
      stopShadowLoop: clearShadowLoop,
      playFrom(i: number) {
        onSeek?.();
        if (hasMedia) {
          seekToToken(i);
          playMedia();
        } else speakFrom(i);
      },
      pause() {
        if (hasMedia) pauseMedia();
        else if (playing) {
          window.clearTimeout(nextSpeech.current);
          speakRef.current?.stop();
          setPlaying(false);
          markPause();
        }
      },
      stop() {
        window.clearTimeout(nextSpeech.current);
        speakRef.current?.stop();
        pauseMedia();
        setPlaying(false);
      },
      isPlaying: () => nativeRef.current ? !nativeRef.current.paused : playing,
      skip: (secs: number) => skip(secs),
      forget() {
        window.clearTimeout(pauseRewindTimer.current);
        resumeRef.current = -1;
        return position.forget();
      },
      restart() {
        onSeek?.();
        if (hasMedia) {
          seekTo(0);
          playMedia();
        } else speakFrom(0);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toggle, hasMedia, seekToToken, seekTo, speakFrom, playing, timing, tokens, lanternOffset],
  );

  useEffect(() => {
    const m = master();
    if (m) {
      m.playbackRate = rate;
      if ("preservesPitch" in m) m.preservesPitch = true;
    }
    if (videoRef.current) videoRef.current.playbackRate = rate;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rate, single]);

  const skip = (d: number) => {
    const m = master();
    if (m && m.readyState >= 1) {
      onSeek?.();
      const target = m.currentTime + d;
      seekTo(Number.isFinite(m.duration) ? Math.min(m.duration, target) : target);
    }
  };

  const onTimeline = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width) return;
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    if (hasMedia && duration) {
      onSeek?.();
      seekTo(f * duration);
    } else if (!hasMedia) {
      onSeek?.();
      const range = pages[pageRef.current];
      if (!range) return;
      let target = Math.min(range.end - 1, Math.floor(range.start + f * (range.end - range.start)));
      while (target > range.start && !tokens[target]?.w) target--;
      speakFrom(target);
    }
  };

  const onTimelineKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 15 : 5;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      if (hasMedia && duration) {
        onSeek?.();
        seekTo(Math.max(0, time - step));
      } else if (!hasMedia) {
        const range = pages[pageRef.current];
        if (!range) return;
        const f = Math.max(0, ttsPos - step / 100);
        let target = Math.min(range.end - 1, Math.floor(range.start + f * (range.end - range.start)));
        while (target > range.start && !tokens[target]?.w) target--;
        onSeek?.();
        speakFrom(target);
      }
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      if (hasMedia && duration) {
        onSeek?.();
        seekTo(Math.min(duration, time + step));
      } else if (!hasMedia) {
        const range = pages[pageRef.current];
        if (!range) return;
        const f = Math.min(1, ttsPos + step / 100);
        let target = Math.min(range.end - 1, Math.floor(range.start + f * (range.end - range.start)));
        while (target > range.start && !tokens[target]?.w) target--;
        onSeek?.();
        speakFrom(target);
      }
    } else if (e.key === "Home") {
      e.preventDefault();
      if (hasMedia && duration) {
        onSeek?.();
        seekTo(0);
      } else if (!hasMedia) {
        const range = pages[pageRef.current];
        if (!range) return;
        let target = range.start;
        while (target < range.end - 1 && !tokens[target]?.w) target++;
        onSeek?.();
        speakFrom(target);
      }
    } else if (e.key === "End") {
      e.preventDefault();
      if (hasMedia && duration) {
        onSeek?.();
        seekTo(duration);
      } else if (!hasMedia) {
        const range = pages[pageRef.current];
        if (!range) return;
        let target = range.end - 1;
        while (target > range.start && !tokens[target]?.w) target--;
        onSeek?.();
        speakFrom(target);
      }
    }
  };

  const progress = hasMedia ? (duration ? time / duration : 0) : ttsPos;

  const masterEvents = {
    onPlay: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      if (e.currentTarget.paused || nativeRef.current) return;
      // le mot touché se tait : la leçon reprend la parole (bouton, Espace ou touches du Mac)
      stopPronunciation();
      setTransport(e.currentTarget.readyState >= 3 ? "playing" : "starting");
    },
    onPlaying: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      if (e.currentTarget.paused || nativeRef.current) return;
      setTransport("playing");
    },
    onWaiting: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      if (e.currentTarget.paused || nativeRef.current) return;
      setTransport("buffering");
    },
    onPause: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      if (!e.currentTarget.paused || nativeRef.current) return;
      setTransport("paused");
      markPause();
      if (dual) videoRef.current?.pause();
      const media = e.currentTarget;
      updateMediaTime(media, true);
      if (!media.ended) {
        remember(media.currentTime, true);
      }
    },
    // écoutée jusqu'au bout : la prochaine fois, on repart du début
    onEnded: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      if (!nativeRef.current && e.currentTarget.ended) finishMedia(e.currentTarget);
    },
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      const el = e.currentTarget;
      const d = el.duration || 0;
      if (!nativeRef.current && Number.isFinite(d)) setDuration(d);
      el.playbackRate = rate;
      if (Number.isFinite(d) && d > 0 && Math.abs(d - savedDuration.current) > 0.5) {
        savedDuration.current = d;
        void api().lessonUpdate(lesson.id, { duration: Math.round(d * 10) / 10 });
      }
      if (nativeRef.current) return;
      // reprise exacte là où l'écoute s'était arrêtée
      const p = position.current;
      if (p > 0 && (!d || p < d - 0.5)) {
        el.currentTime = p;
        if (dual && videoRef.current && videoRef.current.readyState >= 1) videoRef.current.currentTime = p;
        if (timing) setCursor(timing.at(p, lanternLead, lanternOffset));
      }
      updateMediaTime(el, true);
      if (autoplayRef.current) {
        autoplayRef.current = false;
        playMedia();
      }
    },
    onTimeUpdate: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      if (!playing && !nativeRef.current) updateMediaTime(e.currentTarget, true);
    },
  };

  // Use the native sample clock for local audio. Keep the media element as
  // fallback for unsupported codecs, other platforms and muxed video.
  const nativeCallbacks = useRef({ markPause, playMedia, rate, finishMedia });
  nativeCallbacks.current = { markPause, playMedia, rate, finishMedia };
  useEffect(() => {
    const audio = audioRef.current;
    if (!isTauri || isIOS || isWindows || single || !audio || !lesson.media_path) return;
    let disposed = false;
    const native = new NativeReaderAudio(lesson.id, () => {
      nativeCallbacks.current.markPause();
      setPlaying(false);
      videoRef.current?.pause();
      updateMediaTime(native, true);
      remember(native.currentTime, true);
    }, () => {
      nativeCallbacks.current.finishMedia(native);
    }, () => {
      const resume = !native.paused;
      const fallbackAt = native.currentTime;
      native.close();
      nativeRef.current = null;
      audio.currentTime = fallbackAt;
      audio.playbackRate = nativeCallbacks.current.rate;
      setPlaying(false);
      if (resume) nativeCallbacks.current.playMedia(true);
    });
    const activate = () => {
      if (disposed || !audio.paused || audio.ended || clips.waiting) return;
      audio.removeEventListener("pause", activate);
      nativeRef.current = native;
      remember(audio.readyState ? audio.currentTime : position.current);
      native.playbackRate = nativeCallbacks.current.rate;
      const start = audio.readyState ? audio.currentTime : position.current;
      if (start > 0 && start < native.duration) native.currentTime = start;
      setDuration(native.duration);
      updateMediaTime(native, true);
      if (autoplayRef.current) {
        autoplayRef.current = false;
        nativeCallbacks.current.playMedia();
      }
    };
    void native.open(lesson.title, () => {
      if (!disposed && nativeRef.current === native) toggleRef.current();
    }).then(() => {
      if (disposed) return;
      if (audio.paused && !clips.waiting) activate();
      else audio.addEventListener("pause", activate);
    }, () => native.close());
    const close = () => {
      disposed = true;
      audio.removeEventListener("pause", activate);
      native.close();
      if (nativeRef.current === native) nativeRef.current = null;
    };
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      close();
    };
  }, [lesson.id, lesson.media_path, single, remember, updateMediaTime, clips, position]);

  const video = videoPath ? (
    <video
      ref={videoRef}
      src={api().mediaUrl(videoPath)}
      preload="auto"
      playsInline
      muted={dual}
      onClick={toggle}
      {...(single ? masterEvents : {})}
      // image seule : elle se cale sur la position reprise du son
      onLoadedMetadata={single ? masterEvents.onLoadedMetadata : (e) => (e.currentTarget.currentTime = position.current)}
    />
  ) : null;

  const showBottomLane = hasMedia || canSpeak;

  return (
    <>
      {hasMedia && !single && <audio ref={audioRef} src={api().mediaUrl(lesson.media_path!)} preload="auto" {...masterEvents} />}
      {video && videoHost ? createPortal(video, videoHost) : video && <div style={{ display: "none" }}>{video}</div>}
      {showBottomLane && (
        <div className="milah-reader-pill-lane" data-tour="player">
          <Dock
            label={t("Contrôles de lecture", "Playback controls")}
            material="frosted"
            className="milah-reader-pill"
          >
            <div className="player milah-reader-pill-inner">
              {hasMedia && (
                <button
                  type="button"
                  className="icon-btn milah-pill-skip"
                  onClick={() => skip(-15)}
                  aria-label={t("Reculer de 15 secondes", "Back 15 seconds")}
                  title="−15s"
                >
                  <RotateCcw size={15} strokeWidth={1.6} />
                </button>
              )}
              <button
                type="button"
                className={`play-btn ${playing ? "playing" : ""}`}
                data-transport={transport}
                onClick={toggle}
                aria-label={playing ? t("Pause", "Pause") : t("Lecture", "Play")}
              >
                <Icon name={playing ? "pause" : "play"} size={17} />
              </button>
              {hasMedia && (
                <button
                  type="button"
                  className="icon-btn milah-pill-skip"
                  onClick={() => skip(15)}
                  aria-label={t("Avancer de 15 secondes", "Forward 15 seconds")}
                  title="+15s"
                >
                  <RotateCw size={15} strokeWidth={1.6} />
                </button>
              )}
              {hasMedia && shadowLooping && (
                <button
                  type="button"
                  className="btn sm soft player-shadow-loop"
                  onClick={clearShadowLoop}
                  title={t("Arrêter la boucle de phrase (Maj+R)", "Stop sentence shadow loop (Shift+R)")}
                >
                  {t("Boucle", "Loop")} ×
                </button>
              )}
              {hasMedia && <span className="time num">{formatDuration(time)}</span>}
              <div
                className="timeline"
                onClick={onTimeline}
                onKeyDown={onTimelineKeyDown}
                tabIndex={0}
                role="slider"
                aria-label={t("Position", "Position")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
              >
                <div className="track" ref={trackRef}>
                  <div className="fill" style={hasMedia ? undefined : { width: `${ttsPos * 100}%` }} />
                  <div className="knob" style={hasMedia ? undefined : { left: `${ttsPos * 100}%` }} />
                </div>
              </div>
              {hasMedia && <span className="time player-total num">{formatDuration(duration)}</span>}
              <button
                type="button"
                className="btn sm soft num media-rate-cycle"
                onClick={() => setSetting(rateKey, rates[(rates.indexOf(String(rate)) + 1) % rates.length])}
                aria-label={t(`Vitesse de lecture, ${rate}×`, `Playback speed, ${rate}×`)}
                title={t("Changer la vitesse de lecture", "Change playback speed")}
              >
                {t(String(rate).replace(".", ","), String(rate))}×
              </button>
              {pageControls}
            </div>
          </Dock>
          {followPill}
        </div>
      )}
      {settingsHost && createPortal(<>
        {hasMedia && (
          <div className="milah-ai-audio-block">
            <div className="milah-ai-engine-row">
              <span className="page-ai-label"><Icon name="wave" size={15} /> {t("Alignement audio", "Audio alignment")}</span>
              {pages.length > 1 && <span className="milah-ai-meta num">{t(`Page ${page + 1}/${pages.length}`, `Page ${page + 1}/${pages.length}`)}</span>}
            </div>
            {!isIOS && alignChunks.length > 0 && (
              <>
                <div className="milah-ai-auto-row">
                  <span>{t("Recaler automatiquement d’avance", "Auto-align ahead")}</span>
                  <Switch
                    label={t("Recaler automatiquement 2 blocs d’avance", "Auto-align 2 chunks ahead")}
                    on={autoAlign}
                    onChange={toggleAutoAlign}
                  />
                </div>
                {autoAlign && (
                  <small className="page-ai-status num" role="status">
                    {autoChunkSync
                      ? autoChunkSync.stage === "model"
                        ? t("Chargement du moteur…", "Warming aligner…")
                        : t(
                            `Bloc ${autoChunkSync.index + 1}/${autoChunkSync.total} · calage…`,
                            `Chunk ${autoChunkSync.index + 1}/${autoChunkSync.total} · aligning…`,
                          )
                      : t(
                          `À jour (+2 blocs d’avance · ${alignedCount}/${alignChunks.length})`,
                          `Ready (+2 chunks ahead · ${alignedCount}/${alignChunks.length})`,
                        )}
                  </small>
                )}
              </>
            )}
            {pageSync || resync ? (
              <div className="milah-ai-engine-row">
                <span className="player-resync busy num" role="status">
                  <span className="dot busy" />
                  {(pageSync ?? resync)!.stopping
                    ? t("Arrêt…", "Stopping…")
                    : (pageSync ?? resync)!.progress != null
                      ? t(`Calage ${Math.round((pageSync ?? resync)!.progress!)} %`, `Aligning ${Math.round((pageSync ?? resync)!.progress!)}%`)
                      : (pageSync ?? resync)!.stage === "model"
                        ? t("Chargement de Whisper…", "Loading Whisper…")
                        : (pageSync ?? resync)!.stage === "timing"
                          ? t("Mise à jour des minutages…", "Updating timings…")
                          : t("Lecture de l’audio…", "Reading audio…")}
                </span>
                <button
                  type="button"
                  className="btn sm soft"
                  disabled={(pageSync ?? resync)!.stopping}
                  onClick={pageSync ? stopPageSync : stopFullResync}
                >
                  {t("Annuler", "Cancel")}
                </button>
              </div>
            ) : (
              <div className="milah-ai-engine-row">
                <select
                  className="milah-ai-engine-select"
                  aria-label={t("Portée de l’alignement Whisper", "Whisper alignment scope")}
                  value={effectiveScope}
                  onChange={(e) => setAlignScope(e.target.value as "page" | "next2" | "next5" | "lesson")}
                >
                  {!isIOS && !!timing?.raw.length && (
                    <option value="page">{t(`Cette page (p. ${page + 1})`, `This page (Page ${page + 1})`)}</option>
                  )}
                  {!isIOS && !!timing?.raw.length && maxAhead >= 1 && (
                    <option value="next2">
                      {t(`Pages ${page + 1}–${Math.min(pages.length, page + 3)}`, `Pages ${page + 1}–${Math.min(pages.length, page + 3)}`)}
                    </option>
                  )}
                  {!isIOS && !!timing?.raw.length && maxAhead >= 3 && (
                    <option value="next5">
                      {t(`Pages ${page + 1}–${Math.min(pages.length, page + 6)}`, `Pages ${page + 1}–${Math.min(pages.length, page + 6)}`)}
                    </option>
                  )}
                  <option value="lesson">{t("Toute la leçon", "Whole lesson")}</option>
                </select>
                <button
                  type="button"
                  className="btn sm soft"
                  disabled={effectiveScope !== "lesson" && (pageSyncStart == null || pageSyncEnd == null)}
                  onClick={() => void (effectiveScope === "lesson" ? recaler() : syncPages())}
                >
                  {t("Recaler", "Realign")}
                </button>
              </div>
            )}
            {punctuate && !alignBusy && (
              <div className="milah-ai-engine-row">
                <button
                  type="button"
                  className="btn sm soft"
                  onClick={() => void recaler()}
                  title={t(
                    "Remet la ponctuation et les majuscules entendues dans l’audio sans changer les mots.",
                    "Restores full stops, commas, and capitals heard in the audio without changing the words.",
                  )}
                >
                  <Icon name="sparkle" size={14} /> {t("Ponctuer le texte", "Add punctuation")}
                </button>
              </div>
            )}
            {Math.abs(lanternOffset) >= 0.05 && (
              <div className="milah-ai-engine-row">
                <button type="button" className="milah-ai-model-btn" onClick={() => changeOffset(0)}>
                  {t(
                    `Réinitialiser le décalage (${lanternOffset > 0 ? "+" : ""}${lanternOffset.toFixed(1)} s)`,
                    `Reset saved timing offset (${lanternOffset > 0 ? "+" : ""}${lanternOffset.toFixed(1)} s)`,
                  )}
                </button>
              </div>
            )}
          </div>
        )}
        {(!hasMedia || lesson.media_path?.includes(".voice.")) && naturalVoiceSpeaks(lesson.lang) && (
          <div className="milah-ai-audio-block">
            <MakeAudio lesson={lesson} again={hasMedia} onVoiced={onVoiced} />
          </div>
        )}
        {canSpeak && <span className="player-label">{voiceName ? t(`Voix : ${voiceName}`, `Voice: ${voiceName}`) : t("Voix du système", "System voice")}</span>}
      </>, settingsHost)}
    </>
  );
});

import { chunksOf } from "./phrase";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { api, errorText, isTauri } from "../../lib/api";
import { onlineState } from "../../lib/online";
import { isMobile } from "../../lib/platform";
import { useApp } from "../../lib/store";
import { displayText, sentenceBounds } from "../../lib/tokenize";
import type { Lesson, Term, Token } from "../../lib/types";
import { t } from "../../lib/i18n";
import { blurLiteral, knownRuns, type ReaderPart } from "./knownRuns";

export type StageSize = "compact" | "large";

interface Props {
  lesson: Lesson;
  tokens: Token[];
  terms: Record<string, Term>;
  cursor: number;
  playing: boolean;
  onHost(el: HTMLDivElement | null): void;
  onWord(i: number): void;
  onWordContextMenu(e: React.MouseEvent): void;
  onToggle(): void;
  onVideoReady(path: string): void;
  cinema: boolean;
  setCinema(v: boolean | ((c: boolean) => boolean)): void;
  /** vidéo fermée : la scène se replie, le son continue (la vidéo reste dans la page) */
  hidden: boolean;
  onClose(): void;
}

/** Ressort de la lanterne, le même que dans le texte. */
const LANTERN_SPRING = { type: "spring", stiffness: 760, damping: 50, mass: 0.5 } as const;

/** Fenêtre native de Milah, chargée à la demande. */
const nativeWindow = () => import("@tauri-apps/api/window").then((m) => m.getCurrentWindow());

/**
 * Scène vidéo : l'image seule au-dessus du texte ; en plein écran, l'image
 * occupe l'écran et les sous-titres interactifs s'affichent dans le noir, dessous.
 */
export function VideoStage({ lesson, tokens, terms, cursor, playing, onHost, onWord, onWordContextMenu, onToggle, onVideoReady, cinema, setCinema, hidden, onClose }: Props) {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const toast = useApp((s) => s.toast);
  const size = (settings.video_size as StageSize) || "large";
  const [fetching, setFetching] = useState<number | null>(null);
  const [subTr, setSubTr] = useState("");
  const showTr = settings.video_translate === "1";
  const blurKnown = settings.blur_known_words === "1";
  const online = onlineState(settings);
  const translationSource = online.words
    ? `${online.provider.id}:${online.model}:${online.ready}`
    : settings.llm_model;
  const trCache = useRef(new Map<string, string>());
  // phrase en cours (pour la traduction) et groupe de mots affiché
  const [shown, setShown] = useState<{ sentence: [number, number]; chunk: [number, number] } | null>(null);
  const subBox = useRef<HTMLDivElement>(null);
  const lampAt = useRef<{ chunk: number; y: number } | null>(null);
  const [lamp, setLamp] = useState<{ x: number; y: number; width: number; height: number; jump: boolean } | null>(null);
  const [ratio, setRatio] = useState(16 / 9);
  const host = useRef<HTMLDivElement | null>(null);
  // garde le média monté ; transition d'opacité uniquement (sans animer height)
  const calm = useReducedMotion();

  // image présente mais illisible ici (venue d'un autre ordinateur par la sauvegarde, dans
  // un format que ce moteur ne lit pas) : on propose de la télécharger à nouveau
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [lesson.video_path]);
  const hasVideo = !!lesson.video_path && !broken;
  const canFetch = !hasVideo && /^https?:\/\//.test(lesson.source);

  const setHost = useCallback(
    (el: HTMLDivElement | null) => {
      host.current = el;
      onHost(el);
    },
    [onHost],
  );

  // proportions réelles de l'image : en plein écran, les sous-titres se placent juste dessous
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const read = () => {
      const v = el.querySelector("video");
      if (v && v.videoWidth && v.videoHeight) setRatio(v.videoWidth / v.videoHeight);
    };
    read();
    // image illisible (format inconnu de ce moteur, fichier absent)
    const fail = (e: Event) => {
      const v = e.target as HTMLVideoElement;
      if (v.tagName === "VIDEO" && v.error && (v.error.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED || v.error.code === MediaError.MEDIA_ERR_DECODE)) setBroken(true);
    };
    // la vidéo est insérée plus tard par le lecteur : on écoute en phase de capture
    el.addEventListener("loadedmetadata", read, true);
    el.addEventListener("resize", read, true);
    el.addEventListener("error", fail, true);
    return () => {
      el.removeEventListener("loadedmetadata", read, true);
      el.removeEventListener("resize", read, true);
      el.removeEventListener("error", fail, true);
    };
  }, []);

  // groupe de mots en cours : il reste affiché jusqu'au suivant
  useEffect(() => {
    if (cursor < 0) return;
    const [a, b] = sentenceBounds(tokens, cursor);
    const chunk = chunksOf(tokens, a, b).find(([s, e]) => cursor >= s && cursor < e) ?? [a, b];
    setShown((p) => (p && p.chunk[0] === chunk[0] && p.chunk[1] === chunk[1] ? p : { sentence: [a, b], chunk }));
  }, [cursor, tokens]);

  const sentenceText = useMemo(() => {
    if (!shown) return "";
    const [a, b] = shown.sentence;
    return lesson.text.slice(tokens[a].s, tokens[b - 1].e).replace(/\s+/g, " ").trim();
  }, [shown, tokens, lesson.text]);

  // lanterne des sous-titres : elle glisse de mot en mot, et saute d'un bond
  // vers le premier mot d'un nouveau groupe (ou d'une nouvelle ligne)
  const chunkStart = shown?.chunk[0] ?? -1;
  const placeLamp = useCallback(
    (force: boolean) => {
      const box = subBox.current;
      const el = box?.querySelector<HTMLElement>(`[data-i="${cursor}"]`);
      if (!box || !el) {
        lampAt.current = null;
        setLamp(null);
        return;
      }
      const c = box.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const y = r.top - c.top;
      const prev = lampAt.current;
      const jump = force || !prev || prev.chunk !== chunkStart || Math.abs(prev.y - y) > r.height / 2;
      lampAt.current = { chunk: chunkStart, y };
      setLamp({ x: r.left - c.left, y, width: r.width, height: r.height, jump });
    },
    [cursor, chunkStart],
  );
  useLayoutEffect(() => placeLamp(false), [placeLamp, cinema]);
  // la fenêtre change de taille (entrée en plein écran) : la lanterne se recale
  const placeRef = useRef(placeLamp);
  placeRef.current = placeLamp;
  useEffect(() => {
    const onResize = () => placeRef.current(true);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // traduction des sous-titres (facultative, plein écran seulement), mise en cache
  useEffect(() => {
    if (!cinema || !showTr || !sentenceText) {
      setSubTr("");
      return;
    }
    const cacheKey = JSON.stringify([translationSource, sentenceText]);
    const cached = trCache.current.get(cacheKey);
    if (cached) {
      setSubTr(cached);
      return;
    }
    setSubTr("");
    let alive = true;
    const t = window.setTimeout(() => {
      let acc = "";
      api()
        .aiSentence(lesson.lang, sentenceText, (p) => {
          acc += p;
          if (alive) setSubTr(acc);
        })
        .then((r) => {
          if (r) trCache.current.set(cacheKey, r);
          if (alive) setSubTr(r);
        })
        .catch(() => {});
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [sentenceText, showTr, cinema, lesson.lang, translationSource]);

  // plein écran : la fenêtre prend tout l'écran et la barre latérale s'efface.
  // Une fenêtre déjà en plein écran avant reste ainsi à la sortie.
  // Les appels sont mis en file : un aller-retour rapide garde le bon ordre.
  const ownFullscreen = useRef(false);
  const fsQueue = useRef(Promise.resolve());
  useEffect(() => {
    document.documentElement.classList.toggle("cinema-mode", cinema);
    // iPhone et iPad : pas de fenêtre à agrandir, la scène couvre déjà l'écran
    if (!isTauri || isMobile) return;
    fsQueue.current = fsQueue.current
      .then(async () => {
        const w = await nativeWindow();
        if (cinema) {
          if (await w.isFullscreen()) return;
          ownFullscreen.current = true;
          await w.setFullscreen(true);
        } else if (ownFullscreen.current) {
          ownFullscreen.current = false;
          await w.setFullscreen(false);
        }
      })
      .catch(() => {});
  }, [cinema]);
  useEffect(
    () => () => {
      document.documentElement.classList.remove("cinema-mode");
      if (!isTauri || isMobile) return;
      fsQueue.current = fsQueue.current
        .then(async () => {
          if (!ownFullscreen.current) return;
          ownFullscreen.current = false;
          await (await nativeWindow()).setFullscreen(false);
        })
        .catch(() => {});
    },
    [],
  );

  // plein écran quitté par le Mac (bouton vert, ctrl ⌘ F) : la scène revient aussi
  useEffect(() => {
    if (!isTauri || isMobile || !cinema) return;
    let alive = true;
    let unlisten: (() => void) | undefined;
    nativeWindow()
      .then(async (w) => {
        let was = await w.isFullscreen();
        const off = await w.onResized(async () => {
          const now = await w.isFullscreen().catch(() => was);
          if (was && !now && alive) {
            ownFullscreen.current = false;
            setCinema(false);
          }
          was = now;
        });
        if (alive) unlisten = off;
        else off();
      })
      .catch(() => {});
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [cinema, setCinema]);

  const fetchVideo = async () => {
    setFetching(0);
    try {
      const path = await api().lessonFetchVideo(
        lesson.id,
        (e) => {
          if (e.type === "progress") setFetching(e.value);
        },
        broken,
      );
      onVideoReady(path);
      toast(t("La vidéo est prête", "The video is ready"), "light");
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setFetching(null);
    }
  };

  return (
    <motion.div
      className="video-shell"
      initial={false}
      animate={{ opacity: hidden ? 0 : 1 }}
      transition={calm ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      style={{ display: hidden ? "none" : undefined }}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
    >
      <div className={`video-stage ${size} ${cinema ? "cinema" : ""}`} style={{ ["--ar" as string]: ratio }}>
        <div
          className="video-frame"
          role={hasVideo ? "button" : undefined}
          tabIndex={hasVideo ? 0 : undefined}
          aria-label={hasVideo ? (playing ? t("Mettre en pause", "Pause") : t("Lire", "Play")) : undefined}
          onClick={hasVideo ? onToggle : undefined}
          onKeyDown={
            hasVideo
              ? (e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onToggle();
                  }
                }
              : undefined
          }
        >
          <div className="video-host" ref={setHost} />
          {!hasVideo && (
            <div className="video-missing">
              <span className="orb" style={{ width: 34, height: 34, ["--s" as string]: "34px" }} />
              {canFetch ? (
                fetching === null ? (
                  <>
                    <strong>
                      {broken
                        ? t("Cette vidéo ne se lit pas sur ce Mac", "This video doesn't play on this Mac")
                        : t("L'image de cette vidéo n'a pas encore été téléchargée", "The picture of this video hasn't been downloaded yet")}
                    </strong>
                    <button className="btn sm video-get" onClick={(e) => (e.stopPropagation(), fetchVideo())}>
                      <Icon name="download" size={14} /> {broken ? t("La télécharger à nouveau", "Download it again") : t("Télécharger la vidéo", "Download the video")}
                    </button>
                  </>
                ) : (
                  <>
                    <strong>{t("Téléchargement de la vidéo…", "Downloading the video…")}</strong>
                    <div className="bar live" style={{ width: 220 }}>
                      <i style={{ width: `${fetching}%` }} />
                    </div>
                  </>
                )
              ) : broken ? (
                <strong>{t("Cette vidéo ne se lit pas sur ce Mac", "This video doesn't play on this Mac")}</strong>
              ) : (
                <strong>{t("Leçon audio", "Audio lesson")}</strong>
              )}
            </div>
          )}
          {hasVideo && !playing && (
            <div className="video-play" aria-hidden="true">
              <Icon name="play" size={26} />
            </div>
          )}
          <div className="video-tools" onClick={(e) => e.stopPropagation()}>
            {cinema ? (
              <button className={`icon-btn ${showTr ? "on" : ""}`} onClick={() => setSetting("video_translate", showTr ? "0" : "1")} aria-label={t("Sous-titres traduits", "Translated subtitles")}
                title={t("Sous-titres traduits en français", "Subtitles translated into English")}
              >
                <span style={{ fontSize: 11, fontWeight: 700 }}>{t("FR", "EN")}</span>
              </button>
            ) : (
              <button className="icon-btn" onClick={() => setSetting("video_size", size === "large" ? "compact" : "large")} aria-label={size === "large" ? t("Réduire la vidéo", "Make the video smaller") : t("Agrandir la vidéo", "Make the video larger")}
                title={size === "large" ? t("Réduire la vidéo", "Make the video smaller") : t("Agrandir la vidéo", "Make the video larger")}
              >
                <Icon name={size === "large" ? "layers" : "video"} size={16} />
              </button>
            )}
            <button className="icon-btn" onClick={() => setCinema((c) => !c)} aria-label={cinema ? t("Quitter le plein écran", "Exit full screen") : t("Plein écran", "Full screen")}
              title={cinema ? t("Quitter le plein écran (Échap)", "Exit full screen (Esc)") : t("Plein écran, sous-titres sous l'image", "Full screen, subtitles under the picture")}
            >
              <Icon name={cinema ? "shrink" : "expand"} size={16} />
            </button>
            {!cinema && (
              <button className="icon-btn" onClick={onClose} aria-label={t("Fermer la vidéo", "Close the video")}
                title={t("Fermer la vidéo : le son continue, le texte prend toute la place (V)", "Close the video: the sound goes on, the text gets all the room (V)")}
              >
                <Icon name="close" size={16} />
              </button>
            )}
          </div>
        </div>
        {cinema && (
          <div className="subtitle-band" dir="auto">
            {shown ? (
              <>
                <div className="sub-box" ref={subBox}>
                  {lamp && (
                    <motion.div
                      className="sub-lantern"
                      initial={false}
                      animate={{ x: lamp.x, y: lamp.y, width: lamp.width, height: lamp.height }}
                      transition={lamp.jump ? { duration: 0 } : LANTERN_SPRING}
                    />
                  )}
                  <p key={shown.chunk[0]} className="sub-line" lang={lesson.lang} onContextMenu={onWordContextMenu}>
                    {knownRuns(tokens.slice(shown.chunk[0], shown.chunk[1]).map((t, j): ReaderPart => {
                      const i = shown.chunk[0] + j;
                      const text = displayText(t.t, lesson.lang);
                      if (!t.w) return { node: text, known: blurKnown && blurLiteral(text), space: blurKnown && /^\s+$/.test(text) };
                      const st = terms[t.k]?.status ?? 0;
                      return {
                        known: blurKnown && (st === 4 || blurLiteral(text)),
                        node: (
                          <span
                            key={i}
                            data-i={i}
                            className={`sw s${st}`}
                            role="button"
                            tabIndex={0}
                            onClick={() => onWord(i)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                onWord(i);
                              }
                            }}
                          >
                            {text}
                          </span>
                        ),
                      };
                    }), blurKnown)}
                  </p>
                </div>
                {showTr && subTr && <p className="sub-tr">{subTr}</p>}
              </>
            ) : (
              <p className="sub-hint">
                {t("Les sous-titres s'affichent ici pendant la lecture. Touchez un mot : sa traduction apparaît à droite.", "Subtitles appear here while the video plays. Tap a word: its translation appears on the right.")}
                <span>{t("Espace : lecture · Échap : quitter le plein écran", "Space: play · Esc: exit full screen")}</span>
              </p>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../lib/i18n";
import { useSearch } from "../lib/search";
import { useApp, type View } from "../lib/store";
import { Icon } from "./Icon";

/* Minimalist Liquid Glass guided tour: eight calm, interactive steps walking
   a first-time reader from their first word lookup to Library, Import,
   Settings, AI models, and iPhone sync. */

const EASE = [0.22, 1, 0.36, 1] as const;

type Side = "left" | "right" | "top" | "bottom";

interface Step {
  id: "page" | "word" | "panel" | "display" | "player" | "finish" | "dock" | "settings";
  view?: View;
  target: string;
  side: Side[];
  pad?: number;
  radius?: number;
  /** User taps the highlighted element to continue (can also click Next/Skip) */
  wait?: boolean;
  /** Keep the highlighted control interactive */
  pass?: boolean;
  /** Ensure the tour word is selected in the Reader so the Word panel is open */
  word?: boolean;
}

const STEPS: Step[] = [
  { id: "page", target: '[data-tour="page"]', side: ["right", "left", "bottom", "top"], pad: 14, radius: 16 },
  { id: "word", target: "word", side: ["bottom", "top", "right", "left"], pad: 6, radius: 8, wait: true },
  { id: "panel", target: '[data-tour="panel"]', side: ["left", "right", "bottom"], pad: 4, radius: 16, word: true },
  { id: "display", target: '[data-tour="display"]', side: ["bottom", "left"], pad: 6, radius: 12 },
  { id: "player", target: '[data-tour="player"]', side: ["top", "bottom"], pad: 8, radius: 24, pass: true },
  { id: "finish", target: '[data-tour="finish"]', side: ["top", "left", "right"], pad: 8, radius: 16 },
  { id: "dock", view: "library", target: '[data-tour="dock"]', side: ["top", "bottom"], pad: 8, radius: 28 },
  { id: "settings", view: "library", target: '[data-tour="settings-btn"]', side: ["bottom", "left"], pad: 8, radius: 14 },
];

const viewOf = (s: Step): View => s.view ?? "reader";

function show(view: View) {
  const app = useApp.getState();
  if (app.view === view) return;
  if (view === "discover" && useSearch.getState().query) useSearch.getState().clear();
  app.go(view);
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
}

/** Pick an approachable new word near the top of the page for the interactive tap step. */
function pickWord(page: Element): HTMLElement | null {
  const words = [...page.querySelectorAll<HTMLElement>(".w.s0")].filter(visible);
  const text = (w: HTMLElement) => w.textContent ?? "";
  const long = (w: HTMLElement) => text(w).length >= 4;
  const common = (w: HTMLElement) => long(w) && text(w)[0] === text(w)[0].toLowerCase();
  return words.find(common) ?? words.find(long) ?? words[0] ?? null;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function placeCard(h: Box, vw: number, vh: number, cw: number, ch: number, sides: Side[]): { x: number; y: number } {
  const gap = 16;
  const m = 16;
  const fits: Record<Side, boolean> = {
    right: vw - (h.x + h.w) - gap - cw >= m,
    left: h.x - gap - cw >= m,
    bottom: vh - (h.y + h.h) - gap - ch >= m,
    top: h.y - gap - ch >= m,
  };
  const side = [...sides, "right", "left", "bottom", "top"].find((x) => fits[x as Side]) as Side | undefined;
  const cy = clamp(h.y + h.h / 2 - ch / 2, m, vh - ch - m);
  const cx = clamp(h.x + h.w / 2 - cw / 2, m, vw - cw - m);
  if (side === "right") return { x: h.x + h.w + gap, y: cy };
  if (side === "left") return { x: h.x - gap - cw, y: cy };
  if (side === "bottom") return { x: cx, y: h.y + h.h + gap };
  if (side === "top") return { x: cx, y: h.y - gap - ch };
  return { x: vw - cw - m * 2, y: vh - ch - m * 2 };
}

export function Tour() {
  const step = useApp((s) => s.tour);
  return <AnimatePresence>{step !== null && STEPS[step] && <TourLayer key="tour" step={step} />}</AnimatePresence>;
}

function TourLayer({ step }: { step: number }) {
  const s = STEPS[step];
  const setStep = useApp((x) => x.setTourStep);
  const endTour = useApp((x) => x.endTour);
  const openSettings = useApp((x) => x.openSettings);
  const still = !!useReducedMotion();
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [rect, setRect] = useState<Box | null>(null);
  const [found, setFound] = useState<{ step: number; status: "wait" | "ok" | "none" }>({ step, status: "wait" });
  const status = found.step === step ? found.status : "wait";
  const [shown, setShown] = useState(false);
  const [ch, setCh] = useState(196);
  const elRef = useRef<HTMLElement | null>(null);
  const wordRef = useRef<string | null>(null);
  const fromView = useRef(viewOf(s));

  const find = useCallback((): HTMLElement | null => {
    if (s.target === "word") {
      const page = document.querySelector('[data-tour="page"]');
      if (!page) return null;
      if (wordRef.current) {
        const el = page.querySelector<HTMLElement>(`.w[data-i="${wordRef.current}"]`);
        if (el && visible(el)) return el;
      }
      const el = pickWord(page);
      wordRef.current = el?.dataset.i ?? null;
      return el;
    }
    for (const el of document.querySelectorAll<HTMLElement>(s.target)) {
      if (visible(el)) return el;
    }
    return null;
  }, [s]);

  useEffect(() => {
    const moved = fromView.current !== viewOf(s);
    if (moved) setRect(null);
    let raf = 0;
    let seen = performance.now();
    let asked = -Infinity;
    const grace = step === 0 || moved ? 3000 : 900;

    const tick = () => {
      const now = performance.now();
      if (s.word && wordRef.current !== null && now - asked > 500 && !document.querySelector('[data-tour="status"]')) {
        asked = now;
        window.dispatchEvent(new CustomEvent("milah:tour-word", { detail: Number(wordRef.current) }));
      }
      const el = find();
      elRef.current = el;
      if (el) {
        const r = el.getBoundingClientRect();
        const next = { x: r.left, y: r.top, w: r.width, h: r.height };
        setRect((p) =>
          p &&
          Math.abs(p.x - next.x) < 0.5 &&
          Math.abs(p.y - next.y) < 0.5 &&
          Math.abs(p.w - next.w) < 0.5 &&
          Math.abs(p.h - next.h) < 0.5
            ? p
            : next,
        );
        setFound((f) => (f.step === step && f.status === "ok" ? f : { step, status: "ok" }));
        seen = now;
      } else if (now - seen > grace) {
        setFound((f) => (f.step === step && f.status === "none" ? f : { step, status: "none" }));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step, s, find]);

  useEffect(() => {
    if (status !== "wait") setShown(true);
  }, [status]);

  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const ro = useRef<ResizeObserver | null>(null);
  const cardRef = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    setCh(el.offsetHeight);
    ro.current = new ResizeObserver(() => setCh(el.offsetHeight));
    ro.current.observe(el);
  }, []);

  const go = useCallback(
    (n: number) => {
      if (s.id === "player") window.dispatchEvent(new Event("milah:pause"));
      if (n >= STEPS.length) {
        show("reader");
        endTour();
      } else if (n >= 0) {
        fromView.current = viewOf(s);
        show(viewOf(STEPS[n]));
        setStep(n);
      }
    },
    [s, endTour, setStep],
  );

  const quit = useCallback(() => {
    window.dispatchEvent(new Event("milah:pause"));
    show("reader");
    endTour();
  }, [endTour]);

  const openSyncSettings = useCallback(() => {
    window.dispatchEvent(new Event("milah:pause"));
    endTour();
    openSettings("backup");
  }, [endTour, openSettings]);

  const lit = status !== "none" && !!rect;
  const waiting = !!s.wait && status === "ok" && lit;

  useEffect(() => {
    if (!waiting) return;
    let timer = 0;
    const onUp = (e: PointerEvent) => {
      const el = elRef.current;
      if (el && e.target instanceof Node && el.contains(e.target)) {
        timer = window.setTimeout(() => go(step + 1), 420);
      }
    };
    window.addEventListener("pointerup", onUp, true);
    return () => {
      window.removeEventListener("pointerup", onUp, true);
      window.clearTimeout(timer);
    };
  }, [waiting, step, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) return;
      e.stopPropagation();
      const onButton = !!(e.target as HTMLElement).closest?.("button");
      if (e.key === "Escape") {
        e.preventDefault();
        quit();
      } else if ((e.key === "ArrowRight" || (e.key === "Enter" && !onButton)) && !waiting) {
        e.preventDefault();
        go(step + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        go(step - 1);
      } else if (e.key === " " && !onButton) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [go, quit, step, waiting]);

  const pad = s.pad ?? 8;
  const hole = lit && rect ? { x: rect.x - pad, y: rect.y - pad, w: rect.w + 2 * pad, h: rect.h + 2 * pad } : null;
  const cw = Math.min(340, vp.w - 32);
  const pos = hole
    ? placeCard(hole, vp.w, vp.h, cw, ch, s.side)
    : { x: (vp.w - cw) / 2, y: Math.max(16, (vp.h - ch) / 2) };
  const open = (s.pass || s.wait) && hole;
  const isLast = step === STEPS.length - 1;
  const spring = still ? { duration: 0 } : { type: "spring" as const, stiffness: 320, damping: 34 };

  return (
    <motion.div
      className="tour"
      initial={{ opacity: 0 }}
      animate={{ opacity: shown ? 1 : 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: still ? 0 : 0.22 }}
    >
      <motion.div
        className={`tour-hole ${waiting ? "wait" : ""}`}
        initial={false}
        animate={
          hole
            ? { x: hole.x, y: hole.y, width: hole.w, height: hole.h, borderRadius: s.radius ?? 14 }
            : { x: vp.w / 2, y: vp.h / 2, width: 0, height: 0, borderRadius: 24 }
        }
        transition={spring}
      >
        <span className={`tour-ring ${hole ? "on" : ""}`} />
      </motion.div>

      {open ? (
        <>
          <div className="tour-block" style={{ left: 0, top: 0, width: vp.w, height: Math.max(0, hole.y) }} />
          <div className="tour-block" style={{ left: 0, top: hole.y + hole.h, width: vp.w, height: Math.max(0, vp.h - hole.y - hole.h) }} />
          <div className="tour-block" style={{ left: 0, top: hole.y, width: Math.max(0, hole.x), height: hole.h }} />
          <div className="tour-block" style={{ left: hole.x + hole.w, top: hole.y, width: Math.max(0, vp.w - hole.x - hole.w), height: hole.h }} />
        </>
      ) : (
        <div className="tour-block" style={{ inset: 0 }} />
      )}

      <AnimatePresence mode="wait">
        {status !== "wait" && (
          <motion.div
            key={step}
            ref={cardRef}
            className="tour-card"
            role="dialog"
            aria-modal="true"
            aria-label={t("Visite guidée", "Guided tour")}
            style={{ left: pos.x, top: pos.y, width: cw }}
            initial={still ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
            transition={{ duration: still ? 0 : 0.18, ease: EASE }}
          >
            <div className="tour-progress">
              <span className="tour-step-count num">
                {step + 1} / {STEPS.length}
              </span>
              <span className="tour-bars" aria-hidden="true">
                {STEPS.map((item, idx) => (
                  <i key={item.id} className={idx < step ? "done" : idx === step ? "on" : ""} />
                ))}
              </span>
              <button type="button" className="tour-close" onClick={quit} aria-label={t("Fermer la visite", "Close tour")} title={t("Fermer", "Close")}>
                <Icon name="close" size={14} stroke={1.7} />
              </button>
            </div>

            <StepText step={s} found={status === "ok"} />

            <div className="tour-foot">
              {step > 0 ? (
                <button type="button" className="btn sm ghost" onClick={() => go(step - 1)}>
                  {t("Retour", "Back")}
                </button>
              ) : (
                <button type="button" className="tour-skip" onClick={quit}>
                  {t("Passer", "Skip")}
                </button>
              )}

              <span className="tour-foot-actions">
                {isLast ? (
                  <>
                    <button type="button" className="btn sm soft" onClick={openSyncSettings}>
                      {t("Réglages", "Open Settings")}
                    </button>
                    <button type="button" className="btn sm primary" onClick={quit} autoFocus>
                      {t("Lire", "Start reading")}
                    </button>
                  </>
                ) : waiting ? (
                  <button type="button" className="btn sm soft" onClick={() => go(step + 1)}>
                    {t("Suivant", "Next")}
                  </button>
                ) : (
                  <button type="button" className="btn sm primary" onClick={() => go(step + 1)} autoFocus>
                    {t("Suivant", "Next")} <Icon name="forward" size={13} stroke={2} />
                  </button>
                )}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function StepText({ step, found }: { step: Step; found: boolean }) {
  let title = "";
  let body: ReactNode = null;

  switch (step.id) {
    case "page":
      title = t("Lisez par couleur", "Read by color");
      body = (
        <>
          <p>
            {t(
              "Les mots bleus sont nouveaux, les mots ambrés sont en cours d'apprentissage, et les mots connus s'effacent dans le texte.",
              "Blue words are new, amber words are learning, and known words fade into clean prose.",
            )}
          </p>
          <span className="tour-legend">
            <span><i className="sw s0" /> {t("Nouveau", "New")}</span>
            <span><i className="sw s1" /> {t("Apprentissage", "Learning")}</span>
            <span><i className="sw s4" /> {t("Connu", "Known")}</span>
          </span>
        </>
      );
      break;
    case "word":
      title = t("Touchez un mot", "Tap any word");
      body = found ? (
        <>
          <p>
            {t(
              "Cliquez sur le mot encadré pour voir son sens exact dans cette phrase.",
              "Click the highlighted word to see its exact meaning in this sentence.",
            )}
          </p>
          <span className="tour-tap">
            <i className="tour-dot" /> {t("Cliquez sur le mot encadré", "Click the highlighted word")}
          </span>
        </>
      ) : (
        <p>
          {t(
            "Cliquez sur n'importe quel mot bleu pour afficher son sens instantanément.",
            "Click any blue word to see its meaning right away.",
          )}
        </p>
      );
      break;
    case "panel":
      title = t("Le sens en contexte", "Meaning in context");
      body = (
        <p>
          {t(
            "Le dictionnaire hors ligne répond tout de suite ; l'IA choisit le sens exact dans la phrase. Glissez sur plusieurs mots pour traduire une expression, ou changez son statut ici.",
            "Offline dictionaries work immediately; AI picks the exact sense in this sentence. Drag across words for a phrase, or mark it Learning or Known here.",
          )}
        </p>
      );
      break;
    case "display":
      title = t("La page à votre goût", "Make the page yours");
      body = (
        <p>
          {t(
            "Ouvrez « Aa » pour choisir le thème (Clair, Papier ou Sombre), la police, les traductions sous les mots ou la mise en page.",
            "Open Aa to switch between Light, Paper, and Dark themes, adjust typography, show inline glosses, or toggle scroll and pages.",
          )}
        </p>
      );
      break;
    case "player":
      title = t("Écoutez en lisant", "Listen as you read");
      body = (
        <p>
          {t(
            "Appuyez sur Lecture pour suivre chaque mot prononcé en rythme. Les podcasts et vidéos importés s'alignent sur leur voix originale.",
            "Press Play to follow each word in sync with audio. Imported podcasts and videos highlight along with the speaker’s voice.",
          )}
        </p>
      );
      break;
    case "finish":
      title = t("Terminez la page", "Finish the page");
      body = (
        <p>
          {t(
            "Les mots bleus que vous n'avez pas touchés rejoignent automatiquement vos mots connus. Votre vocabulaire grandit sans effort.",
            "Untapped blue words automatically join your Known vocabulary when you finish a page—no manual bookkeeping needed.",
          )}
        </p>
      );
      break;
    case "dock":
      title = t("Bibliothèque et import", "Library & import");
      body = (
        <p>
          {t(
            "Changez de vue ou de langue depuis le dock, puis cliquez sur « + Importer » (ou glissez un fichier) pour ajouter des livres, articles, podcasts ou vidéos YouTube.",
            "Switch views or languages from the dock, and click + Import (or drop any file) to add EPUBs, PDFs, articles, podcasts, or YouTube links.",
          )}
        </p>
      );
      break;
    case "settings":
      title = t("Réglages, IA et iPhone", "Settings, AI & iPhone sync");
      body = (
        <p>
          {t(
            "Configurez ChatGPT ou un modèle hors ligne, personnalisez vos préférences et connectez votre iPhone par QR code dans Réglages › Sauvegarde et synchro. Rejouez cette visite dans À propos.",
            "Connect ChatGPT or an offline model, tune reading options, and pair your iPhone with a QR code in Settings › Backup & sync. Replay this tour anytime in About.",
          )}
        </p>
      );
      break;
  }

  return (
    <div className="tour-text">
      <h3>{title}</h3>
      {body}
    </div>
  );
}

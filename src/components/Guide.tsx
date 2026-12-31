import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { count, t } from "../lib/i18n";
import { useApp } from "../lib/store";
import { useOnline } from "../lib/online";
import { shortName } from "../lib/writers";
import type { LangCode, ModelRow } from "../lib/types";
import { Icon, type IconName } from "./Icon";
import { Sheet } from "./ui";

/* Le petit guide : quatre cartes illustrées pour comprendre Milah en une minute
   (le principe, toucher puis tourner la page, la lanterne, les modèles d'IA). */

const EASE = [0.16, 1, 0.3, 1] as const;

/** Phrase des scènes : la lumière du matin entre dans la chambre, dans la langue étudiée si possible. */
export interface Sample {
  text: string;
  /** statut de chaque mot : 0 nouveau, 1 à 3 en apprentissage, 4 connu */
  st: number[];
  /** mot nouveau touché dans la deuxième scène, et son sens en contexte */
  tap: number;
  fr: string;
  en: string;
}

const SAMPLES: Partial<Record<LangCode, Sample>> = {
  it: { text: "La luce del mattino entra piano nella stanza.", st: [4, 2, 4, 0, 4, 0, 4, 0], tap: 5, fr: "doucement", en: "softly" },
  es: { text: "La luz de la mañana entra despacio en la habitación.", st: [4, 2, 4, 4, 0, 4, 0, 4, 4, 0], tap: 6, fr: "lentement", en: "slowly" },
  de: { text: "Das Morgenlicht fällt leise ins Zimmer.", st: [4, 0, 2, 0, 4, 0], tap: 3, fr: "doucement", en: "softly" },
  pt: { text: "A luz da manhã entra devagar no quarto.", st: [4, 2, 4, 0, 4, 0, 4, 0], tap: 5, fr: "lentement", en: "slowly" },
  ru: { text: "Утренний свет тихо входит в комнату.", st: [0, 2, 0, 4, 4, 0], tap: 2, fr: "doucement", en: "quietly" },
  fr: { text: "La lumière du matin entre doucement dans la chambre.", st: [4, 2, 4, 0, 4, 0, 4, 4, 0], tap: 5, fr: "sans bruit", en: "gently" },
  en: { text: "The morning light drifts softly into the room.", st: [4, 0, 2, 0, 4, 4, 4, 0], tap: 3, fr: "glisse", en: "floats gently" },
};

/** La phrase d'exemple de la langue étudiée, sinon l'italienne. */
export function sampleFor(lang: LangCode): { lang: LangCode; sample: Sample } {
  return SAMPLES[lang] ? { lang, sample: SAMPLES[lang]! } : { lang: "it", sample: SAMPLES.it! };
}

const WORD = /([\p{L}\p{M}\p{N}]+)/u;

/** Découpe une phrase en morceaux : mots aux indices impairs, le reste entre eux. */
export function splitWords(text: string): string[] {
  return text.split(WORD);
}

/** La phrase d'exemple, mot par mot ; `word` dessine chaque mot selon la scène. */
function Line({ sample, lang, word }: { sample: Sample; lang: LangCode; word(i: number, text: string): ReactNode }) {
  const parts = useMemo(() => splitWords(sample.text), [sample]);
  let n = -1;
  return (
    <p className="g-line" lang={lang}>
      {parts.map((p, k) => (k % 2 ? <Fragment key={k}>{word(++n, p)}</Fragment> : p))}
    </p>
  );
}

/** 1. Les couleurs : la page s'éclaire à mesure que les mots deviennent familiers. */
function SceneLight({ sample, lang, still }: { sample: Sample; lang: LangCode; still: boolean }) {
  const [lit, setLit] = useState(still ? sample.st.length : 0);
  useEffect(() => {
    if (still) return;
    let k = 0;
    let tick = 0;
    const start = window.setTimeout(() => {
      tick = window.setInterval(() => {
        setLit(++k);
        if (k >= sample.st.length) window.clearInterval(tick);
      }, 230);
    }, 650);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(tick);
    };
  }, [sample, still]);

  return (
    <div className="g-scene">
      <Line
        sample={sample}
        lang={lang}
        word={(i, w) => {
          const s = i < lit ? sample.st[i] : 0;
          return <span className={`g-w s${s} ${s === 4 && !still ? "flash" : ""}`}>{w}</span>;
        }}
      />
      <div className="g-legend">
        <span>
          <i className="sw s0" /> {t("Nouveau", "New")}
        </span>
        <span>
          <i className="sw s1" /> {t("En apprentissage", "Learning")}
        </span>
        <span>
          <i className="sw s4" /> {t("Connu", "Known")}
        </span>
      </div>
    </div>
  );
}

/** 2. On touche un mot inconnu, puis on termine la page : les mots bleus restants deviennent connus. */
function SceneTap({ sample, lang, still }: { sample: Sample; lang: LangCode; still: boolean }) {
  // 0 : la page ; 1 : un mot touché, son sens s'affiche ; 2 : « Terminer la page »
  const [phase, setPhase] = useState(still ? 1 : 0);
  const [loop, setLoop] = useState(0);
  useEffect(() => {
    if (still) return;
    const steps = [
      window.setTimeout(() => setPhase(1), 900),
      window.setTimeout(() => setPhase(2), 3900),
      window.setTimeout(() => {
        setPhase(0);
        setLoop((l) => l + 1);
      }, 7600),
    ];
    return () => steps.forEach((s) => window.clearTimeout(s));
  }, [loop, still]);

  const rest = sample.st.filter((s, i) => s === 0 && i !== sample.tap).length;
  let order = 0;

  return (
    <motion.div key={loop} className="g-scene" initial={{ opacity: loop ? 0 : 1 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
      <Line
        sample={sample}
        lang={lang}
        word={(i, w) => {
          if (i === sample.tap) {
            return (
              <span className={`g-w s${phase >= 1 ? 1 : 0} ${phase === 1 ? "sel tap" : ""}`}>
                {w}
                <AnimatePresence>
                  {phase === 1 && (
                    <motion.span
                      className="g-bubble"
                      style={{ x: "-50%" }}
                      initial={{ opacity: 0, y: 6, scale: 0.92 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4 }}
                      transition={{ type: "spring", stiffness: 420, damping: 28, delay: still ? 0 : 0.25 }}
                    >
                      <Icon name="sparkle" size={12} /> {t(sample.fr, sample.en)}
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
            );
          }
          const fresh = sample.st[i] === 0;
          const d = fresh ? order++ * 0.18 : 0;
          return (
            <span className={`g-w s${fresh && phase === 2 ? 4 : sample.st[i]} ${fresh && phase === 2 ? "flash" : ""}`} style={{ "--d": `${d}s` } as React.CSSProperties}>
              {w}
            </span>
          );
        }}
      />
      <div className="g-finish">
        <span className={`g-finish-btn ${phase === 2 ? "press" : ""}`}>
          <Icon name="check" size={13} stroke={2.2} /> {t("Terminer la page", "Finish page")}
        </span>
        <AnimatePresence>
          {phase === 2 && (
            <motion.span
              className="g-gain"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ delay: 0.5, duration: 0.5, ease: EASE }}
            >
              +{count(rest, "mot connu", "mots connus", "known word", "known words")}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

/** 3. La lanterne glisse sur chaque mot prononcé. */
function SceneListen({ sample, lang, still }: { sample: Sample; lang: LangCode; still: boolean }) {
  const n = sample.st.length;
  // k : mot atteint (au-delà de n : trois temps de silence) ; pass : passage en cours
  const [{ k, pass }, setPos] = useState({ k: still ? 2 : -2, pass: 0 });
  useEffect(() => {
    if (still) return;
    const tick = window.setInterval(() => setPos((p) => (p.k + 1 >= n + 3 ? { k: -1, pass: p.pass + 1 } : { k: p.k + 1, pass: p.pass })), 440);
    return () => window.clearInterval(tick);
  }, [n, still]);
  const at = k >= 0 && k < n ? k : -1;

  return (
    <div className="g-scene">
      <Line
        sample={sample}
        lang={lang}
        word={(i, w) => (
          // la page de la scène précédente, une fois terminée
          <span className={`g-w s${i === sample.tap ? 1 : sample.st[i] || 4}`}>
            {at === i && (
              <motion.span
                // un passage = une lanterne neuve : elle ne revient pas en glissant de la fin au début
                layoutId={`g-lantern-${pass}`}
                className="g-lantern"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ type: "spring", stiffness: 520, damping: 42, mass: 0.6 }}
              />
            )}
            {w}
          </span>
        )}
      />
      <div className="g-player" aria-hidden="true">
        <span className="g-play">
          <Icon name={at >= 0 ? "pause" : "play"} size={13} />
        </span>
        <span className="g-track">
          <i style={{ width: `${((at >= 0 ? at + 1 : k >= n ? n : 0) / n) * 100}%` }} />
        </span>
        <span className={`g-wave ${at >= 0 ? "on" : ""}`}>
          <i />
          <i />
          <i />
          <i />
        </span>
      </div>
    </div>
  );
}

interface Role {
  kind: ModelRow["kind"];
  icon: IconName;
  name: string;
  model: string;
  what: string;
  ready: string;
  optional: boolean;
}

export const roles = (): Role[] => [
  {
    kind: "llm",
    icon: "sparkle",
    name: t("Le traducteur", "Contextual AI"),
    model: "ChatGPT Plus or Qwen3.5",
    what: t("Le sens de chaque mot dans sa phrase, et le chat.", "Contextual word meanings, Word Tutor insights, and Reader Chat."),
    ready: t("Prêt", "Ready"),
    optional: false,
  },
  {
    kind: "asr",
    icon: "wave",
    name: t("L'oreille", "The ear"),
    model: "Whisper",
    what: t("Écoute l'audio et situe chaque mot dans le temps.", "Listens to audio and places each word in time."),
    ready: t("Prête", "Ready"),
    optional: false,
  },
  {
    kind: "asrtext",
    icon: "edit",
    name: t("La plume", "The pen"),
    model: "Qwen3-ASR · Parakeet",
    what: t("Écrit plus fidèlement ce que l'oreille entend.", "Writes down what the ear hears, more faithfully."),
    ready: t("Prête", "Ready"),
    optional: true,
  },
  {
    kind: "tts",
    icon: "speaker",
    name: t("La voix", "The voice"),
    model: "Supertonic",
    what: t("Prononce les mots et lit vos leçons à voix haute.", "Pronounces words and reads your lessons aloud."),
    ready: t("Prête", "Ready"),
    optional: true,
  },
];

/** 4. Quatre modèles, quatre rôles, tous sur ce Mac. */
function SceneModels({ still }: { still: boolean }) {
  const models = useApp((s) => s.models);
  const online = useOnline();
  return (
    <div className="g-scene models">
      <div className="g-roles">
        {roles().map((r, i) => {
          // traduction confiée à l'IA en ligne : son nom, et prête si la clé est là
          const remote = r.kind === "llm" && online.words;
          const installed = remote ? online.ready : models.some((m) => m.kind === r.kind && m.installed);
          // la plume : Qwen3-ASR, Parakeet, ou ceux qui sont installés
          const pens = models.filter((m) => m.kind === "asrtext" && m.installed).map(shortName);
          const model = r.kind === "asrtext" && pens.length ? pens.join(" · ") : r.model;
          return (
            <motion.div
              key={r.kind}
              className="g-role"
              initial={still ? false : { opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: 0.15 + i * 0.09, duration: 0.55, ease: EASE }}
            >
              <span className="ic">
                <Icon name={r.icon} size={16} />
              </span>
              <span className="body">
                <span className="head">
                  <strong>{r.name}</strong>
                  <span className="model">{remote ? t(`${online.provider.name} · en ligne`, `${online.provider.name} · online`) : model}</span>
                </span>
                <span className="what">{r.what}</span>
                <span className={`state ${installed ? "ok" : ""}`}>
                  <i />
                  {installed ? r.ready : r.optional ? t("Facultatif", "Optional") : t("À installer", "To install")}
                </span>
              </span>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

/** 5. Settings & iPhone sync overview. */
function SceneSync() {
  const items: { icon: IconName; title: string; desc: string }[] = [
    { icon: "settings", title: "Settings by category", desc: "General, Languages & Voice, Content & Import, AI & Models, and Data." },
    { icon: "cloud", title: "Private iPhone sync", desc: "Scan a QR code from Settings › Backup & sync to read offline on your iPhone." },
    { icon: "book", title: "Always in step", desc: "Books, preloaded translations, vocabulary colors, and reading position stay synced." },
  ];
  return (
    <div className="g-scene models">
      <div className="g-roles">
        {items.map((item) => (
          <div key={item.title} className="g-role">
            <span className="ic">
              <Icon name={item.icon} size={16} />
            </span>
            <span className="body">
              <span className="head">
                <strong>{item.title}</strong>
              </span>
              <span className="what">{item.desc}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface Card {
  title: string;
  body: string;
  note?: string;
  action?: { label: string; tab: "ai" | "backup" };
}

const cards = (): Card[] => [
  {
    title: t("Lisez ce qui vous plaît", "Read what you love"),
    body: t(
      "Chaque mot porte une couleur : bleu s'il est nouveau, ambré pendant que vous l'apprenez, sans couleur une fois connu. Plus vous lisez, plus la page s'éclaire.",
      "Every word wears a color: blue when it's new, amber while you're learning it, plain once you know it. The more you read, the brighter the page.",
    ),
  },
  {
    title: t("Touchez, puis tournez la page", "Tap, then turn the page"),
    body: t(
      "Touchez un mot inconnu : le dictionnaire et l'IA vous donnent son sens dans cette phrase précise. Terminez la page : les mots bleus que vous n'avez pas touchés, vous les avez compris, ils deviennent connus.",
      "Tap a word you don't know: the dictionary and the AI give you its meaning in this very sentence. Finish the page: the blue words you didn't tap, you understood, so they become known.",
    ),
  },
  {
    title: "Listen as you read",
    body: "Each spoken word highlights in sync with the audio so you read and listen together. Import a book, an article, a podcast, or a YouTube video—Milah turns it into a lesson.",
  },
  {
    title: t("Modèles d’IA", "AI models: ChatGPT Plus & local"),
    body: t(
      "Connectez votre abonnement ChatGPT Plus ou téléchargez un modèle local.",
      "Connect a ChatGPT Plus or Pro subscription (recommended) for the sharpest contextual meanings and Tutor insights, or download a free local model to work completely offline.",
    ),
    note: t(
      "Vous pouvez aussi connecter vos propres clés API ou changer de moteur par fonction.",
      "You can mix and match engines per feature—or add other API providers—anytime in Settings → AI & models.",
    ),
    action: { label: t("Voir les modèles", "See models"), tab: "ai" },
  },
  {
    title: "Settings & iPhone sync",
    body: "Tune appearance, languages, voices, and AI models in Settings. Ready to read away from your Mac? Pair your iPhone with a single QR code in Backup & sync—your library and translations work offline right from your Home Screen.",
    note: "Takes about two minutes to set up on your own free Cloudflare account.",
    action: { label: "Open Backup & sync", tab: "backup" },
  },
];

export function Guide() {
  const open = useApp((s) => s.guide);
  const close = useApp((s) => s.closeGuide);
  const openSettings = useApp((s) => s.openSettings);
  const lang = useApp((s) => s.lang());
  const still = !!useReducedMotion();
  const [card, setCard] = useState(0);
  const list = cards();
  const last = card === list.length - 1;
  // la langue étudiée si elle a sa phrase d'exemple, sinon l'italien
  const { lang: sampleLang, sample } = sampleFor(lang);

  useEffect(() => {
    if (open !== null) {
      setCard(open);
    }
  }, [open]);

  const goTo = (i: number) => {
    if (i < 0 || i >= list.length || i === card) return;
    setCard(i);
  };
  const next = () => (last ? close() : goTo(card + 1));

  // le guide est modal : le lecteur (flèches, Entrée, Espace) n'entend rien pendant ce temps
  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const onButton = !!(e.target as HTMLElement).closest?.("button");
      if (e.key === "ArrowRight" || (e.key === "Enter" && !onButton)) {
        e.preventDefault();
        e.stopPropagation();
        next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        goTo(card - 1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const openTab = (tab: "ai" | "backup") => {
    close();
    openSettings(tab);
  };

  const c = list[card];
  const footer = (
    <>
      <div className="guide-dots" role="group" aria-label={t("Cartes du guide", "Guide cards")}>
        {list.map((item, index) => (
          <button key={item.title} type="button" aria-pressed={index === card} aria-label={item.title} title={item.title} onClick={() => goTo(index)} />
        ))}
      </div>
      <button className="btn sm ghost" onClick={card > 0 ? () => goTo(card - 1) : close}>
        {card > 0 ? t("Retour", "Back") : t("Passer", "Skip")}
      </button>
      <button className="btn sm primary" onClick={next}>
        {last ? t("Terminé", "Done") : t("Suivant", "Next")}
        <Icon name={last ? "check" : "forward"} size={14} />
      </button>
    </>
  );

  return (
    <Sheet open={open !== null} onClose={close} title={t("Guide de Milah", "Milah guide")} width={640} footer={footer}>
      <div className="guide-stage">
        <div key={card} className="guide-scene-wrap">
          {card === 0 && <SceneLight sample={sample} lang={sampleLang} still={still} />}
          {card === 1 && <SceneTap sample={sample} lang={sampleLang} still={still} />}
          {card === 2 && <SceneListen sample={sample} lang={sampleLang} still={still} />}
          {card === 3 && <SceneModels still={still} />}
          {card === 4 && <SceneSync />}
        </div>
      </div>
      <div className="guide-text">
        <h3>{c.title}</h3>
        <p>{c.body}</p>
        {c.note && (
          <p className="note">
            {c.note}{" "}
            {c.action && (
              <button className="guide-more" onClick={() => openTab(c.action!.tab)}>
                {c.action.label} <Icon name="forward" size={12} />
              </button>
            )}
          </p>
        )}
      </div>
    </Sheet>
  );
}

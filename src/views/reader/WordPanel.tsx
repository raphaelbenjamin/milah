import { ToolButton } from "../../presentation/WindowControls";
import { ExplanationParts, ReaderExplain } from "./ReaderExplain";
import { displayText } from "../../lib/tokenize";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { api, errorText, isNoModel } from "../../lib/api";
import { useOnline } from "../../lib/online";
import { t } from "../../lib/i18n";
import { preparePronunciation, pronounce } from "../../lib/pronounce";
import { useApp } from "../../lib/store";
import type { DictEntry, DictResult, Explanation, LangCode, PassageChunk, Status, Term, WordAnswer } from "../../lib/types";
import { pendingTranslation, requestWordPreload } from "./pagePreload";
import { loadReaderDictionary } from "./dictionaryLookup";
import {
  buildSentenceCacheKey,
  buildWordCacheKey,
  readerTranslationCache,
} from "./translationCache";

export interface Selection {
  /** texte affiché (mot ou expression) */
  surface: string;
  /** clé du terme */
  key: string;
  /** phrase de contexte */
  sentence: string;
  /** bornes de la sélection dans la phrase (pour la surligner) */
  before: string;
  after: string;
  isPhrase: boolean;
  /** nombre de mots sélectionnés */
  words: number;
  /** indice du premier jeton (pour lire depuis ce mot) */
  tokenIndex: number;
  /** expression enregistrée qui contient ce mot, s'il y en a une */
  phrase?: { key: string; a: number; b: number; surface: string; translation: string } | null;
}

/** Une expression compte 8 mots au plus ; au-delà, la sélection est un passage : traduit, pas enregistré. */
export const EXPR_MAX_WORDS = 8;
/** Jusqu'à 5 mots, l'IA donne le sens en contexte ; au-delà, elle traduit le passage entier. */
const SENSE_MAX_WORDS = 5;

/** Une sélection de quelques mots peut être une entrée du dictionnaire (« zum Beispiel »,
 *  « học sinh ») ; en japonais, découpé caractère par caractère, un mot entier. */
const dictLookable = (lang: LangCode, sel: Selection) => !sel.isPhrase || sel.words <= (lang === "ja" ? 10 : lang === "zh" ? 6 : 4);

const statusOpts = (): { s: Status; label: string; sw: string }[] => [
  { s: 1, label: "1", sw: "var(--w-l1)" },
  { s: 2, label: "2", sw: "var(--w-l2)" },
  { s: 3, label: "3", sw: "var(--w-l3)" },
  { s: 4, label: t("Connu", "Known"), sw: "var(--ok)" },
];

interface Props {
  preparedExplanation?: Explanation;
  preparedTranslation?: WordAnswer;
  shareWordRequest?: boolean;
  localWordLookup?: boolean;
  batchLookup?: boolean;
  passageChunk?: PassageChunk;
  onSaveClip?: (definition: string) => void;
  lang: LangCode;
  sel: Selection | null;
  term: Term | undefined;
  onStatus(key: string, status: number): void;
  onTranslation(key: string, translation: string, note: string, sentence: string, automatic?: boolean): void;
  /** ouvre l'expression enregistrée [a, b] */
  onSelectPhrase(a: number, b: number): void;
  onClose(): void;
}

function DictionaryDefinitions({ dict, lang, surface, onGloss }: {
  dict: DictResult;
  lang: LangCode;
  surface: string;
  onGloss: (gloss: string) => void;
}) {
  const [selectedPart, setSelectedPart] = useState(0);
  const entries = dict.entries.filter((entry) => entry.glosses.some(Boolean));
  const first = entries[0];
  if (!first) return null;

  const glosses = (entry: DictEntry) => entry.glosses.filter(Boolean);
  const label = (entry: DictEntry) => (
    <div className="wp-dict-label">
      <bdi lang={lang}>{displayText(entry.word, lang)}</bdi>
      {entry.ipa && (lang === "zh" || lang === "ja") && <bdi lang={lang === "zh" ? "zh-Latn" : lang}>{entry.ipa}</bdi>}
      {entry.pos && lang !== "zh" && <span>{entry.pos}</span>}
    </div>
  );
  const meaning = (gloss: string) => (
    <button className="wp-dict-gloss" type="button" onClick={() => onGloss(gloss)} title={t("Utiliser comme ma traduction", "Use as my translation")}>
      {gloss}
    </button>
  );
  const preferred = glosses(first);
  const alternatives = preferred.length > 1 || entries.length > 1;
  const part = entries[selectedPart] ?? first;

  return (
    <section className="wp-block wp-dictionary">
      <span className="eyebrow">{dict.breakdown ? t("Éléments de l’expression", "Phrase parts") : t("Dictionnaire", "Dictionary")}</span>
      {dict.breakdown ? (
        <>
          <div className="wp-dict-parts" dir={lang === "he" ? "rtl" : "ltr"} role="group" aria-label={t("Éléments de l’expression", "Phrase parts")}>
            {entries.map((entry, index) => (
              <button key={index} type="button" aria-pressed={part === entry} onClick={() => setSelectedPart(index)} lang={lang}>
                {displayText(entry.word, lang)}
              </button>
            ))}
          </div>
          <div className="wp-dict-entry" aria-live="polite">
            {label(part)}
            {glosses(part).map((gloss, index) => <div className="wp-dict-part-gloss" key={index}>{gloss}</div>)}
          </div>
        </>
      ) : (
        <>
          {first.word !== surface.toLowerCase() && label(first)}
          {dict.form_note && first.word === dict.lemma && <bdi className="wp-dict-label">{dict.form_note}</bdi>}
          {meaning(preferred[0])}
          {alternatives && (
            <details className="wp-dict-more">
              <summary>{t("Autres sens", "Other meanings")}</summary>
              {preferred.slice(1).map((gloss, index) => <div key={index}>{meaning(gloss)}</div>)}
              {entries.slice(1).map((entry, index) => (
                <div className="wp-dict-entry" key={index}>
                  {label(entry)}
                  {glosses(entry).map((gloss, i) => <div key={i}>{meaning(gloss)}</div>)}
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}

export function WordPanel({ lang, sel, term, preparedExplanation, preparedTranslation, shareWordRequest, localWordLookup, batchLookup, passageChunk, onSaveClip, onStatus, onTranslation, onSelectPhrase, onClose }: Props) {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const openGuide = useApp((s) => s.openGuide);
  const guideSeen = settings.guide_seen === "1";
  const openSettings = useApp((s) => s.openSettings);
  const llmReady = useApp((s) => s.models.some((m) => m.kind === "llm" && m.installed));
  const llmDownloading = useApp((s) => s.models.some((m) => m.kind === "llm" && !!s.downloads[m.id] && !s.downloads[m.id].error));
  // traduction confiée à l'IA en ligne (Réglages › IA) : fournisseur et modèle font partie de la demande
  const online = useOnline();
  const onlineWords = online.words && !(localWordLookup && sel?.words === 1);
  const onlineKey = onlineWords ? `${online.provider.id}:${online.model}:${online.ready}` : "";
  const [dict, setDict] = useState<DictResult | null>(null);
  const [ai, setAi] = useState("");
  const [aiNote, setAiNote] = useState("");
  const [aiPreloaded, setAiPreloaded] = useState(false);
  const [aiState, setAiState] = useState<"idle" | "loading" | "stream" | "done" | "nomodel" | "error">("idle");
  const [aiError, setAiError] = useState("");
  const [slow, setSlow] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const reqId = useRef(0);
  const termRef = useRef(term);
  termRef.current = term;

  const key = sel?.key ?? "";
  const sentence = sel?.sentence ?? "";
  const surface = sel?.surface ?? "";
  const after = sel?.after ?? "";
  const localOnly = !!localWordLookup && sel?.words === 1;
  const batchOffset = batchLookup ? sel?.before.length : undefined;
  const batchModel = batchLookup ? settings.online_model_chatgpt_preload || settings.online_model_chatgpt : undefined;
  const canLookUp = !!sel && dictLookable(lang, sel);
  const engineCacheKey = localOnly
    ? `local:${settings.ui_lang ?? ""}:${settings.llm_model ?? ""}`
    : `${settings.ui_lang ?? ""}:${settings.llm_model ?? ""}:${onlineKey}:${batchModel ?? ""}`;

  useLayoutEffect(() => {
    setDict(null);
    if (!canLookUp) return;
    const client = api();
    return loadReaderDictionary(lang, () => client.dictLookup(lang, surface, after), (change) => client.dictListen(change), setDict);
  }, [canLookUp, lang, key, surface, after]);

  // IA à chaque nouvelle sélection (retour instantané depuis le cache mémoire ou préchargement)
  useLayoutEffect(() => {
    if (!sel) return;
    const id = ++reqId.current;
    const showWord = (answer: WordAnswer) => {
      setAi(answer.translation);
      setAiNote(answer.note);
      setAiPreloaded(!!answer.preloaded);
      setAiState("done");
      if (answer.translation && !termRef.current?.translation && (!sel.isPhrase || termRef.current)) {
        onTranslation(sel.key, answer.translation, answer.note, sel.sentence, true);
      }
    };
    if (preparedTranslation?.translation) {
      setAiError("");
      setSlow(false);
      showWord(preparedTranslation);
      return;
    }

    const isPassage = sel.words > SENSE_MAX_WORDS;
    const sentenceKey = buildSentenceCacheKey({ lang, selection: sel.surface, engineKey: engineCacheKey });
    const wordKey = buildWordCacheKey({
      lang,
      surface: sel.surface,
      sentence: sel.sentence,
      engineKey: engineCacheKey,
      batchOffset,
    });

    if (isPassage) {
      const hit = readerTranslationCache.getCachedSentence(sentenceKey);
      if (hit !== undefined) {
        setAiError("");
        setSlow(false);
        setAi(hit);
        setAiNote("");
        setAiPreloaded(false);
        setAiState("done");
        return;
      }
    } else {
      const hit = readerTranslationCache.getCachedWord(wordKey);
      if (hit) {
        setAiError("");
        setSlow(false);
        showWord(hit);
        return;
      }
    }

    setAi("");
    setAiNote("");
    setAiPreloaded(false);
    setAiError("");
    setAiState("loading");
    setSlow(false);
    const slowTimer = window.setTimeout(() => id === reqId.current && setSlow(true), 2500);

    const delayMs = onlineWords && online.provider.id === "chatgpt" ? 0 : 30;
    const t = window.setTimeout(async () => {
      let raw = "";
      try {
        // passage de plus de quelques mots : une traduction globale
        if (isPassage) {
          const res = await readerTranslationCache.dedupeSentence(sentenceKey, () =>
            api().aiSentence(lang, sel.surface, (piece) => {
              if (id !== reqId.current) return;
              raw += piece;
              setAi(raw);
              setAiState("stream");
            }),
          );
          if (id !== reqId.current) return;
          setAi(res);
          setAiState("done");
          // expression déjà enregistrée sans traduction : on la complète
          if (res && termRef.current && !termRef.current.translation) {
            onTranslation(sel.key, res, "", sel.sentence, true);
          }
          return;
        }
        const lookupOptions = { localOnly, batchOffset };
        const translateWord = () =>
          api().aiWord(
            lang,
            sel.surface,
            sel.sentence,
            (piece) => {
              if (id !== reqId.current) return;
              raw += piece;
              // « Sens : … » (français) ou « Meaning: … » (anglais)
              const line = raw.split("\n").find((l) => /^\s*(sens|meaning)/i.test(l)) ?? raw.split("\n")[0];
              setAi(line.replace(/^\s*(sens|meaning)\s*[:：]\s*/i, ""));
              setAiState("stream");
            },
            false,
            lookupOptions,
          );
        const res = await readerTranslationCache.dedupeWord(wordKey, () => {
          const pending = pendingTranslation(lang, sel.surface, sel.sentence, lookupOptions);
          if (pending) return pending;
          return shareWordRequest
            ? requestWordPreload(lang, sel.surface, sel.sentence, lookupOptions)
            : translateWord();
        });
        if (id !== reqId.current) return;
        showWord(res);
      } catch (e) {
        if (id !== reqId.current) return;
        if (isNoModel(e)) setAiState("nomodel");
        else if (String(e).includes("interrompu")) return;
        else {
          setAiState("error");
          setAiError(errorText(e));
        }
      }
    }, delayMs);
    return () => {
      reqId.current++;
      window.clearTimeout(t);
      window.clearTimeout(slowTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, surface, sentence, lang, llmReady, onlineKey, preparedTranslation, shareWordRequest, localOnly, batchOffset, batchModel, retryNonce]);

  // la prononciation se prépare dès le toucher : le haut-parleur répond aussitôt
  useEffect(() => {
    if (!surface) return;
    const t = window.setTimeout(() => preparePronunciation(surface, lang), 220);
    return () => window.clearTimeout(t);
  }, [surface, lang]);

  if (!sel) {
    return (
      <div className="wp-pane" aria-label={t("Détail du mot", "Word details")}>
        <div className="wp-scroll">
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 6 }}>
            <h2 className="display" style={{ fontSize: 28 }}>
              {t("Touchez un mot", "Tap a word")}
            </h2>
            <p className="muted" style={{ lineHeight: 1.55 }}>
              {t(
                "Sa traduction dans cette phrase précise s'affiche ici, calculée sur votre Mac. Glissez sur plusieurs mots pour traduire tout un passage ou créer une expression.",
                "Its translation in this exact sentence appears here, computed on your Mac. Drag across several words to translate a whole passage or create a phrase.",
              )}
            </p>
          </motion.div>
          {/* première visite : le petit guide se propose, une seule fois */}
          <AnimatePresence>
            {!guideSeen && (
              <motion.div
                className="guide-invite"
                initial={{ opacity: 0, y: 10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                transition={{ type: "spring", stiffness: 300, damping: 26, delay: 0.5 }}
              >
                <div className="update-head">
                  <span className="update-dot" />
                  <strong>{t("Nouveau dans Mila ?", "New to Mila?")}</strong>
                </div>
                <button className="icon-btn close" onClick={() => void setSetting("guide_seen", "1")} aria-label={t("Plus tard", "Later")}>
                  <Icon name="close" size={12} />
                </button>
                <p>{t("Le principe, la lanterne et les modèles d'IA en quatre images, le temps d'un café.", "The idea, the lantern and the AI models in four pictures, over a coffee.")}</p>
                <button className="btn sm primary" onClick={() => openGuide()}>
                  <Icon name="bulb" size={14} /> {t("Ouvrir le petit guide", "Open the short guide")}
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="wp-block" style={{ marginTop: "auto" }}>
            <span className="eyebrow">{t("Légende", "Legend")}</span>
            <div className="wp-legend">
              <div>
                <span className="sw" style={{ background: "var(--w-new)" }} />
                {t("Nouveau", "New")}
              </div>
              <div>
                <span className="sw" style={{ background: "linear-gradient(90deg, var(--w-l1), var(--w-l3))" }} />
                {t("En apprentissage (1 à 3)", "Learning (1 to 3)")}
              </div>
              <div>
                <span className="sw" style={{ boxShadow: "inset 0 0 0 1px var(--border-strong)" }} />
                {t("Connu", "Known")}
              </div>
            </div>
          </div>
          <div className="wp-block">
            <span className="eyebrow">{t("Raccourcis", "Shortcuts")}</span>
            <div className="shortcuts">
              <span><span className="kbd">A</span> <span className="kbd">D</span></span>
              <span>{t("Mot nouveau ou en apprentissage précédent ou suivant", "Previous or next New or Learning word")}</span>
              <span><span className="kbd">S</span></span>
              <span>{t("Consulter et apprendre le mot", "Look up and learn the word")}</span>
              <span><span className="kbd">W</span></span>
              <span>{t("Marquer comme connu", "Mark as Known")}</span>
              <span>
                <span className="kbd">←</span>
                <span className="kbd">→</span>
              </span>
              <span>{t("Mot précédent, suivant", "Previous, next word")}</span>
              <span>
                <span className="kbd">{t("Maj", "Shift")}</span>
                <span className="kbd">←</span>
                <span className="kbd">→</span>
              </span>
              <span>{t("Étendre la sélection", "Extend the selection")}</span>
              <span>
                <span className="kbd">1</span>
                <span className="kbd">2</span>
                <span className="kbd">3</span>
                <span className="kbd">K</span>
              </span>
              <span>{t("Statut du mot (K : connu)", "Word status (K: known)")}</span>
              <span>
                <span className="kbd">X</span>
              </span>
              <span>{t("Ignorer (nom propre…)", "Ignore (proper name…)")}</span>
              <span>
                <span className="kbd">{t("Espace", "Space")}</span>
              </span>
              <span>{t("Lecture, pause", "Play, pause")}</span>
              <span>
                <span className="kbd">↵</span>
              </span>
              <span>{t("Terminer la page", "Finish the page")}</span>
              <span>
                <span className="kbd">C</span>
              </span>
              <span>{t("Discuter de la leçon", "Chat about the lesson")}</span>
            </div>
          </div>
          {guideSeen && (
            <button className="guide-link" onClick={() => openGuide()}>
              <Icon name="bulb" size={14} /> {t("Comment marche Mila ?", "How does Mila work?")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const status = term?.status ?? 0;
  const pinyin = dict?.pinyin;

  return (
    <div className="wp-pane" aria-label={t("Détail du mot", "Word details")}>
      <div key={key} className="wp-scroll wp-lookup">
        <div>
          <div className="wp-word">
            <h2 className={sel.surface.length > 36 ? "long" : ""} lang={lang} dir="auto">
              {displayText(sel.surface, lang)}
              {pinyin && (
                <span className="wp-pinyin" lang="zh-Latn">
                  <span aria-hidden="true">·</span> {pinyin}
                </span>
              )}
            </h2>
            <div className="wp-word-actions">
              <ToolButton onClick={() => void pronounce(sel.surface, lang, settings[`voice_${lang}`])} aria-label={t("Prononcer", "Pronounce")} title={t("Prononcer", "Pronounce")}>
                <Icon name="speaker" size={16} />
              </ToolButton>
              <ToolButton onClick={onClose} aria-label={t("Fermer", "Close")} title={t("Fermer", "Close")}>
                <Icon name="close" size={15} />
              </ToolButton>
            </div>
          </div>
        </div>

        {sel.phrase && (
          <button className="wp-expr" onClick={() => onSelectPhrase(sel.phrase!.a, sel.phrase!.b)} title={t("Ouvrir l'expression", "Open the phrase")}>
            <span className="eyebrow">{t("Fait partie de l'expression", "Part of the phrase")}</span>
            <strong>{displayText(sel.phrase.surface, lang)}</strong>
            {sel.phrase.translation && <span className="wp-expr-tr">{sel.phrase.translation}</span>}
          </button>
        )}

        <div className="wp-block wp-sense" aria-busy={aiState === "loading" || aiState === "stream"}>
          {aiState === "nomodel" ? (
            <div className="wp-note" style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-start" }}>
              {llmDownloading
                ? t(
                    "Le modèle de traduction se télécharge. La traduction en contexte apparaîtra ici dès qu'il sera prêt.",
                    "The translation model is downloading. The translation in context will appear here as soon as it's ready.",
                  )
                : t(
                    "Installez un modèle local ou configurez un fournisseur dans les réglages.",
                    "Install a local model or set up a provider in Settings.",
                  )}
              {!llmDownloading && (
                <button className="btn sm soft" onClick={() => openSettings("ai")}>
                  {t("Installer un modèle", "Install a model")}
                </button>
              )}
            </div>
          ) : aiState === "error" ? (
            <div className="wp-note" style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-start" }}>
              {aiError}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn sm soft" onClick={() => setRetryNonce((n) => n + 1)}>
                  <Icon name="refresh" size={13} /> {t("Réessayer", "Retry")}
                </button>
                {onlineWords && (
                  <button className="btn sm soft" onClick={() => openSettings("ai")}>
                    {t("Réglages de l'IA", "AI settings")}
                  </button>
                )}
              </div>
            </div>
          ) : aiState === "loading" ? (
            <>
              <div className="skeleton" style={{ height: 28, width: "60%" }} />
              {slow && (
                <span className="muted" style={{ fontSize: 12.5 }}>
                  {onlineWords
                    ? t(`${online.provider.name} réfléchit… La réponse arrive d'Internet.`, `${online.provider.name} is thinking… The answer is coming over the Internet.`)
                    : t("L'IA locale s'éveille… La toute première fois, cela prend quelques secondes.", "The local AI is waking up… The very first time, it takes a few seconds.")}
                </span>
              )}
            </>
          ) : (
            <div className={`wp-ai ${aiState === "stream" ? "stream" : ""} ${sel.words > SENSE_MAX_WORDS ? "passage" : ""}`}>{ai || "—"}</div>
          )}
        </div>

        {passageChunk && (
          <div className="wp-chunk" aria-label={t("Traduction du groupe de mots", "Chunk translation")}>
            <strong lang={lang} dir="auto">{displayText(passageChunk.text, lang)}</strong>
            {!!passageChunk.parts?.length && <ExplanationParts parts={passageChunk.parts} lang={lang} />}
            <span className="wp-chunk-translation" lang="en">→ {passageChunk.translation}</span>
          </div>
        )}
        <details className="lookup-details"><summary>{t("Dictionnaire et outils", "Dictionary and tools")}</summary><div>
        <ReaderExplain key={JSON.stringify([lang, sel.surface, sel.sentence])} lang={lang} selection={sel.surface} sentence={sel.sentence} prepared={preparedExplanation} />
        {onSaveClip && <button className="btn sm soft" type="button" onClick={() => onSaveClip(aiState === "done" ? ai : "")}>
          <Icon name="speaker" size={15} /> {t("Enregistrer avec l’audio", "Save with audio")}
        </button>}

        {sel.isPhrase &&
          !term &&
          (sel.words <= EXPR_MAX_WORDS ? (
            <div className="wp-block">
              <button className="btn primary" style={{ alignSelf: "flex-start" }} onClick={() => onTranslation(sel.key, aiState === "done" ? ai : "", aiNote, sel.sentence)}>
                <Icon name="layers" size={15} /> {t("Créer l'expression", "Create the phrase")}
              </button>
              <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
                {t("Elle sera repérée dans toutes vos leçons, avec son niveau d'apprentissage.", "It will be spotted in all your lessons, with its learning level.")}
              </span>
            </div>
          ) : (
            <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
              {t(
                `Au-delà de ${EXPR_MAX_WORDS} mots, la sélection est traduite sans devenir une expression.`,
                `Beyond ${EXPR_MAX_WORDS} words, the selection is translated without becoming a phrase.`,
              )}
            </span>
          ))}

        {dict?.pending && (
          <div className="wp-block">
            <span className="eyebrow">{t("Dictionnaire", "Dictionary")}</span>
            <span className="muted shimmer" style={{ fontSize: 12.5 }}>
              {t("Téléchargement du dictionnaire…", "Downloading the dictionary… it will be ready in a moment.")}
            </span>
          </div>
        )}

        {!!dict?.entries.length && (
          <DictionaryDefinitions key={JSON.stringify([lang, key, surface, after])} dict={dict} lang={lang} surface={surface}
            onGloss={(gloss) => onTranslation(sel.key, gloss, term?.note ?? aiNote, sel.sentence)} />
        )}
        </div></details>
      </div>
      <div className="wp-foot">
        <div className="wp-source">
          <span className={`dot ${onlineWords || aiPreloaded ? "online" : "ok"}`} />
          {aiState === "nomodel"
            ? t("Dictionnaire hors ligne", "Offline dictionary")
            : aiPreloaded
            ? t("Préchargé avec ChatGPT", "Preloaded with ChatGPT")
            : onlineWords
              ? t(`Traduit en ligne par ${online.provider.name} · la phrase lui est envoyée`, `Translated online by ${online.provider.name} · the sentence is sent to it`)
              : t("Traduit sur votre Mac · aucune donnée envoyée", "Translated on your Mac · no data sent")}
        </div>
        {(!sel.isPhrase || term) && (
          <div className="status-bar" data-tour="status">
            <div className="status-levels" role="radiogroup" aria-label={t("Statut du mot", "Word status")}>
              {statusOpts().map((o) => (
                <button key={o.s} role="radio" aria-checked={status === o.s} className={status === o.s ? "on" : ""} onClick={() => onStatus(sel.key, o.s)}>
                  {status === o.s && <motion.span layoutId="st-pill" className="st-pill" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
                  <span className="sw" style={{ background: o.sw }} />
                  {o.label}
                </button>
              ))}
            </div>
            <div className="status-actions">
              <button aria-label={t("Ignorer", "Ignore")} title={t("Ignorer", "Ignore")} aria-pressed={status === 5} onClick={() => onStatus(sel.key, 5)}>
                <Icon name="ban" size={13} />
              </button>
              <button aria-label={t("Redevenir nouveau", "Make new again")} title={t("Redevenir nouveau", "Make new again")} disabled={status === 0} onClick={() => onStatus(sel.key, 0)}>
                <Icon name="refresh" size={13} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

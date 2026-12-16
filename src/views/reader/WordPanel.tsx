import { MilahButton, MilahIconButton } from "../../components/milah";
import { ExplanationParts, SentenceTutorCard, useWordTutor, WordTutorAction } from "./ReaderExplain";
import { WordTutorDetails } from "./WordTutorDetails";
import { displayText } from "../../lib/tokenize";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { api, errorText, isNoModel } from "../../lib/api";
import { useOnline } from "../../lib/online";
import { t } from "../../lib/i18n";
import { preparePronunciation, pronounce } from "../../lib/pronounce";
import { useApp } from "../../lib/store";
import type { DictEntry, DictResult, Explanation, LangCode, PassageChunk, Term, TutorRelative, WordAnswer } from "../../lib/types";
import { pendingTranslation, readPreloadedWord, requestWordPreload, tutorSettingsKey } from "./pagePreload";
import { loadReaderDictionary } from "./dictionaryLookup";
import { compactWordGloss } from "./wordGloss";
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

const statusOpts = () => [
  { value: 0, name: "new", label: t("Nouveau", "New") },
  { value: 1, name: "learning", label: t("À l’étude", "Learning") },
  { value: 4, name: "known", label: t("Connu", "Known") },
];

function WordStatus({ status, onChange }: { status: number; onChange(status: number): void }) {
  const options = statusOpts();
  const current = status >= 1 && status <= 3 ? 1 : status;
  return (
    <div className="word-status" data-tour="status" role="radiogroup" aria-label={t("Statut du mot", "Word status")}>
      {options.map((option, index) => (
        <button key={option.value} type="button" role="radio" aria-checked={current === option.value}
          data-status={option.name} tabIndex={current === option.value || (current === 5 && index === 0) ? 0 : -1}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => {
            const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
              : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            const next = (index + step + options.length) % options.length;
            onChange(options[next].value);
            event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
          }}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

function WordHeading({ lang, word, pronunciation, reading, pinyinPrimary, onClose }: {
  lang: LangCode; word: string; pronunciation?: string; reading?: string; pinyinPrimary?: boolean; onClose?: () => void;
}) {
  const voice = useApp((state) => state.settings[`voice_${lang}`]);
  const showPinyinFirst = !!pinyinPrimary && !!reading;
  return (
    <div className="word-heading">
      <div className="wp-word">
        <h2 className={(showPinyinFirst ? reading! : word).length > 36 ? "long" : ""} lang={showPinyinFirst ? `${lang}-Latn` : lang} dir="auto">
          {showPinyinFirst ? reading : displayText(word, lang)}
          {showPinyinFirst
            ? <bdi className="wp-pinyin wp-hanzi-ref" lang={lang}>{displayText(word, lang)}</bdi>
            : reading && <bdi className="wp-pinyin" lang={`${lang}-Latn`}>{reading}</bdi>}
        </h2>
        <div className="wp-word-actions">
          <MilahIconButton size="sm" onClick={() => void pronounce(pronunciation ?? word, lang, voice)} aria-label={t("Prononcer", "Pronounce")} title={t("Prononcer", "Pronounce")}>
            <Icon name="speaker" size={15} />
          </MilahIconButton>
          {onClose && (
            <MilahIconButton size="sm" onClick={onClose} aria-label={t("Fermer", "Close")} title={t("Fermer", "Close")}>
              <Icon name="close" size={15} />
            </MilahIconButton>
          )}
        </div>
      </div>
    </div>
  );
}

type RelatedEntry = { relative: TutorRelative; record?: Term };

function RelatedWord({ entry, lang, terms, onBack, onClose, onSaved, onRelated, onExplore }: {
  entry: RelatedEntry; lang: LangCode; terms: Record<string, Term>;
  onBack(): void; onClose(): void; onSaved(term: Term): void;
  onRelated(relative: TutorRelative, record: Term | undefined, button: HTMLButtonElement): void; onExplore?: (word: string) => void;
}) {
  const { relative, record } = entry;
  const lookup = relative.lookup || relative.text;
  const tutor = useWordTutor(lang, lookup, "", undefined, relative.translation, "deep");
  const [dict, setDict] = useState<DictResult | null>(null);
  const [exploreOpen, setExploreOpen] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const client = api();
    return loadReaderDictionary(lang, () => client.dictLookup(lang, lookup), (listener) => client.dictListen(listener), setDict);
  }, [lang, lookup]);
  const term = record ? terms[record.term] ?? record : undefined;
  const status = term && statusOpts().find(({ value }) => value === (term.status <= 3 ? 1 : term.status));
  const meaning = tutor.answer?.meaning || relative.translation || dict?.entries[0]?.glosses[0] || term?.translation || "";
  const showExplore = exploreOpen || !!tutor.answer;

  return (
    <div className="word-entry word-related-entry" onKeyDown={(event) => {
      if (event.key === "Escape") { event.stopPropagation(); onBack(); }
    }}>
      <button ref={back} type="button" className="word-tutor-action word-related-back" onClick={onBack}>
        <Icon name="back" size={14} /> {t("Retour", "Back")}
      </button>
      <WordHeading lang={lang} word={relative.text} pronunciation={lookup}
        reading={tutor.answer?.reading || relative.reading || dict?.pinyin} onClose={onClose} />
      <p className="wp-ai" dir="auto">{meaning}</p>
      {status && <span className="word-related-learning" data-status={status.name}>{status.label}</span>}
      {!tutor.answer && (
        <WordTutorAction
          tutor={tutor}
          expanded={showExplore}
          showStatus={showExplore}
          onSelect={() => {
            setExploreOpen(true);
            if (!tutor.busy) void tutor.explain();
          }}
        />
      )}
      {tutor.answer && (
        <WordTutorDetails key={tutor.scope} mode="explore" answer={tutor.answer} selected={lookup} gloss={meaning} lang={lang} terms={terms} onSaved={onSaved} onRelated={onRelated} />
      )}
      {onExplore && (
        <button type="button" className="word-tutor-action word-explore" onClick={() => onExplore(lookup)}>
          <Icon name="chat" size={14} /> {t("Demander dans le chat", "Ask in Chat")}
        </button>
      )}
    </div>
  );
}

interface Props {
  preparedQuickNote?: Explanation;
  preparedDeepExplanation?: Explanation;
  compact?: boolean;
  onDock?: () => void;
  onExplore?: (word: string, sentence?: string) => void;
  terms: Record<string, Term>;
  onSavedExpression(term: Term): void;
  mandarinReading?: string;
  pinyinPrimary?: boolean;
  pinyinCorrection?: string;
  preparedTranslation?: WordAnswer;
  shareWordRequest?: boolean;
  localWordLookup?: boolean;
  batchLookup?: boolean;
  passageChunk?: PassageChunk;
  onSaveClip?: (definition: string) => void;
  onCopyPage?: () => void;
  onPreloadWhole?: () => void;
  wholePreloadActive?: boolean;
  wholePreloadDisabled?: boolean;
  sentenceTutorOpen?: boolean;
  onToggleSentenceTutor?: (open: boolean) => void;
  onSelectChunkText?: (text: string) => void;
  lang: LangCode;
  sel: Selection | null;
  term: Term | undefined;
  onStatus(key: string, status: number, definition?: string, sentence?: string): void;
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

export function WordPanel({ lang, sel, term, terms, compact, onDock, onExplore, onSavedExpression, preparedQuickNote, preparedDeepExplanation, mandarinReading, pinyinPrimary, pinyinCorrection, preparedTranslation, shareWordRequest, localWordLookup, batchLookup, passageChunk, onSaveClip, onCopyPage, onPreloadWhole, wholePreloadActive, wholePreloadDisabled, sentenceTutorOpen, onToggleSentenceTutor, onSelectChunkText, onStatus, onTranslation, onSelectPhrase, onClose }: Props) {
  const settings = useApp((s) => s.settings);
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
  const [cacheChecked, setCacheChecked] = useState(false);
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
  const singleWord = sel?.words === 1;
  const localOnly = !!localWordLookup && singleWord;
  const batchOffset = batchLookup ? sel?.before.length : undefined;
  const batchModel = batchLookup ? settings.online_model_chatgpt_preload || settings.online_model_chatgpt : undefined;
  const canLookUp = !!sel && dictLookable(lang, sel);
  const preparedGloss = preparedTranslation?.translation;
  const contextualTranslation = aiState === "done" ? ai
    : !singleWord || compactWordGloss(preparedGloss) ? preparedGloss : undefined;
  const tutorWord = sel && sel.words <= SENSE_MAX_WORDS ? surface : "";
  const tutorOffset = sel?.before.length;
  const quickTutor = useWordTutor(lang, tutorWord, sentence, preparedQuickNote, contextualTranslation, "quick", tutorOffset);
  const deepTutor = useWordTutor(lang, tutorWord, sentence, preparedDeepExplanation, contextualTranslation, "deep", tutorOffset);
  const sentenceScope = JSON.stringify([lang, sentence, tutorSettingsKey(settings, lang)]);
  const rootScope = JSON.stringify([lang, sel?.tokenIndex, surface, sentence]);
  const [exploreScope, setExploreScope] = useState<string | null>(null);
  const exploreOpen = !compact && exploreScope === rootScope;
  const [trail, setTrail] = useState<{ scope: string; entries: RelatedEntry[] }>();
  const entries = trail?.scope === rootScope && !compact ? trail.entries : [];
  const related = entries.at(-1);
  const scroll = useRef<HTMLDivElement>(null);
  const from = useRef<{ button: HTMLButtonElement; top: number }[]>([]);
  const returning = useRef<(typeof from.current)[number] | undefined>(undefined);
  useLayoutEffect(() => { from.current = []; returning.current = undefined; }, [rootScope]);
  useLayoutEffect(() => {
    const previous = returning.current;
    returning.current = undefined;
    if (previous) {
      if (scroll.current) scroll.current.scrollTop = previous.top;
      if (previous.button.isConnected) previous.button.focus({ preventScroll: true });
    } else if (related && scroll.current) {
      scroll.current.scrollTop = 0;
    }
  }, [related]);

  function openRelated(relative: TutorRelative, record: Term | undefined, button: HTMLButtonElement) {
    from.current.push({ button, top: scroll.current?.scrollTop ?? 0 });
    setTrail({ scope: rootScope, entries: [...entries, { relative, record }] });
  }

  function goBack() {
    returning.current = from.current.pop();
    setTrail({ scope: rootScope, entries: entries.slice(0, -1) });
  }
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
      const translation = !singleWord || compactWordGloss(answer.translation) ? answer.translation : "";
      setAi(translation);
      setAiNote(translation ? answer.note : "");
      setAiPreloaded(!!answer.preloaded);
      if (singleWord && !translation) {
        setAiError(t("Aucune traduction brève trouvée pour ce mot.", "No short translation found for this word."));
        setAiState("error");
        return;
      }
      setAiState("done");
      if (translation && !termRef.current?.translation && (!sel.isPhrase || termRef.current)) {
        onTranslation(sel.key, translation, answer.note, sel.sentence, true);
      }
    };
    if (preparedTranslation?.translation && (!singleWord || compactWordGloss(preparedTranslation.translation))) {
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
      if (hit && (!singleWord || compactWordGloss(hit.translation))) {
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
    setCacheChecked(false);
    setSlow(false);
    const slowTimer = window.setTimeout(() => id === reqId.current && setSlow(true), 2500);

    let lookupTimer = 0;
    const runLiveLookup = async () => {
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
        const lookupOptions = { localOnly, batchOffset, shortGloss: singleWord };
        const translateWord = () =>
          api().aiWord(
            lang,
            sel.surface,
            sel.sentence,
            (piece) => {
              if (id !== reqId.current || singleWord) return;
              raw += piece;
              // « Sens : … » (français) ou « Meaning: … » (anglais)
              const line = raw.split("\n").find((l) => /^\s*(sens|meaning)/i.test(l)) ?? raw.split("\n")[0];
              setAi(line.replace(/^\s*(sens|meaning)\s*[:：]\s*/i, ""));
              setAiState("stream");
            },
            false,
            lookupOptions,
          );
        const res = await readerTranslationCache.dedupeWord(wordKey, async () => {
          const pending = pendingTranslation(lang, sel.surface, sel.sentence, lookupOptions);
          const answer = await (pending ?? (shareWordRequest
            ? requestWordPreload(lang, sel.surface, sel.sentence, lookupOptions)
            : translateWord()));
          return singleWord && !compactWordGloss(answer.translation) ? { ...answer, translation: "", note: "" } : answer;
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
    };

    const delayMs = onlineWords && online.provider.id === "chatgpt" ? 0 : 30;
    if (!isPassage && singleWord) {
      // Check SQLite preloaded cache immediately (0ms delay) BEFORE allowing dictionary fallback to flash.
      const preloadOffset = batchOffset ?? sel.before.length;
      void (async () => {
        const cached =
          (await readPreloadedWord(lang, sel.surface, sel.sentence, preloadOffset))
          ?? (await readPreloadedWord(lang, sel.surface, sel.sentence, undefined));
        if (id !== reqId.current) return;
        if (cached && compactWordGloss(cached.translation)) {
          await readerTranslationCache.dedupeWord(wordKey, async () => cached);
          if (id !== reqId.current) return;
          showWord(cached);
          return;
        }
        // Not preloaded: allow sidebar instant dictionary fallback while live AI runs.
        setCacheChecked(true);
        if (delayMs === 0) void runLiveLookup();
        else lookupTimer = window.setTimeout(() => void runLiveLookup(), delayMs);
      })();
    } else {
      setCacheChecked(true);
      lookupTimer = window.setTimeout(() => void runLiveLookup(), delayMs);
    }
    return () => {
      reqId.current++;
      window.clearTimeout(lookupTimer);
      window.clearTimeout(slowTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, surface, sentence, lang, llmReady, onlineKey, preparedTranslation, shareWordRequest, singleWord, localOnly, batchOffset, batchModel, retryNonce]);

  // la prononciation se prépare dès le toucher : le haut-parleur répond aussitôt
  useEffect(() => {
    if (!surface) return;
    const t = window.setTimeout(() => preparePronunciation(surface, lang), 220);
    return () => window.clearTimeout(t);
  }, [surface, lang]);

  if (!sel) {
    return (
      <div className="wp-pane" aria-label={t("Détail du mot", "Word details")}>
        <div className="wp-scroll milah-word-empty-scroll">
          <div className="milah-inspector-empty">
            <h3>{t("Sélectionnez un mot", "Select a word")}</h3>
            <p className="milah-inspector-empty__hint">
              {t(
                "Cliquez sur un mot pour le traduire, ou glissez sur une expression.",
                "Click a word to translate, or drag across a phrase.",
              )}
            </p>
            <div className="milah-inspector-legend" aria-label={t("Statuts des mots", "Word statuses")}>
              <span className="milah-legend-item">
                <i style={{ background: "var(--milah-word-new)" }} />
                {t("Nouveau", "New")}
              </span>
              <span className="milah-legend-item">
                <i style={{ background: "var(--milah-word-learning)" }} />
                {t("À l'étude", "Learning")}
              </span>
              <span className="milah-legend-item">
                <i style={{ background: "var(--milah-word-known)" }} />
                {t("Connu", "Known")}
              </span>
            </div>
          </div>
        </div>

        {(onCopyPage || onPreloadWhole) && (
          <div className="milah-inspector-tools">
            {onCopyPage && (
              <MilahButton variant="quiet" size="sm" icon="copy" onClick={onCopyPage}>
                {t("Copier la page", "Copy page text")}
              </MilahButton>
            )}
            {onPreloadWhole && (
              <MilahButton
                variant="quiet"
                size="sm"
                icon={wholePreloadActive ? "stop" : "layers"}
                disabled={wholePreloadDisabled}
                onClick={onPreloadWhole}
              >
                {wholePreloadActive
                  ? t("Arrêter le préchargement", "Stop preloading")
                  : t("Précharger toute la leçon", "Preload whole lesson")}
              </MilahButton>
            )}
          </div>
        )}
      </div>
    );
  }

  const dictionaryGloss = dict?.breakdown ? "" : dict?.entries[0]?.glosses.find(Boolean);
  const savedGloss = term?.translation;
  const meaning = ai || (aiState === "done" || aiState === "error" || aiState === "nomodel"
    ? ((!singleWord || compactWordGloss(savedGloss) ? savedGloss : undefined) || dictionaryGloss || "")
    : "");
  const source = ai && aiPreloaded
      ? t("Préchargé avec ChatGPT", "Preloaded with ChatGPT")
      : ai && onlineWords
        ? t(`Traduit en ligne par ${online.provider.name} · la phrase lui est envoyée`, `Translated online by ${online.provider.name} · the sentence is sent to it`)
        : ai ? t("Traduit sur votre Mac · aucune donnée envoyée", "Translated on your Mac · no data sent")
          : term?.translation ? t("Vocabulaire enregistré", "Saved vocabulary")
            : dictionaryGloss ? t("Dictionnaire hors ligne", "Offline dictionary") : "";

  const translationFeedback = (
    <div className="wp-block wp-sense" aria-busy={aiState === "loading" || aiState === "stream"}>
          {aiState === "nomodel" ? (
            <div className="wp-note" style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
              {llmDownloading
                ? t("Téléchargement du modèle…", "Downloading translation model…")
                : t("Installez un modèle local ou configurez un fournisseur.", "Install a local model or set up a provider.")}
              {!llmDownloading && (
                <MilahButton variant="secondary" size="sm" onClick={() => openSettings("ai")}>
                  {t("Installer un modèle", "Install model")}
                </MilahButton>
              )}
            </div>
          ) : aiState === "error" ? (
            <div className="wp-note" style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
              {aiError}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <MilahButton variant="secondary" size="sm" icon="refresh" onClick={() => setRetryNonce((n) => n + 1)}>
                  {t("Réessayer", "Retry")}
                </MilahButton>
                {onlineWords && (
                  <MilahButton variant="quiet" size="sm" onClick={() => openSettings("ai")}>
                    {t("Réglages IA", "AI settings")}
                  </MilahButton>
                )}
              </div>
            </div>
          ) : aiState === "loading" ? (
            <>
              <div className="skeleton" style={{ height: 26, width: "62%" }} />
              {slow && (
                <span className="muted" style={{ fontSize: 12 }}>
                  {onlineWords
                    ? t(`En attente de ${online.provider.name}…`, `Waiting for ${online.provider.name}…`)
                    : t("Chargement du modèle local…", "Loading local model…")}
                </span>
              )}
            </>
          ) : null}
    </div>
  );

  const instantDictGloss = !meaning && aiState === "loading" && cacheChecked ? dict?.entries[0]?.glosses.find(Boolean) : undefined;
  return (
    <div className="wp-pane" aria-label={t("Détail du mot", "Word details")}>
      <div ref={scroll} key={rootScope} className="wp-scroll wp-lookup">
        {related && (
          <RelatedWord key={JSON.stringify([entries.length, related.relative.text])} entry={related} lang={lang} terms={terms}
            onBack={goBack} onClose={onClose} onSaved={onSavedExpression} onRelated={openRelated} onExplore={onExplore} />
        )}
        <div hidden={!!related} className="word-entry">
          <WordHeading lang={lang} word={surface}
            pinyinPrimary={pinyinPrimary}
            reading={mandarinReading || quickTutor.answer?.reading || deepTutor.answer?.reading || dict?.pinyin} onClose={onClose} />
          {pinyinCorrection && (
            <p className="wp-note" role="note">
              {t(`Transcription probable : ${pinyinCorrection}`, `Likely transcription: ${pinyinCorrection}`)}
            </p>
          )}
          {meaning ? (
            <p className={`wp-ai${aiState === "stream" ? " stream" : ""}`} dir="auto">{meaning}</p>
          ) : instantDictGloss ? (
            <div className="wp-ai-snap">
              <p className="wp-ai wp-ai-dict" dir="auto">{instantDictGloss}</p>
              <span className="wp-ai-refining" role="status">{t("Dictionnaire · affinage IA…", "Dictionary · refining with AI…")}</span>
            </div>
          ) : translationFeedback}

          {(!sel.isPhrase || term) && (
            <WordStatus status={term?.status ?? 0} onChange={(status) => onStatus(sel.key, status, meaning, sentence)} />
          )}

          {sentenceTutorOpen && sentence.trim() && (
            <SentenceTutorCard key={sentenceScope} lang={lang} sentence={sentence}
              onSelectChunk={onSelectChunkText} onClose={() => onToggleSentenceTutor?.(false)} />
          )}

          {sel.phrase && (
            <button type="button" className="wp-expr" onClick={() => onSelectPhrase(sel.phrase!.a, sel.phrase!.b)} title={t("Ouvrir l’expression", "Open the phrase")}>
              <span>{t("Fait partie de l’expression", "Part of the phrase")}</span>
              <strong lang={lang} dir="auto">{displayText(sel.phrase.surface, lang)}</strong>
              {sel.phrase.translation && <span className="wp-expr-tr">{sel.phrase.translation}</span>}
            </button>
          )}

          {quickTutor.answer && (
            <WordTutorDetails key={quickTutor.scope} mode="insight" answer={quickTutor.answer} selected={surface} gloss={meaning} lang={lang} terms={terms}
              onSaved={onSavedExpression} onRelated={openRelated} />
          )}

          <div className="word-compact-actions" role="group" aria-label={t("Tuteur", "Tutor")}>
            {!quickTutor.answer && (
              <WordTutorAction
                tutor={quickTutor}
                onSelect={() => { if (!quickTutor.busy) void quickTutor.explain(); }}
              />
            )}
            {compact ? onDock && (
              <button type="button" className="word-tutor-action" onClick={onDock}>
                <Icon name="panel" size={14} />{t("Ouvrir le panneau Mot", "Open Word panel")}
              </button>
            ) : (
              <WordTutorAction
                tutor={deepTutor}
                expanded={exploreOpen}
                showStatus={exploreOpen}
                onSelect={() => {
                  if (exploreOpen) {
                    setExploreScope(null);
                  } else {
                    setExploreScope(rootScope);
                    if (!deepTutor.answer && !deepTutor.busy) void deepTutor.explain();
                  }
                }}
              />
            )}
          </div>

          {exploreOpen && deepTutor.answer && (
            <WordTutorDetails key={deepTutor.scope} mode="explore" answer={deepTutor.answer} prior={quickTutor.answer} selected={surface} gloss={meaning} lang={lang} terms={terms}
              onSaved={onSavedExpression} onRelated={openRelated} />
          )}

          {passageChunk && (
            <div className="wp-chunk" aria-label={t("Traduction du groupe de mots", "Chunk translation")}>
              <strong lang={lang} dir="auto">{displayText(passageChunk.text, lang)}</strong>
              {!!passageChunk.parts?.length && <ExplanationParts parts={passageChunk.parts} lang={lang} />}
              <span className="wp-chunk-translation" lang="en">→ {passageChunk.translation}</span>
            </div>
          )}
          <details className="lookup-details"><summary>{t("Dictionnaire et outils", "Dictionary and tools")}</summary><div>
          {onExplore && !compact && (
            <button type="button" className="word-tutor-action" onClick={() => onExplore(surface, sentence)}>
              <Icon name="chat" size={14} /> {t("Demander dans le chat", "Ask in Chat")}
            </button>
          )}
          {onToggleSentenceTutor && sentence.trim() && (
            <button type="button" className="word-tutor-action" aria-expanded={!!sentenceTutorOpen}
              onClick={() => onToggleSentenceTutor(!sentenceTutorOpen)}>
              <Icon name="layers" size={13} />
              {sentenceTutorOpen ? t("Masquer l’analyse", "Hide breakdown") : t("Décomposer la phrase", "Break down sentence")}
            </button>
          )}
          {onSaveClip && <button className="btn sm soft" type="button" onClick={() => onSaveClip(meaning)}>
            <Icon name="speaker" size={15} /> {t("Enregistrer avec l’audio", "Save with audio")}
          </button>}

          {sel.isPhrase &&
            !term &&
            (sel.words <= EXPR_MAX_WORDS ? (
              <div className="wp-block">
                <button className="btn primary" style={{ alignSelf: "flex-start" }} onClick={() => onTranslation(sel.key, meaning, aiNote, sel.sentence)}>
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
            {meaning && (aiState === "nomodel" || aiState === "error") && translationFeedback}
            {source && <p className="wp-source">{source}</p>}
        </div></details>
        </div>
      </div>
    </div>
  );
}

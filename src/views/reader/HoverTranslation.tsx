import { useEffect, useState } from "react";
import { Icon } from "../../components/Icon";
import { MilahIconButton } from "../../components/milah";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { pronounce } from "../../lib/pronounce";
import { useApp } from "../../lib/store";
import { displayText } from "../../lib/tokenize";
import { WordTutorDetails } from "./WordTutorDetails";
import type { Explanation, LangCode } from "../../lib/types";
import { cachedExplanationMemory } from "./pagePreload";

const sentenceGlossCache = new Map<string, string>();

export function HoverTranslationPanel({ word, lang, meaning, pending }: {
  word: string; lang: LangCode; meaning?: string; pending: boolean;
}) {
  return (
    <div className="wp-pane" aria-label={t("Aperçu de la traduction", "Translation preview")}>
      <div className="wp-scroll wp-lookup">
        <div className="word-entry">
          <div className="word-heading">
            <div className="wp-word"><h2 lang={lang} dir="auto">{displayText(word, lang)}</h2></div>
          </div>
          {meaning ? <p className="wp-ai" dir="auto">{meaning}</p> : (
            <p className="muted" role="status">{pending
              ? t("Traduction…", "Translating…")
              : t("Cliquez pour consulter ce mot.", "Click for word details.")}</p>
          )}
        </div>
      </div>
    </div>
  );
}

export interface LanternHomophone {
  word: string;
  gloss?: string;
}

export function LanternWordPanel({
  word,
  lang,
  sentence,
  offset,
  preparedTutor,
  reading: sourceReading,
  pinyinPrimary,
  meaning,
  provisionalMeaning,
  pending,
  status,
  homophones,
  sentenceOpen,
  onToggleSentence,
  onStatus,
  onInspect,
}: {
  word: string;
  lang: LangCode;
  sentence: string;
  offset?: number;
  preparedTutor?: Explanation;
  reading?: string;
  pinyinPrimary?: boolean;
  meaning?: string;
  provisionalMeaning?: string;
  pending: boolean;
  status: number;
  homophones?: LanternHomophone[];
  sentenceOpen: boolean;
  onToggleSentence(): void;
  onStatus(next: 0 | 1 | 4): void;
  onInspect(): void;
}) {
  const voice = useApp((s) => s.settings[`voice_${lang}`]);
  const showTutor = useApp(s => s.settings.reader_show_tutor !== "0");
  const cachedNote = showTutor ? preparedTutor ?? cachedExplanationMemory(lang, word, sentence, "unified", offset) : null;
  const reading = cachedNote?.reading || sourceReading;
  const showPinyinFirst = (lang === "zh" || !!pinyinPrimary) && !!reading;
  const isNew = status === 0;
  const isLearning = status >= 1 && status <= 3;
  const isKnown = status === 4;
  const zHint = isNew
    ? t("marquer en apprentissage", "mark Learning")
    : isLearning
      ? t("marquer comme connu", "mark Known")
      : t("remettre en apprentissage", "switch back to Learning");

  const sentKey = `${lang}\u001f${sentence.trim()}`;
  const [sentGloss, setSentGloss] = useState<string>(() => sentenceGlossCache.get(sentKey) ?? "");
  const [sentBusy, setSentBusy] = useState(false);
  const [sentErr, setSentErr] = useState("");

  useEffect(() => {
    setSentErr("");
    if (!sentenceOpen || !sentence.trim()) return;
    const hit = sentenceGlossCache.get(sentKey);
    if (hit) {
      setSentGloss(hit);
      setSentBusy(false);
      return;
    }
    let alive = true;
    let acc = "";
    setSentGloss("");
    setSentBusy(true);
    void api()
      .aiSentence(lang, sentence, (chunk) => {
        if (!alive) return;
        acc += chunk;
        setSentGloss(acc);
      })
      .then((res) => {
        if (!alive) return;
        const text = (res || acc).trim();
        if (text) {
          sentenceGlossCache.set(sentKey, text);
          if (sentenceGlossCache.size > 256) {
            const oldest = sentenceGlossCache.keys().next().value;
            if (oldest !== undefined) sentenceGlossCache.delete(oldest);
          }
          setSentGloss(text);
        }
      })
      .catch((e) => {
        if (alive) setSentErr(errorText(e));
      })
      .finally(() => {
        if (alive) setSentBusy(false);
      });
    return () => { alive = false; };
  }, [sentenceOpen, sentKey, lang, sentence]);

  return (
    <div className="wp-pane lantern-word-pane" aria-label={t("Mot suivi par la lanterne", "Lantern word")}>
      <div className="wp-scroll wp-lookup">
        <div className="word-entry">
          <div className="lantern-pane-badge">
            <span className="lantern-pane-dot" aria-hidden="true" />
            <span>{t("Suivi de la lanterne", "Following lantern")}</span>
          </div>
          <div className="word-heading">
            <div className="wp-word">
              <h2 className={(showPinyinFirst ? reading! : word).length > 36 ? "long" : ""} lang={showPinyinFirst ? `${lang}-Latn` : lang} dir="auto">
                {showPinyinFirst ? reading : displayText(word, lang)}
                {showPinyinFirst
                  ? <bdi className="wp-pinyin wp-hanzi-ref" lang={lang}>{displayText(word, lang)}</bdi>
                  : reading && <bdi className="wp-pinyin" lang={`${lang}-Latn`}>{reading}</bdi>}
              </h2>
              <div className="wp-word-actions">
                <MilahIconButton
                  size="sm"
                  onClick={() => void pronounce(word, lang, voice)}
                  aria-label={t("Prononcer", "Pronounce")}
                  title={t("Prononcer", "Pronounce")}
                >
                  <Icon name="speaker" size={15} />
                </MilahIconButton>
              </div>
            </div>
          </div>

          {meaning ? (
            <p className="wp-ai" dir="auto">{meaning}</p>
          ) : provisionalMeaning && pending ? (
            <div className="wp-ai-snap">
              <p className="wp-ai wp-ai-dict" dir="auto">{provisionalMeaning}</p>
              <span className="wp-ai-refining" role="status">{t("Dictionnaire · affinage IA…", "Dictionary · refining with AI…")}</span>
            </div>
          ) : (
            <p className="muted" role="status">{pending
              ? t("Traduction…", "Translating…")
              : t("Aucune traduction rapide.", "No quick translation yet.")}</p>
          )}

          <div className="word-status" role="radiogroup" aria-label={t("Statut du mot", "Word status")}>
            <button type="button" role="radio" aria-checked={isNew} data-status="new" onClick={() => onStatus(0)}>
              {t("Nouveau", "New")}
            </button>
            <button type="button" role="radio" aria-checked={isLearning} data-status="learning" onClick={() => onStatus(1)}>
              {t("En cours", "Learning")}
            </button>
            <button type="button" role="radio" aria-checked={isKnown} data-status="known" onClick={() => onStatus(4)}>
              {t("Connu", "Known")}
            </button>
          </div>

          <p className="lantern-pane-hint">
            <kbd>Z</kbd> {zHint}
          </p>

          {homophones && homophones.length > 0 && (
            <div className="lantern-homophones">
              <span>{t("Même son :", "Same sound:")}</span>
              {homophones.map((h) => (
                <span key={h.word} className="lantern-homophone-chip" lang={lang}>
                  <strong>{h.word}</strong>{h.gloss ? ` · ${h.gloss}` : ""}
                </span>
              ))}
            </div>
          )}

          {cachedNote && <WordTutorDetails answer={cachedNote} selected={word} gloss={meaning ?? ""} lang={lang} />}

          {sentenceOpen && (
            <div className="lantern-sentence-gloss">
              <div className="lantern-sentence-head">
                <span>{t("Phrase", "Sentence")}</span>
                <button type="button" className="icon-btn" onClick={onToggleSentence} aria-label={t("Fermer", "Close")}>
                  <Icon name="close" size={13} />
                </button>
              </div>
              {sentGloss ? (
                <p dir="auto">{sentGloss}</p>
              ) : sentErr ? (
                <p className="muted">{sentErr}</p>
              ) : (
                <p className="muted" role="status">{sentBusy ? t("Traduction de la phrase…", "Translating sentence…") : "…"}</p>
              )}
            </div>
          )}

          <div className="lantern-pane-footer">
            <button type="button" className="btn sm soft" onClick={onToggleSentence} title={t("Traduire la phrase (E)", "Quick sentence meaning (E)")}>
              {sentenceOpen ? t("Masquer phrase", "Hide sentence") : t("Phrase (E)", "Sentence (E)")}
            </button>
            <button type="button" className="btn sm soft" onClick={onInspect}>
              {t("Détails", "Full details")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

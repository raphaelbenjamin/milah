import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import type { Explanation, ExplanationLine, LangCode, SentenceTutor } from "../../lib/types";
import { cachedExplanationMemory, cachedSentenceTutor, readCachedExplanation, requestExplanation, requestSentenceTutor, tutorSettingsKey } from "./pagePreload";

export function ExplanationParts({ parts, lang }: { parts: ExplanationLine[]; lang: LangCode }) {
  return (
    <ul className="wp-explanation-parts">
      {parts.map((part, index) => (
        <li key={index}>
          <span>
            <strong lang={lang} dir="auto">{part.text}</strong>
            {part.reading && <> <span className="muted" lang={lang === "zh" ? "zh-Latn" : undefined}>({part.reading})</span></>}
          </span>
          <span>{part.translation}</span>
        </li>
      ))}
    </ul>
  );
}

export function useWordTutor(lang: LangCode, word: string, sentence: string, prepared?: Explanation, contextualTranslation?: string) {
  const settings = useApp((s) => s.settings);
  const scope = JSON.stringify([lang, word, sentence, tutorSettingsKey(settings, lang)]);
  const active = useRef(scope);
  active.current = scope;
  const [loaded, setLoaded] = useState<{ scope: string; answer: Explanation }>();
  const [request, setRequest] = useState<{ scope: string; busy: boolean; error?: string }>();
  const memory = word ? cachedExplanationMemory(lang, word, sentence) : null;
  const latest = loaded?.scope === scope ? loaded.answer : memory;
  const answer = latest?.expanded ? latest : prepared ?? latest;
  const state = request?.scope === scope ? request : undefined;
  const available = !!word.trim() && Array.from(word).length <= 320;

  useEffect(() => {
    if (!available || prepared?.expanded) return;
    let current = true;
    void readCachedExplanation(lang, word, sentence).then((row) => {
      if (current && row) setLoaded({ scope, answer: row });
    }).catch(() => {});
    return () => { current = false; };
  }, [scope, lang, word, sentence, available, prepared]);

  const explain = async () => {
    if (!available || state?.busy) return;
    setRequest({ scope, busy: true });
    try {
      const row = await requestExplanation(lang, word, sentence, contextualTranslation);
      if (active.current !== scope) return;
      setLoaded({ scope, answer: row });
      setRequest({ scope, busy: false });
    } catch (error) {
      if (active.current === scope) setRequest({ scope, busy: false, error: errorText(error) });
    }
  };

  return { answer, explain, busy: !!state?.busy, error: state?.error, available, scope };
}

export function WordTutorAction({ tutor }: { tutor: ReturnType<typeof useWordTutor> }) {
  const openSettings = useApp((s) => s.openSettings);
  if (!tutor.available || (tutor.answer?.expanded && !tutor.busy)) return null;
  return (
    <div className="word-tutor-request">
      <button type="button" className="word-tutor-action" data-tutor-word-btn="" disabled={tutor.busy} onClick={() => void tutor.explain()}>
        <Icon name="sparkle" size={14} />
        {tutor.busy ? t("Préparation de la fiche…", "Preparing tutor note…")
          : tutor.error ? t("Réessayer", "Retry")
          : tutor.answer?.compact ? t("Plus de détails", "More word details")
            : tutor.answer ? t("Actualiser la fiche", "Refresh word details")
            : t("Obtenir une fiche", "Get word details")}
      </button>
      {tutor.error && (
        <div className="wp-note milah-tutor-error" role="status">
          <span>{tutor.error}</span>
          <button type="button" className="btn sm ghost" onClick={() => openSettings("ai")}>
            {t("Réglages IA", "AI settings")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * On-demand Sentence Tutor card: spotlights the active sentence on the page
 * and shows always-visible clickable meaning-chunks + 1-line structure intuition.
 */
export function SentenceTutorCard({
  lang,
  sentence,
  onSelectChunk,
  onClose,
}: {
  lang: LangCode;
  sentence: string;
  onSelectChunk?: (text: string) => void;
  onClose: () => void;
}) {
  const [answer, setAnswer] = useState<SentenceTutor | null>(() => cachedSentenceTutor(lang, sentence));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const openSettings = useApp((s) => s.openSettings);

  useEffect(() => {
    const cached = cachedSentenceTutor(lang, sentence);
    if (cached) {
      setAnswer(cached);
      setBusy(false);
      setError("");
      return;
    }
    let active = true;
    setAnswer(null);
    setError("");
    setBusy(true);
    void requestSentenceTutor(lang, sentence)
      .then((res) => {
        if (active) setAnswer(res);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [lang, sentence]);



  const retry = () => {
    setError("");
    setBusy(true);
    void requestSentenceTutor(lang, sentence)
      .then((res) => setAnswer(res))
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <section className="milah-sentence-tutor" data-sentence-tutor="" aria-label={t("Analyse de la phrase", "Sentence breakdown")}>
      <div className="milah-sentence-head">
        <span className="eyebrow">{t("Phrase en blocs", "Sentence breakdown")}</span>
        <button type="button" className="milah-sentence-close" onClick={onClose} aria-label={t("Fermer l'analyse de phrase", "Close sentence breakdown")}>
          <Icon name="close" size={13} />
        </button>
      </div>

      {busy && !answer && (
        <div className="milah-sentence-loading" aria-busy="true">
          <div className="skeleton" style={{ height: 16, width: "78%" }} />
          <div className="skeleton" style={{ height: 34, width: "100%" }} />
          <div className="skeleton" style={{ height: 34, width: "92%" }} />
        </div>
      )}

      {error && (
        <div className="wp-note milah-tutor-error" role="status">
          <span>{error}</span>
          <div className="milah-tutor-error-actions">
            <button type="button" className="btn sm soft" onClick={retry}>
              {t("Réessayer", "Retry")}
            </button>
            <button type="button" className="btn sm ghost" onClick={() => openSettings("ai")}>
              {t("Réglages IA", "AI settings")}
            </button>
          </div>
        </div>
      )}

      {answer && (
        <div className="milah-sentence-body" aria-live="polite">
          {answer.translation && <p className="milah-sentence-tr">{answer.translation}</p>}
          {answer.structure && <p className="milah-sentence-structure">{answer.structure}</p>}
          {answer.chunks.length > 0 && (
            <div className="milah-sentence-chunks">
              {answer.chunks.map((chunk, index) => (
                <button
                  key={index}
                  type="button"
                  className="milah-sentence-chunk"
                  onClick={() => onSelectChunk?.(chunk.text)}
                  title={t("Inspecter ce bloc dans le texte", "Inspect this chunk in the text")}
                >
                  <span className="milah-sentence-chunk-src" lang={lang} dir="auto">{chunk.text}</span>
                  <span className="milah-sentence-chunk-gloss">{chunk.gloss}</span>
                  {chunk.note && <span className="milah-sentence-chunk-note">{chunk.note}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

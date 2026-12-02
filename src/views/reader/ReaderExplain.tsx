import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import type { Explanation, ExplanationLine, LangCode, SentenceTutor } from "../../lib/types";
import { cachedExplanationMemory, cachedSentenceTutor, requestExplanation, requestSentenceTutor } from "./pagePreload";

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

/**
 * Compact Word Tutor Snippet rendered directly below the AI translation
 * in both the docked Word Inspector and the floating margin card.
 * Loads preloaded/SQLite-cached snippets instantly for all languages.
 */
export function TutorSnippet({
  lang,
  selection,
  sentence,
  prepared,
  sentenceOpen,
  onToggleSentence,
}: {
  lang: LangCode;
  selection: string;
  sentence: string;
  prepared?: Explanation;
  sentenceOpen?: boolean;
  onToggleSentence?: () => void;
}) {
  const [loaded, setAnswer] = useState<Explanation | null>(() => cachedExplanationMemory(lang, selection, sentence));
  const answer = loaded?.usage || loaded?.form ? loaded : prepared ?? loaded;
  const canRefresh = answer && !answer.usage && !answer.form;
  const requested = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const openSettings = useApp((s) => s.openSettings);

  useEffect(() => {
    if (prepared) return;
    let active = true;
    void api()
      .cachedExplanation(lang, selection, sentence)
      .then((cached) => {
        if (active && cached && !requested.current) setAnswer(cached);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [lang, selection, sentence, prepared]);

  const explain = async () => {
    requested.current = true;
    setBusy(true);
    setError("");
    try {
      setAnswer(await requestExplanation(lang, selection, sentence));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mila-tutor-snippet" aria-label={t("Note du tuteur", "Tutor note")}>
      <div className="mila-tutor-actions">
        {!answer && (
          <button
            type="button"
            className="mila-tutor-chip"
            data-tutor-word-btn=""
            disabled={busy}
            onClick={() => void explain()}
          >
            <Icon name="sparkle" size={13} />
            {busy ? t("Analyse…", "Loading note…") : t("Note tuteur", "Tutor note")}
          </button>
        )}
        {onToggleSentence && sentence.trim().length > 0 && (
          <button
            type="button"
            className={`mila-tutor-chip${sentenceOpen ? " is-active" : ""}`}
            data-tutor-sentence-btn=""
            aria-pressed={!!sentenceOpen}
            onClick={onToggleSentence}
          >
            <Icon name="layers" size={13} />
            {sentenceOpen ? t("Masquer la phrase", "Hide sentence") : t("Décomposer la phrase", "Break down sentence")}
          </button>
        )}
      </div>

      {error && (
        <div className="wp-note mila-tutor-error" role="status">
          <span>{error}</span>
          <div className="mila-tutor-error-actions">
            <button type="button" className="btn sm soft" onClick={() => void explain()}>
              {t("Réessayer", "Retry")}
            </button>
            <button type="button" className="btn sm ghost" onClick={() => openSettings("ai")}>
              {t("Réglages IA", "AI settings")}
            </button>
          </div>
        </div>
      )}

      {answer && (
        <div className="mila-tutor-card" data-tutor-snippet="" aria-live="polite">
          {(answer.form || canRefresh) && (
            <div className="mila-tutor-head">
              {answer.form ? <span className="mila-tutor-form">{answer.form}</span> : <span className="eyebrow">{t("Tuteur", "Tutor")}</span>}
              {canRefresh && (
                <button type="button" className="mila-tutor-refresh" disabled={busy} onClick={() => void explain()}>
                  {busy ? t("…", "…") : t("Actualiser", "Refresh")}
                </button>
              )}
            </div>
          )}

          {answer.usage ? (
            <p className="mila-tutor-usage">{answer.usage}</p>
          ) : (
            answer.meaning && <p className="mila-tutor-usage">{answer.meaning}</p>
          )}

          {!!answer.related?.length && (
            <div className="mila-tutor-related" aria-label={t("Mots liés", "Related forms")}>
              {answer.related.slice(0, 3).map((item, i) => (
                <span key={i} className="mila-tutor-tag" lang={lang} dir="auto">{item}</span>
              ))}
            </div>
          )}

          {answer.parts.length > 0 && <ExplanationParts parts={answer.parts} lang={lang} />}

          {answer.examples.length > 0 && (
            <div className="mila-tutor-examples">
              {answer.examples.slice(0, 2).map((example, i) => (
                <div className="mila-tutor-example" key={i}>
                  <strong lang={lang} dir="auto">{example.text}</strong>
                  {example.reading && (
                    <span className="muted" lang={lang === "zh" ? "zh-Latn" : undefined}>
                      {example.reading}
                    </span>
                  )}
                  <span className="mila-tutor-example-tr">{example.translation}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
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
    <section className="mila-sentence-tutor" data-sentence-tutor="" aria-label={t("Analyse de la phrase", "Sentence breakdown")}>
      <div className="mila-sentence-head">
        <span className="eyebrow">{t("Phrase en blocs", "Sentence breakdown")}</span>
        <button type="button" className="mila-sentence-close" onClick={onClose} aria-label={t("Fermer l'analyse de phrase", "Close sentence breakdown")}>
          <Icon name="close" size={13} />
        </button>
      </div>

      {busy && !answer && (
        <div className="mila-sentence-loading" aria-busy="true">
          <div className="skeleton" style={{ height: 16, width: "78%" }} />
          <div className="skeleton" style={{ height: 34, width: "100%" }} />
          <div className="skeleton" style={{ height: 34, width: "92%" }} />
        </div>
      )}

      {error && (
        <div className="wp-note mila-tutor-error" role="status">
          <span>{error}</span>
          <div className="mila-tutor-error-actions">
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
        <div className="mila-sentence-body" aria-live="polite">
          {answer.translation && <p className="mila-sentence-tr">{answer.translation}</p>}
          {answer.structure && <p className="mila-sentence-structure">{answer.structure}</p>}
          {answer.chunks.length > 0 && (
            <div className="mila-sentence-chunks" role="list">
              {answer.chunks.map((chunk, index) => (
                <button
                  key={index}
                  type="button"
                  role="listitem"
                  className="mila-sentence-chunk"
                  onClick={() => onSelectChunk?.(chunk.text)}
                  title={t("Inspecter ce bloc dans le texte", "Inspect this chunk in the text")}
                >
                  <span className="mila-sentence-chunk-src" lang={lang} dir="auto">{chunk.text}</span>
                  <span className="mila-sentence-chunk-gloss">{chunk.gloss}</span>
                  {chunk.note && <span className="mila-sentence-chunk-note">{chunk.note}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Backwards-compatible alias if imported elsewhere */
export const ReaderExplain = TutorSnippet;

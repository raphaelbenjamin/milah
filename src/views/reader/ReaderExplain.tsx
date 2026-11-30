import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import type { Explanation, ExplanationLine, LangCode } from "../../lib/types";
import { requestExplanation } from "./pagePreload";

export function ExplanationParts({ parts, lang }: { parts: ExplanationLine[]; lang: LangCode }) {
  return (
    <ul className="wp-explanation-parts">
      {parts.map((part, index) => (
        <li key={index}>
          <span><strong lang={lang} dir="auto">{part.text}</strong>
            {part.reading && <> <span className="muted" lang={lang === "zh" ? "zh-Latn" : undefined}>({part.reading})</span></>}
          </span>
          <span>{part.translation}</span>
        </li>
      ))}
    </ul>
  );
}

export function ReaderExplain({ lang, selection, sentence, prepared }: {
  lang: LangCode; selection: string; sentence: string; prepared?: Explanation;
}) {
  const [loaded, setAnswer] = useState<Explanation | null>(null);
  const answer = loaded?.usage ? loaded : prepared ?? loaded;
  const canRefresh = lang === "zh" && answer && !answer.usage;
  const requested = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const openSettings = useApp(s => s.openSettings);

  useEffect(() => {
    if (lang !== "zh" || prepared) return;
    let active = true;
    void api().cachedExplanation(lang, selection, sentence).then((cached) => {
      if (active && cached && !requested.current) setAnswer(cached);
    }).catch(() => {});
    return () => { active = false; };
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
    <section className="wp-block" aria-label={t("Explication", "Explanation")}>
      {!answer && (
        <button className="btn sm soft wp-explain-button" disabled={busy} onClick={() => void explain()}>
          <Icon name="bulb" size={15} />
          {busy ? t("Explication…", "Explaining…") : t("Expliquer", "Explain")}
        </button>
      )}
      {error && (
        <div className="wp-note" role="status">
          {error}
          <button className="btn sm soft" onClick={() => openSettings("ai")}>
            {t("Réglages de l’IA", "AI settings")}
          </button>
        </div>
      )}
      {answer && (
        <div className="wp-explanation" aria-live="polite">
          <div className="wp-explanation-head">
            <span className="eyebrow">{t("Explication", "Explanation")}</span>
            {canRefresh && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void explain()}>
              {busy ? t("Explication…", "Explaining…") : t("Actualiser", "Refresh")}
            </button>}
          </div>
          <p className="wp-explanation-meaning">{answer.meaning}</p>
          {answer.usage && <p className="wp-explanation-usage">{answer.usage}</p>}
          {answer.parts.length > 0 && <ExplanationParts parts={answer.parts} lang={lang} />}
          <div className="wp-explanation-examples">
            {answer.examples.map((example, i) => (
              <div className="wp-explanation-example" key={i}>
                <strong lang={lang} dir="auto">{example.text}</strong>
                {example.reading && <span className="muted" lang={lang === "zh" ? "zh-Latn" : undefined}>{example.reading}</span>}
                <span>{example.translation}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

import { displayText } from "../../lib/tokenize";
import { t } from "../../lib/i18n";
import type { LangCode } from "../../lib/types";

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

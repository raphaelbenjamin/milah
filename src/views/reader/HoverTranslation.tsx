import { createPortal } from "react-dom";
import { displayText } from "../../lib/tokenize";
import { t } from "../../lib/i18n";
import type { LangCode } from "../../lib/types";

export function HoverTranslationLabel({ rect, meaning }: { rect: DOMRect; meaning: string }) {
  // Keep the label inside the window without adding height to the reading page.
  const center = (rect.left + rect.right) / 2;
  const left = Math.max(8, Math.min(center - 88, window.innerWidth - 184));
  const top = rect.bottom + 35 < window.innerHeight ? rect.bottom + 3 : Math.max(4, rect.top - 35);
  return createPortal(
    <div className="reader-hover-translation" style={{ left, top }} aria-hidden="true">
      <span dir="auto">{meaning}</span>
    </div>,
    document.body,
  );
}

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

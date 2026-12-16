import { Icon } from "../../components/Icon";
import { MilahIconButton } from "../../components/milah";
import { t } from "../../lib/i18n";
import { pronounce } from "../../lib/pronounce";
import { useApp } from "../../lib/store";
import { displayText } from "../../lib/tokenize";
import type { LangCode } from "../../lib/types";
import { cachedExplanationMemory } from "./pagePreload";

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

export function LanternWordPanel({
  word,
  lang,
  sentence,
  reading,
  pinyinPrimary,
  meaning,
  pending,
  status,
  onStatus,
  onInspect,
}: {
  word: string;
  lang: LangCode;
  sentence: string;
  reading?: string;
  pinyinPrimary?: boolean;
  meaning?: string;
  pending: boolean;
  status: number;
  onStatus(next: 0 | 1 | 4): void;
  onInspect(): void;
}) {
  const voice = useApp((s) => s.settings[`voice_${lang}`]);
  const showPinyinFirst = !!pinyinPrimary && !!reading;
  const cachedNote = cachedExplanationMemory(lang, word, sentence, "quick");
  const isNew = status === 0;
  const isLearning = status >= 1 && status <= 3;
  const isKnown = status === 4;
  const zHint = isNew
    ? t("Z : marquer en apprentissage", "Press Z to mark Learning")
    : isLearning
      ? t("Z : marquer comme connu", "Press Z to mark Known")
      : t("Z : remettre en apprentissage", "Press Z to switch back to Learning");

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

          {meaning ? <p className="wp-ai" dir="auto">{meaning}</p> : (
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

          {cachedNote?.usage && (
            <p className="wp-explanation-usage" dir="auto">{cachedNote.usage}</p>
          )}

          <div className="lantern-pane-footer">
            <button type="button" className="btn sm soft" onClick={onInspect}>
              {t("Détails du mot", "Full word details")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

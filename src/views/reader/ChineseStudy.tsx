import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import { Icon } from "../../components/Icon";
import { MilahSegmented } from "../../components/milah";
import type { PinyinReview } from "./usePinyin";
import { Switch } from "../../components/ui";
import type { ChineseAnnotation, Token } from "../../lib/types";

export function usePinyinModel() {
  return useApp(({ settings, models }) => {
    if (settings.online_explain_engine === "chatgpt") {
      return settings.online_model_chatgpt_pinyin || settings.online_model_chatgpt_explain || settings.online_model_chatgpt || "";
    }
    const installed = models.filter(m => m.kind === "llm" && m.installed);
    const active = installed.find(m => m.id === settings.llm_model) ?? installed[0];
    return active ? `local:${active.id}` : "";
  });
}

type Annotations = Record<string, ChineseAnnotation>;

export function useChineseAnnotations(enabled: boolean, tokens: Token[], start: number, end: number) {
  const words = useMemo(() => enabled
    ? [...new Set(tokens.slice(start, end).filter(token => token.w && /\p{Script=Han}/u.test(token.t)).map(token => token.t))]
    : [], [enabled, tokens, start, end]);
  const [annotations, setAnnotations] = useState<Annotations>({});

  useEffect(() => {
    setAnnotations({});
    if (!words.length) return;
    let active = true;
    let retried = false;
    let unlisten: (() => void) | undefined;
    let request = 0;
    const load = async () => {
      const id = ++request;
      try {
        const entries: Annotations = {};
        for (let i = 0; active && id === request && i < words.length; i += 256) {
          const batch = await api().chineseAnnotations(words.slice(i, i + 256));
          if (!batch) return;
          Object.assign(entries, batch);
        }
        if (active && id === request) setAnnotations(entries);
      } catch {
        // The original text remains readable if the offline dictionary is unavailable.
      }
    };
    void api().dictListen(lang => {
      if (active && lang === "zh" && !retried) {
        retried = true;
        void load();
      }
    }).then(stop => {
      if (active) unlisten = stop;
      else stop();
    }).catch(() => {}).finally(() => {
      if (active && !request) void load();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [words]);

  return annotations;
}

export function shortChineseGloss(gloss: string): string {
  const meanings = gloss.replace(/\([^)]*\)|\[[^\]]*\]/g, "").split(/[;,]/);
  const words = meanings.map(meaning => meaning.match(/\p{L}[\p{L}\p{M}]*(?:[-'’]\p{L}[\p{L}\p{M}]*)*/gu) ?? []).filter(part => part.length);
  const primary = words[0] ?? [];
  if (primary.length <= 1) return primary[0] ?? "";
  const synonym = words.find(part => part.length === 1);
  if (synonym) return synonym[0];
  return primary.find(word => !/^(?:a|an|the|to|be|of|in|on|at|for|with|and|or)$/i.test(word)) ?? primary[0];
}

export function ChineseStudyOptions({ compact = false }: { compact?: boolean }) {
  const settings = useApp(s => s.settings);
  const setSetting = useApp(s => s.setSetting);
  const enabled = settings.chinese_beginner === "1";
  const options = [
    { key: "chinese_beginner", label: t("Mode débutant chinois", "Chinese beginner mode"), on: enabled },
    ...(enabled ? [
      { key: "chinese_study_table", label: "Sentence tables", on: settings.chinese_study_table !== "0" },
      { key: "chinese_pinyin", label: t("Pinyin", "Pinyin"), on: settings.chinese_pinyin !== "0" },
      { key: "chinese_gloss", label: t("Traduction", "English gloss"), on: settings.chinese_gloss !== "0" },
    ] : []),
  ];
  return options.map(({ key, label, on }) => (
    <div className={compact ? "look-row" : "set-row"} key={key}>
      <span>{label}</span>
      <Switch label={label} on={on} onChange={value => void setSetting(key, value ? "1" : "0")} />
    </div>
  ));
}

export function ChineseWord({ text, pinyin, gloss }: { text: string; pinyin?: string; gloss?: string }) {
  return <>
    {pinyin && <span className="zh-study-pinyin" aria-hidden="true">{pinyin}</span>}
    <span className="zh-study-hanzi">{text}</span>
    {gloss && <span className="zh-study-gloss" aria-hidden="true">{gloss}</span>}
  </>;
}

export function PinyinOptions({ review }: { review?: PinyinReview }) {
  const settings = useApp(s => s.settings);
  const setSetting = useApp(s => s.setSetting);
  const on = settings.chinese_pinyin_only === "1";
  const syllableDots = settings.chinese_pinyin_syllables === "1";
  const model = usePinyinModel();
  const uncertain = useMemo(() => review?.readings.filter(r => r?.uncertain).length ?? 0, [review?.readings, review?.version]);
  const corrections = useMemo(() => review?.readings.filter(r => r?.correction).length ?? 0, [review?.readings, review?.version]);
  const row = review ? "look-row" : "set-row";
  return <>
    <div className={row}>
      <div className="grow">
        <strong>Read in pinyin</strong>
        {!review && <span>Show tone-marked Mandarin in place of characters. Both views share your vocabulary and progress (shortcut: P).</span>}
      </div>
      <Switch label="Read in pinyin" on={on} onChange={value => void setSetting("chinese_pinyin_only", value ? "1" : "0")} />
    </div>
    {on && <div className={row}>
      <span>Known words in Chinese characters</span>
      <Switch label="Known words in Chinese characters" on={settings.chinese_known_hanzi === "1"}
        onChange={value => void setSetting("chinese_known_hanzi", value ? "1" : "0")} />
    </div>}
    {on && <div className={row}>
      <div className="grow">
        <span>Syllable dots</span>
        {!review && <span>Separate syllables inside multi-syllable words (tú·shū·guǎn) so word boundaries stand out.</span>}
      </div>
      <Switch label="Syllable dots" on={syllableDots} onChange={value => void setSetting("chinese_pinyin_syllables", value ? "1" : "0")} />
    </div>}
    {on && <div className={review ? "pinyin-help" : "set-row"}>
      <div className="grow pinyin-guide">
        <span lang="zh-Latn" className="pinyin-example">{syllableDots ? "Wǒ xǐ·huan hē chá." : "Wǒ xǐhuan hē chá."}</span>
        <span>Press P to switch with characters anytime. Vocabulary stays linked by meaning, so shì in 是 (to be) and 市 (city) stay separate.</span>
        <details>
          <summary>Tones and listening tips</summary>
          <p>mā high · má rising · mǎ dipping · mà falling · ma neutral</p>
          <p>Spoken tone changes for 一 and 不 (yígè, yìqǐ, búshì) match what you hear in audiobooks. Press R to replay the current phrase, or Option-click any word to play from there.</p>
        </details>
        {!review && <span>For an optional AI accuracy pass on polyphones and ASR typos, open Aa › Study inside a lesson.</span>}
      </div>
      {review && <div className="pinyin-review">
        <div className="pinyin-review-actions">
          {review.stop ? (
            <button type="button" className="btn sm soft" onClick={review.stop}>
              <Icon name="sparkle" size={15} />Stop verification
            </button>
          ) : review.complete ? (
            <button type="button" className="btn sm soft" disabled>
              <Icon name="sparkle" size={15} />AI verification complete
            </button>
          ) : (
            <>
              {review.runUpcoming && (
                <button type="button" className="btn sm soft" onClick={review.runUpcoming}>
                  <Icon name="sparkle" size={15} />Verify next ~1,000 words
                </button>
              )}
              <button type="button" className="btn sm soft" onClick={review.run} disabled={!review.run}>
                <Icon name="sparkle" size={15} />{review.runUpcoming ? "Verify whole lesson" : "Verify with AI"}
              </button>
            </>
          )}
        </div>
        <span>{model
          ? `Check readings and spoken tones with ${model.startsWith("local:") ? "local AI" : "ChatGPT"}. Results are saved on this device.`
          : "Choose a tutor model in Settings → AI & models."}</span>
        <span role="status">
          {[
            review.status,
            uncertain ? `${uncertain} uncertain (dotted)` : "",
            corrections ? `${corrections} likely transcription ${corrections === 1 ? "fix" : "fixes"}` : "",
          ].filter(Boolean).join(" · ")}
        </span>
      </div>}
    </div>}
  </>;
}

type MandarinMode = "hanzi" | "study" | "pinyin";

/** Pure Mandarin script controls (no AI checks — those live in AI tools). */
export function MandarinReaderStudy({ onModeChange }: { onModeChange?(next: MandarinMode): void }) {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const mode: MandarinMode = settings.chinese_pinyin_only === "1"
    ? "pinyin"
    : settings.chinese_beginner === "1"
      ? "study"
      : "hanzi";
  const syllableDots = settings.chinese_pinyin_syllables === "1";

  const chooseMode = (next: MandarinMode) => {
    if (onModeChange) {
      onModeChange(next);
      return;
    }
    if (next === "pinyin") {
      void setSetting("chinese_pinyin_only", "1");
    } else if (next === "study") {
      void setSetting("chinese_pinyin_only", "0");
      void setSetting("chinese_beginner", "1");
    } else {
      void setSetting("chinese_pinyin_only", "0");
      void setSetting("chinese_beginner", "0");
    }
  };

  return (
    <div className="look-group">
      <span className="look-group-title">{t("Écriture chinoise", "Mandarin script")}</span>
      <MilahSegmented<MandarinMode>
        label={t("Écriture chinoise", "Mandarin script")}
        value={mode}
        onChange={chooseMode}
        options={[
          { value: "hanzi", label: t("Caractères", "Characters") },
          { value: "study", label: t("Débutant", "Study") },
          { value: "pinyin", label: "Pinyin" },
        ]}
      />
      {mode === "study" && (
        <div className="look-sub">
          <div className="look-row">
            <div className="look-row-label">
              <span>{t("Tableaux de phrases", "Sentence tables")}</span>
              <small>{t("Défilement par phrase avec pinyin et sens.", "Scroll by sentence with pinyin and gloss.")}</small>
            </div>
            <Switch label={t("Tableaux de phrases", "Sentence tables")} on={settings.chinese_study_table !== "0"}
              onChange={(v) => void setSetting("chinese_study_table", v ? "1" : "0")} />
          </div>
          <div className="look-row">
            <span>{t("Pinyin au-dessus", "Show pinyin")}</span>
            <Switch label={t("Pinyin au-dessus", "Show pinyin")} on={settings.chinese_pinyin !== "0"}
              onChange={(v) => void setSetting("chinese_pinyin", v ? "1" : "0")} />
          </div>
          <div className="look-row">
            <span>{t("Traduction dessous", "Show English gloss")}</span>
            <Switch label={t("Traduction dessous", "Show English gloss")} on={settings.chinese_gloss !== "0"}
              onChange={(v) => void setSetting("chinese_gloss", v ? "1" : "0")} />
          </div>
        </div>
      )}
      {mode === "pinyin" && (
        <div className="look-sub">
          <div className="look-row">
            <div className="look-row-label">
              <span>{t("Points de syllabes", "Syllable dots")}</span>
              <small lang="zh-Latn">{syllableDots ? "Wǒ xǐ·huan hē chá." : "Wǒ xǐhuan hē chá."}</small>
            </div>
            <Switch label={t("Points de syllabes", "Syllable dots")} on={syllableDots}
              onChange={(v) => void setSetting("chinese_pinyin_syllables", v ? "1" : "0")} />
          </div>
          <div className="look-row">
            <span>{t("Mots connus en caractères", "Known words in Chinese characters")}</span>
            <Switch label={t("Mots connus en caractères", "Known words in Chinese characters")} on={settings.chinese_known_hanzi === "1"}
              onChange={(value) => void setSetting("chinese_known_hanzi", value ? "1" : "0")} />
          </div>
        </div>
      )}
      <p className="look-tip">
        {t("P bascule pinyin et caractères · R répète la phrase · Option-clic lit depuis un mot.", "Press P to switch script · R replays the phrase · Option-click plays from a word.")}
      </p>
    </div>
  );
}

/** Dedicated top-right Language popover for Mandarin script settings. */
export function MandarinLanguageMenu({ open, onClose, onModeChange }: {
  open: boolean;
  onClose(): void;
  onModeChange(next: MandarinMode): void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || ref.current?.contains(target) || target.closest("[data-reader-lang]")) return;
      onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
      document.querySelector<HTMLButtonElement>("[data-reader-lang]")?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div ref={ref} className="look-pop reader-preferences no-drag" role="dialog"
      aria-label={t("Options du mandarin", "Mandarin options")}>
      <div className="look-head">
        <h3>{t("Mandarin", "Mandarin")}</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Fermer", "Close")}><Icon name="close" size={16} /></button>
      </div>
      <section className="reader-preference-section">
        <MandarinReaderStudy onModeChange={onModeChange} />
      </section>
    </div>
  );
}

/** AI pronunciation & polyphone check for Mandarin — placed inside AI tools. */
export function MandarinPronunciationAi({ review, onAiSettings }: { review: PinyinReview; onAiSettings(): void }) {
  const model = usePinyinModel();
  const uncertain = useMemo(() => review.readings.filter((r) => r?.uncertain).length, [review.readings, review.version]);
  const corrections = useMemo(() => review.readings.filter((r) => r?.correction).length, [review.readings, review.version]);
  const statusLine = [
    review.status,
    uncertain ? `${uncertain} uncertain` : "",
    corrections ? `${corrections} likely ${corrections === 1 ? "typo" : "typos"}` : "",
  ].filter(Boolean).join(" · ");

  return (
    <section className="milah-ai-preload-row milah-ai-preload-row--sep" aria-label={t("Vérification IA du pinyin", "AI pronunciation check")}>
      <div className="milah-ai-engine-row">
        <span className="page-ai-label"><Icon name="languages" size={15} /> {t("Vérification du pinyin", "Pronunciation check")}</span>
        {review.complete && <span className="look-badge">{t("Fait", "Done")}</span>}
      </div>
      <div className="milah-ai-engine-row">
        {review.stop ? (
          <button type="button" className="btn sm soft" onClick={review.stop}>
            {t("Arrêter", "Stop")}
          </button>
        ) : review.complete ? (
          <button type="button" className="btn sm soft" disabled>
            {t("Vérifié", "Verified")}
          </button>
        ) : (
          <>
            {review.runUpcoming && (
              <button type="button" className="btn sm soft" onClick={review.runUpcoming}>
                {t("Prochains ~1 000 mots", "Next ~1,000 words")}
              </button>
            )}
            <button type="button" className="btn sm soft" onClick={review.run} disabled={!review.run}>
              {review.runUpcoming ? t("Toute la leçon", "Whole lesson") : t("Vérifier", "Verify")}
            </button>
          </>
        )}
      </div>
      {statusLine && <small role="status" className="page-ai-status">{statusLine}</small>}
      <button type="button" className="milah-ai-model-btn" onClick={onAiSettings}>
        {model && (model.startsWith("local:") ? t("IA locale · ", "Local AI · ") : `ChatGPT · ${model} · `)}{t("Réglages IA", "AI settings")}
      </button>
    </section>
  );
}

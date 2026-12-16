import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import { Icon } from "../../components/Icon";
import type { PinyinReview } from "./usePinyin";
import { Switch } from "../../components/ui";
import type { ChineseAnnotation, Token } from "../../lib/types";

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
  const syllableDots = settings.chinese_pinyin_syllables !== "0";
  const model = settings.online_model_chatgpt_pinyin || settings.online_model_chatgpt;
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
          ? `Checks polyphones and spoken tones with ChatGPT (${model}) in ~260-word batches, returning corrections only. Results are cached permanently.`
          : "Connect ChatGPT in Settings › AI."}</span>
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

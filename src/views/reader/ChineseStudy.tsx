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
  const model = settings.online_model_chatgpt_pinyin || settings.online_model_chatgpt;
  const uncertain = useMemo(() => review?.readings.filter(r => r.uncertain).length, [review?.readings]);
  return <>
    <div className={review ? "look-row" : "set-row"}>
      <div className="grow">
        <strong>Read in pinyin</strong>
        {!review && <span>Show tone-marked Mandarin in place of characters. Both views share your vocabulary and progress.</span>}
      </div>
      <Switch label="Read in pinyin" on={on} onChange={value => void setSetting("chinese_pinyin_only", value ? "1" : "0")} />
    </div>
    {on && <div className={review ? "pinyin-help" : "set-row"}>
      <div className="grow pinyin-guide">
        <span lang="zh-Latn" className="pinyin-example">Wǒ xǐhuan hē chá.</span>
        <span>Click a word for its English meaning. Hover to see the characters.</span>
        <details>
          <summary>Tones and syllables</summary>
          <p>mā high · má rising · mǎ dipping · mà falling · ma neutral</p>
          <p>In xī’ān, the apostrophe starts a new syllable. The same sound can mean different things, like shì in 是 (to be) and 市 (city).</p>
        </details>
        {!review && <span>For a contextual check, open Aa › Study in a lesson. Choose your model in Settings › AI.</span>}
      </div>
      {review && <div className="pinyin-review">
        <button type="button" className="btn sm soft" onClick={review.stop ?? review.run} disabled={!review.stop && !review.run}>
          <Icon name="sparkle" size={15} />{review.stop ? "Stop review" : review.complete ? "AI review complete" : "Review with AI"}
        </button>
        <span>{model ? `Sends this lesson to ChatGPT (${model}) in batches. AI can make mistakes.` : "Connect ChatGPT in Settings › AI."}</span>
        <span role="status">{review.status}{!!uncertain && ` · ${uncertain} uncertain. Check dotted words.`}</span>
      </div>}
    </div>}
  </>;
}

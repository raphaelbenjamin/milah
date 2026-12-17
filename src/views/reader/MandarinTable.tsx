import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, errorText } from "../../lib/api";
import type { Token, WordAnswer } from "../../lib/types";
import { collectPreloadTargets } from "./pagePreload";
import { sentencePinyin, studySentences } from "./mandarinRows";

function SentenceTranslation({ sentence }: { sentence: string }) {
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function translate() {
    setBusy(true);
    setError("");
    try {
      const result = await api().aiSentence("zh", sentence, () => {});
      if (!result || result === sentence) throw new Error("Translation unavailable.");
      setAnswer(result);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }
  return <div className="mandarin-translation" aria-live="polite">
    {answer || <button type="button" disabled={busy} onClick={translate}>
      {busy ? "Translating…" : error ? "Try again" : "Translate sentence"}
    </button>}
    {error && <span> {error}</span>}
  </div>;
}

interface Props {
  tokens: Token[];
  text: string;
  start: number;
  end: number;
  reading?: (i: number) => string;
  gloss: boolean;
  answers: Record<string, WordAnswer>;
  row: (index: number, meaning?: string) => ReactNode;
}

export function MandarinTable({ tokens, text, start, end, reading, gloss, answers, row }: Props) {
  const groups = useMemo(() => studySentences(tokens, start, end), [tokens, start, end]);
  // Include known words too. Match each occurrence by the same normalized offset used by preload.
  const { targets, keys } = useMemo(() => {
    const keys = new Map<number, string>();
    const targets = gloss ? [...collectPreloadTargets(text, tokens, start, end, {}, true, undefined, false,
      (i, key) => keys.set(i, key))] : [];
    return { targets, keys };
  }, [start, end, gloss, text, tokens]);
  const [cache, setCache] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    async function read() {
      const values: Record<string, string> = {};
      for (let a = 0; active && a < targets.length; a += 300) {
        const batch = targets.slice(a, a + 300);
        const results = await api().preloadWordBatch("zh", batch.map(([, target]) => target), true);
        results.forEach((result, j) => {
          if (result?.translation) values[batch[j][0]] = result.translation;
        });
      }
      if (active) setCache(values);
    }
    if (targets.length) void read().catch(() => {});
    return () => { active = false; };
  }, [targets]);
  function renderRow(i: number) {
    const key = keys.get(i);
    return row(i, key ? answers[key]?.translation || cache[key] : undefined);
  }
  return groups.map(({ begin, stop, source, words }) => (
    <section className="mandarin-sentence" key={begin}>
      {reading && <div className="mandarin-heading" lang="zh-Latn">{sentencePinyin(tokens, begin, stop, reading)}</div>}
      <div className="mandarin-source">{source}</div>
      <table aria-label={source}>
        <thead><tr>
          {reading && <th scope="col">Pinyin</th>}
          <th scope="col">Chinese</th>
          {gloss && <th scope="col">English</th>}
        </tr></thead>
        <tbody>{words.map(renderRow)}</tbody>
      </table>
      {gloss && <SentenceTranslation sentence={source} />}
    </section>
  ));
}

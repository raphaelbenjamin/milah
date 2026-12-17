import type { Token } from "../../lib/types";
import { sentenceBounds } from "../../lib/tokenize.ts";
import { capitalizePinyin, formatPinyinNonWord, needsPinyinSpaceAfterWord } from "../../lib/pinyinFormat.ts";

export function studySentences(tokens: Token[], start: number, end: number) {
  const groups = [];
  let from = start;
  while (from < end) {
    let first = from;
    while (first < end && !tokens[first].w) first++;
    if (first === end) break;
    const [a, b] = sentenceBounds(tokens, first);
    const stop = Math.min(end, b);
    const words = [];
    for (let i = first; i < stop; i++) if (tokens[i].w) words.push(i);
    const begin = Math.max(a, from);
    const source = tokens.slice(begin, stop).map(token => token.t).join("").trim();
    groups.push({ begin, stop, source, words });
    from = stop;
  }
  return groups;
}

export function sentencePinyin(tokens: Token[], begin: number, stop: number, reading: (i: number) => string) {
  let text = "";
  let capitalize = true;
  for (let i = begin; i < stop; i++) {
    const token = tokens[i];
    if (!token.w) {
      text += formatPinyinNonWord(token.t, tokens[i + 1]);
      if (/[“「『]/.test(token.t) && /[:：]\s*$/u.test(tokens[i - 1]?.t ?? "")) capitalize = true;
      continue;
    }
    const word = reading(i);
    if (!word) return "";
    text += capitalize ? capitalizePinyin(word) : word;
    if (needsPinyinSpaceAfterWord(tokens[i + 1])) text += " ";
    capitalize = false;
  }
  return text.trim();
}

// Only use a grammatical label where the surrounding construction supports it.
export function studyFallback(tokens: Token[], i: number, dictionary?: string) {
  const word = tokens[i].t;
  const before = tokens[i - 1]?.t;
  const after = tokens[i + 1];
  if (word === "的") {
    if (!after?.w) return "final particle";
    return /^(我|你|他|她|它|人|店|我们|他们|朋友)$/.test(before ?? "") ? "possessive particle" : "attributive particle";
  }
  if (word === "吗" || word === "嗎") return "question particle";
  if (/^[一二三四五六七八九十两兩这這那每几幾]$/.test(before ?? "")) {
    if (word === "家") return "classifier (businesses)";
    if (word === "张" || word === "張") return "classifier (flat objects)";
    if (word === "个" || word === "個") return "classifier";
  }
  if (word === "把" && after?.w && !/^[一两兩几幾这這那]$/.test(before ?? "") &&
      /^(放|剪|拿|给|給|送|打开|打開|关|關|弄|做|写|寫|吃|喝|带|帶)$/.test(tokens[i + 2]?.t ?? "")) return "object marker";
  if ((word === "长" || word === "長") && tokens[i - 2]?.t === "短" && /^(和|与|與|或|跟)$/.test(before ?? "")) return "long";
  if (word === "声音" || word === "聲音") {
    if (before === "把" && after?.t === "放") return "volume";
    if (before === "的" && /^(我|你|他|她|人|朋友)$/.test(tokens[i - 2]?.t ?? "")) return "voice";
  }
  return dictionary?.split(/[;；]/)[0].trim() || "—";
}

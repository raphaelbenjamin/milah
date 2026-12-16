import { addDict, addTraditionalDict, customPinyin, pinyin } from "pinyin-pro";
import modern from "@pinyin-pro/data/modern";
import traditional from "@pinyin-pro/data/traditional";
import type { Token } from "./types";

addTraditionalDict(traditional);
addDict(modern);
customPinyin({
  还钱: "huán qián", 还债: "huán zhài", 还书: "huán shū", 还要: "hái yào",
  多少: "duō shao", 多少钱: "duō shao qián",
});

function alternatives(first: string, others: string[]) {
  // Neutral tone can depend on context. Keep the umlaut in ü.
  const choices = new Set([first, ...others]);
  for (const part of [...choices]) choices.add(part.normalize("NFD").replace(/[\u0300\u0301\u0304\u030c]/g, "").normalize("NFC"));
  return [...choices];
}

export type Target = [number, string, string[][]];
export type Batch = { context: string; words: Target[] };
export type Review = [number, string, string[], string][];
export type Reading = { text: string; gloss?: string; uncertain?: boolean };

function spell(parts: string[]) {
  return parts.map((part, i) => i && /^[aoe]/i.test(part.normalize("NFD")) ? "’" + part : part).join("");
}

// Derive display labels from whole passages. Never tokenize the transliteration.
export function prepare(tokens: Token[]) {
  const readings: Reading[] = tokens.map(token => ({ text: token.t }));
  const batches: Batch[] = [];
  for (let start = 0; start < tokens.length;) {
    let end = start;
    let count = 0;
    while (end < tokens.length && count < 48 && end - start < 120) {
      const token = tokens[end++];
      if (token.w) count++;
      if (count >= 30 && /[。！？\n]/.test(token.t)) break;
    }
    const from = Math.max(0, start - 10);
    const passage = tokens.slice(from, end + 10);
    const context = passage.map(token => token.t).join("");
    const chars = pinyin(context, { type: "all", traditional: true, segmentit: 2 });
    const words: Target[] = [];
    let offset = 0;
    for (let i = from; i < end; i++) {
      const { t, w } = tokens[i];
      const length = Array.from(t).length;
      const slice = chars.slice(offset, offset + length);
      offset += length;
      if (i < start || !w || !/\p{Script=Han}/u.test(t)) continue;
      if (slice.map(c => c.origin).join("") !== t || slice.some(c => !c.isZh)) {
        readings[i].uncertain = true;
        continue;
      }
      readings[i].text = spell(slice.map(c => c.pinyin));
      words.push([i, t, slice.map(c => alternatives(c.pinyin, c.polyphonic))]);
    }
    if (words.length) {
      const excerpt = (a: number, b: number) => tokens.slice(a, b).map(token => token.t).join("");
      const before = excerpt(from, start).slice(-200);
      const after = excerpt(end, end + 10).slice(0, 200);
      batches.push({ context: before + "⟦" + excerpt(start, end).slice(0, 7200) + "⟧" + after, words });
    }
    start = end;
  }
  return { readings, batches };
}

export function applyReview(readings: Reading[], rows: Review) {
  for (const [i, , syllables, gloss] of rows) {
    readings[i] = syllables.length ? { text: spell(syllables), gloss }
      : { ...readings[i], uncertain: true };
  }
}

import type { Token } from "./types";

export type PinyinTarget = [number, string, string, string[][]];
export type Batch = {
  start: number;
  end: number;
  annotated: string;
  words: PinyinTarget[];
};
export type ReviewRow = [number, string[], string?];
export type Review = ReviewRow[];
export type Reading = {
  text: string;
  syllables?: string[];
  uncertain?: boolean;
  correction?: string;
};

const PUNCTUATION: Record<string, string> = {
  "。": ".",
  "，": ",",
  "、": ",",
  "！": "!",
  "？": "?",
  "：": ":",
  "；": ";",
  "（": "(",
  "）": ")",
  "「": "“",
  "」": "”",
  "『": "“",
  "』": "”",
  "《": "“",
  "》": "”",
  "【": "[",
  "】": "]",
};

const OPEN_RE = /^[(\[“‘]/;
const DIGIT_START_RE = /^\d/;
const TRAIL_SPACE_RE = /[.,!?:;”’)\]…\d]$/;

export function spellSyllables(parts: string[], syllableDots = false): string {
  if (!parts.length) return "";
  if (syllableDots) return parts.map((part, i) => i && part !== "r" ? "·" + part : part).join("");
  return parts
    .map((part, i) => (i && /^[aoe]/i.test(part.normalize("NFD")) ? "’" + part : part))
    .join("");
}

export function normalizePinyinPunctuation(text: string): string {
  return text
    .replace(/——/g, " — ")
    .replace(/……/g, "…")
    .replace(/[。，、！？：；（）「」『』《》【】]/g, (c) => PUNCTUATION[c])
    .replace(/([.,!?:;])([(\[“‘])/g, "$1 $2");
}

function nextStartsWithTokenOrOpener(next?: Token): boolean {
  if (!next) return false;
  if (next.w) return true;
  const normalized = normalizePinyinPunctuation(next.t);
  return DIGIT_START_RE.test(normalized) || OPEN_RE.test(normalized);
}

export function needsPinyinSpaceAfterWord(next?: Token): boolean {
  return nextStartsWithTokenOrOpener(next);
}

export function formatPinyinNonWord(text: string, next?: Token): string {
  const latin = normalizePinyinPunctuation(text);
  if (!latin || /\s$/.test(latin)) return latin;
  return TRAIL_SPACE_RE.test(latin) && nextStartsWithTokenOrOpener(next) ? latin + " " : latin;
}

export function capitalizePinyin(text: string): string {
  if (!text) return text;
  const first = Array.from(text)[0];
  return first ? first.toUpperCase() + text.slice(first.length) : text;
}

export function formatReadingText(reading: Reading, syllableDots: boolean): string {
  return reading.syllables?.length ? spellSyllables(reading.syllables, syllableDots) : reading.text;
}

/**
 * Derive display tokens for pagination and rendering without mutating source
 * tokens (vocabulary keys and UTF-16 offsets remain tied to the Hanzi text).
 */
export function buildPinyinTokens(tokens: Token[], readings: (Reading | undefined)[], syllableDots: boolean, known?: ReadonlySet<string>): Token[] {
  if (!readings.length) return tokens;
  let sentenceStart = true;
  return tokens.map((token, i) => {
    const reading = readings[i];
    if (!reading) {
      if (!token.w && /[。！？.!?\n]/.test(token.t)) sentenceStart = true;
      else if (token.w) sentenceStart = false;
      return token;
    }
    let text = formatReadingText(reading, syllableDots);
    if (token.w) {
      if (sentenceStart && text !== token.t) text = capitalizePinyin(text);
      sentenceStart = false;
    } else {
      if (/[。！？.!?\n]/.test(token.t)) sentenceStart = true;
      text = formatPinyinNonWord(token.t, tokens[i + 1]);
    }
    if (token.w && known?.has(token.k) && /\p{Script=Han}/u.test(token.t)) return token;
    return { ...token, t: text };
  });
}

/**
 * Determine whether token `i` begins a sentence by looking back over adjacent
 * non-word tokens (O(1) — avoids scanning the whole 4-hour lesson!).
 */
export function isPinyinSentenceStart(tokens: Token[], index: number): boolean {
  for (let i = index - 1; i >= 0; i--) {
    const tk = tokens[i];
    if (tk.w) return false;
    if (/[。！？.!?\n]/.test(tk.t)) return true;
  }
  return true;
}

export function formatPinyinTokenText(
  tokens: Token[],
  index: number,
  reading: Reading | undefined,
  syllableDots: boolean,
): string | undefined {
  if (!reading) return undefined;
  const token = tokens[index];
  if (!token) return undefined;
  if (!token.w) return formatPinyinNonWord(token.t, tokens[index + 1]);
  const text = formatReadingText(reading, syllableDots);
  if (text !== token.t && isPinyinSentenceStart(tokens, index)) {
    return capitalizePinyin(text);
  }
  return text;
}

export function applyReview(readings: Reading[], rows: Review): Reading[] {
  if (!rows.length) return readings;
  const next = readings.slice();
  for (const [i, syllables, correction] of rows) {
    const current = next[i];
    if (!current) continue;
    if (syllables.length) {
      next[i] = {
        text: spellSyllables(syllables, false),
        syllables,
        correction: correction?.trim() || undefined,
      };
    } else {
      next[i] = {
        ...current,
        uncertain: true,
        correction: correction?.trim() || current.correction,
      };
    }
  }
  return next;
}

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
  if (syllableDots) return parts.join("·");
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
export function buildPinyinTokens(tokens: Token[], readings: Reading[], syllableDots: boolean): Token[] {
  if (readings.length !== tokens.length) return tokens;
  let sentenceStart = true;
  return tokens.map((token, i) => {
    const reading = readings[i];
    let text = formatReadingText(reading, syllableDots);
    if (token.w) {
      if (sentenceStart && text !== token.t) text = capitalizePinyin(text);
      sentenceStart = false;
    } else {
      if (/[。！？.!?\n]/.test(token.t)) sentenceStart = true;
      text = formatPinyinNonWord(token.t, tokens[i + 1]);
    }
    return { ...token, t: text };
  });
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

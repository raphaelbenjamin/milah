import { displayText, normalize, paginate, sentenceBounds, tokenize, type PageRange } from "../lib/tokenize";
import type { Token } from "../lib/types";

export { displayText, normalize, paginate, sentenceBounds };
export type { PageRange };

/** Exact mirror of Reader.tsx `pageOfToken` so Mac & Mobile share identical (page, anchor) coordinates. */
export function pageOfToken(pages: PageRange[], tokenIndex: number): number {
  if (!pages.length) return 0;
  for (let i = 0; i < pages.length; i++) {
    if (tokenIndex >= pages[i].start && tokenIndex < pages[i].end) return i;
  }
  return tokenIndex >= pages[pages.length - 1].end ? pages.length - 1 : 0;
}

const LETTER = /\p{L}/u;
const RTL_LANGS = new Set(["he", "ar", "fa", "ur"]);

export function isRtlLang(lang: string): boolean {
  return RTL_LANGS.has(lang);
}

/**
 * Reconstruct exact Mac Token[] from compact `{"v":2,"lens":[...]}` or full JSON array,
 * falling back cleanly to Milah's shared `tokenize()` when absent.
 */
export function decodeLessonTokens(text: string, lang: string, tokensJson?: string): Token[] {
  if (!text) return [];
  if (tokensJson) {
    try {
      const parsed = JSON.parse(tokensJson);
      if (parsed && parsed.v === 2 && Array.isArray(parsed.lens)) {
        const out: Token[] = [];
        let pos = 0;
        for (const rawLen of parsed.lens as number[]) {
          const len = Number(rawLen) || 0;
          if (len <= 0) continue;
          const end = Math.min(text.length, pos + len);
          const t = text.slice(pos, end);
          const w = LETTER.test(t);
          out.push({ t, w, k: w ? normalize(t, lang) : "", s: pos, e: end });
          pos = end;
        }
        if (pos === text.length && out.length > 0) {
          return out;
        }
      } else if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0]?.t === "string") {
        return parsed as Token[];
      }
    } catch {
      // fall back to live tokenizer
    }
  }
  return tokenize(text, lang);
}

export interface ParagraphBlock {
  index: number;
  startToken: number;
  endToken: number;
  firstWordIndex: number;
  tokens: { token: Token; index: number }[];
}

/**
 * Group flat tokens into paragraph blocks separated by newlines so the reader can
 * render with `content-visibility: auto` and smooth 60/120fps scrolling on long chapters.
 */
export function groupTokensIntoParagraphs(tokens: Token[]): ParagraphBlock[] {
  const blocks: ParagraphBlock[] = [];
  let current: { token: Token; index: number }[] = [];
  let startToken = 0;
  let firstWordIndex = -1;

  const flush = (endToken: number) => {
    if (!current.length) return;
    const hasVisible = current.some((item) => item.token.t.trim().length > 0);
    if (hasVisible) {
      blocks.push({
        index: blocks.length,
        startToken,
        endToken,
        firstWordIndex: firstWordIndex >= 0 ? firstWordIndex : startToken,
        tokens: current,
      });
    }
    current = [];
    firstWordIndex = -1;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (!tk.w && tk.t.includes("\n")) {
      flush(i);
      startToken = i + 1;
      continue;
    }
    if (!current.length) startToken = i;
    if (firstWordIndex < 0 && tk.w) firstWordIndex = i;
    current.push({ token: tk, index: i });
  }
  flush(tokens.length);
  return blocks;
}

export function extractSentence(text: string, tokens: Token[], index: number): string {
  if (!tokens.length || index < 0 || index >= tokens.length) return "";
  const [start, end] = sentenceBounds(tokens, index);
  const s = tokens[start]?.s ?? 0;
  const e = tokens[Math.max(end - 1, start)]?.e ?? s;
  return text.slice(s, e).replace(/\s+/g, " ").trim();
}

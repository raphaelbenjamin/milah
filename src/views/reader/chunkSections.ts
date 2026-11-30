import { sentenceBounds } from "../../lib/tokenize.ts";
import type { PassageChunk, Token } from "../../lib/types";

interface TokenSlice {
  index: number;
  text: string;
}

interface ChunkSlice {
  chunk: PassageChunk;
  before: TokenSlice[];
  source: TokenSlice[];
  after: TokenSlice[];
  firstWord?: number;
  lastWord?: number;
}

/** Keep punctuation outside the highlighted phrase and use the original token indexes. */
export function chunkSections(chunks: PassageChunk[], tokens: Token[], first: number, last: number, offset: number) {
  const sections: ChunkSlice[][] = [];
  let sentenceEnd = first;
  let index = first;
  for (const chunk of chunks) {
    const start = offset + chunk.start;
    const end = offset + chunk.end;
    while (index < last && tokens[index].e <= start) index++;
    const pieces: TokenSlice[] = [];
    let firstWord: number | undefined;
    let lastWord: number | undefined;
    for (let i = index; i < last && tokens[i].s < end; i++) {
      const token = tokens[i];
      const text = token.t.slice(Math.max(0, start - token.s), end - token.s);
      if (!text) continue;
      if (token.w) {
        firstWord ??= i;
        lastWord = i;
      }
      pieces.push({ index: i, text });
    }
    if (!sections.length || (firstWord !== undefined && firstWord >= sentenceEnd)) sections.push([]);
    // Cached chunks can cross punctuation. Keep the whole phrase in a single section.
    if (lastWord !== undefined && lastWord >= sentenceEnd) {
      sentenceEnd = sentenceBounds(tokens, lastWord)[1];
    }
    const from = pieces.findIndex(({ index }) => index === firstWord);
    const to = pieces.findLastIndex(({ index }) => index === lastWord) + 1;
    sections[sections.length - 1].push({
      chunk, firstWord, lastWord,
      before: from < 0 ? pieces : pieces.slice(0, from),
      source: from < 0 ? [] : pieces.slice(from, to),
      after: pieces.slice(from < 0 ? pieces.length : to),
    });
  }
  return sections;
}

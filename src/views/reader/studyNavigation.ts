import type { Term, Token } from "../../lib/types";

export function nextStudyWord(
  tokens: readonly Token[],
  terms: Readonly<Record<string, Term>>,
  start: number,
  end: number,
  anchor: number | undefined,
  direction: -1 | 1,
): number | undefined {
  let index = anchor === undefined ? (direction === 1 ? start : end - 1) : anchor + direction;
  while (index >= start && index < end) {
    const token = tokens[index];
    const status = terms[token.k]?.status ?? 0;
    if (token.w && status >= 0 && status <= 3) return index;
    index += direction;
  }
}

import type { Token } from "../../lib/types";

const CHUNK_WORDS = 5;

/**
 * Découpe la phrase [a, b) en groupes de quelques mots de tailles voisines,
 * coupés de préférence après une virgule ou un point-virgule.
 */
export function chunksOf(tokens: Token[], a: number, b: number): [number, number][] {
  const words: number[] = [];
  for (let i = a; i < b; i++) if (tokens[i].w) words.push(i);
  const n = Math.ceil(words.length / CHUNK_WORDS);
  if (n <= 1) return [[a, b]];
  // une ponctuation entre le mot j-1 et le mot j
  const pause = (j: number) => {
    for (let i = words[j - 1] + 1; i < words[j]; i++) if (/[,;:…]/.test(tokens[i].t)) return true;
    return false;
  };
  const starts = [0];
  for (let c = 1; c < n; c++) {
    const even = Math.round((c * words.length) / n);
    const prev = starts[c - 1];
    const k = [even, even - 1, even + 1].find((j) => j > prev + 1 && j < words.length - 1 && j - prev <= CHUNK_WORDS && pause(j));
    starts.push(k ?? even);
  }
  return starts.map((w, c) => [c === 0 ? a : words[w], c === n - 1 ? b : words[starts[c + 1]]]);
}

/** Old Mandarin alignments may cover two newly separated one-character words.
 * Interpolate only exact pairs in memory. Keep the original media and offsets. */
export function splitMandarinTimings(raw: number[][], tokens: Token[]) {
  const result: number[][] = [];
  let i = 0;
  for (const timing of raw) {
    const [start, end, from, to] = timing;
    while (i < tokens.length && tokens[i].s < start) i++;
    if (end === start + 2 && to > from && tokens[i]?.s === start && tokens[i + 1]?.e === end &&
        tokens[i].w && tokens[i + 1].w && /^\p{Script=Han}{2}$/u.test(tokens[i].t + tokens[i + 1].t)) {
      const mid = (from + to) / 2;
      result.push([start, start + 1, from, mid], [start + 1, end, mid, to]);
    } else result.push(timing);
  }
  return result;
}

export function phraseTiming(raw: number[][], tokens: Token[], a: number, b: number, offset: number, full = false) {
  if (!tokens[a] || !tokens[b - 1] || a >= b) return null;
  const first = tokens[a].s;
  const last = tokens[b - 1].e;
  const rows = raw.filter(([start, end, from, to]) =>
    start < last && end > first && Number.isFinite(from) && Number.isFinite(to) && to > from);
  if (!rows.length) return null;
  if (full) {
    let firstWord = a;
    let lastWord = b - 1;
    while (firstWord < b && !tokens[firstWord].w) firstWord++;
    while (lastWord >= a && !tokens[lastWord].w) lastWord--;
    if (firstWord > lastWord || rows[0][0] > tokens[firstWord].s || rows.at(-1)![1] < tokens[lastWord].e) return null;
  }
  const start = Math.max(0, rows[0][2] + offset - (full ? 0.14 : 0.08));
  const end = rows[rows.length - 1][3] + offset + (full ? 0.25 : 0.1);
  return end > start ? { start, end } : null;
}

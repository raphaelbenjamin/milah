import type { Token } from "../../lib/types";
import { splitMandarinTimings } from "./phrase.ts";

export function lastLE(n: number, get: (i: number) => number, x: number): number {
  let lo = 0, hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (get(mid) <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// Partial imports and alignment seams can contain invalid spans or backwards
// timestamps. Keep only searchable rows in source order without editing storage.
export function playbackTiming(json: string | null | undefined, lang: string, tokens: Token[]) {
  if (!json) return null;
  let saved: unknown;
  try { saved = JSON.parse(json); } catch { return null; }
  if (!Array.isArray(saved)) return null;
  const valid = saved.filter((r): r is number[] => Array.isArray(r) && r.length >= 4 &&
    Number.isInteger(r[0]) && Number.isInteger(r[1]) && r[0] >= 0 && r[1] > r[0] &&
    Number.isFinite(r[2]) && Number.isFinite(r[3]) && r[2] >= 0 && r[3] >= r[2]);
  const raw: number[][] = [], tokIdx: number[] = [];
  let i = 0;
  for (const row of lang === "zh" ? splitMandarinTimings(valid, tokens) : valid) {
    const [start, end, from] = row;
    const prev = raw.at(-1);
    if (prev && (start < prev[0] || from < prev[2])) continue;
    // Do not advance the scan for a corrupt row beyond the end of the lesson.
    if (start >= (tokens.at(-1)?.e ?? 0)) continue;
    while (i < tokens.length && (!tokens[i].w || tokens[i].e <= start)) i++;
    if (!tokens[i] || tokens[i].s >= end) continue;
    raw.push(row);
    tokIdx.push(i);
  }
  if (!raw.length) return null;
  let hint = -1;
  return {
    raw, tokIdx,
    at(seconds: number, lead: number, offset: number) {
      const target = seconds + lead - offset;
      // O(1) advancing cursor during continuous forward playback; binary search fallback on seeks/jumps.
      if (hint >= 0 && hint < raw.length && raw[hint][2] <= target) {
        let next = hint;
        const limit = Math.min(raw.length - 1, hint + 4);
        while (next < limit && raw[next + 1][2] <= target) next++;
        if (next + 1 >= raw.length || raw[next + 1][2] > target) {
          hint = next;
          return tokIdx[hint] ?? -1;
        }
      }
      hint = lastLE(raw.length, j => raw[j][2], target);
      return tokIdx[hint] ?? -1;
    },
    seekIndex(token: number) {
      return Math.min(raw.length - 1, lastLE(tokIdx.length, j => tokIdx[j], token - 1) + 1);
    },
  };
}

import type { Token } from "../../lib/types";

export interface AlignChunk {
  index: number;
  startChar: number;
  endChar: number;
  startToken: number;
  endToken: number;
  approxStartSec: number;
  approxEndSec: number;
}

export interface ChunkAnchor {
  alignedStart: number;
  alignedEnd: number;
  driftSec: number;
}

const SENTENCE_END = /[.!?…;。！？।؟׃\n]/;
const DEFAULT_TARGET_SECS = 22;
const MAX_CHUNK_WORDS = 110;
const MAX_CHUNK_CHARS = 240;

/**
 * Partition a timed lesson into sentence-aligned ~22 s chunks (independent of
 * Pages vs Scroll layout) so each chunk fits cleanly inside ~1 Whisper window.
 */
export function buildAlignChunks(
  tokens: Token[],
  rawTimings: number[][] | null | undefined,
  targetSecs = DEFAULT_TARGET_SECS,
): AlignChunk[] {
  if (!tokens.length || !rawTimings?.length) return [];

  // Map each word token index -> [t0, t1] via binary search over UTF-16 spans.
  const wordTime = new Map<number, [number, number]>();
  let ti = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.w) continue;
    while (ti < rawTimings.length && rawTimings[ti][1] <= tok.s) ti++;
    const row = rawTimings[ti];
    if (row && row[0] < tok.e && row[1] > tok.s && Number.isFinite(row[2]) && Number.isFinite(row[3])) {
      wordTime.set(i, [row[2], Math.max(row[2], row[3])]);
    }
  }
  if (!wordTime.size) return [];

  // Group tokens into sentence spans so chunk cuts land naturally at sentence ends.
  const sentences: Array<{
    startToken: number;
    endToken: number;
    startChar: number;
    endChar: number;
    startSec: number;
    endSec: number;
    words: number;
    chars: number;
  }> = [];

  let sStart = 0;
  const pushSentence = (from: number, to: number) => {
    let startChar = -1;
    let endChar = -1;
    let startSec = Number.POSITIVE_INFINITY;
    let endSec = -1;
    let words = 0;
    let chars = 0;
    for (let i = from; i < to; i++) {
      const tok = tokens[i];
      if (!tok.w) continue;
      if (startChar === -1) startChar = tok.s;
      endChar = tok.e;
      words++;
      chars += tok.e - tok.s;
      const tm = wordTime.get(i);
      if (tm) {
        if (tm[0] < startSec) startSec = tm[0];
        if (tm[1] > endSec) endSec = tm[1];
      }
    }
    if (words > 0 && startChar >= 0 && endChar > startChar && Number.isFinite(startSec) && endSec >= startSec) {
      sentences.push({
        startToken: from,
        endToken: to,
        startChar,
        endChar,
        startSec,
        endSec,
        words,
        chars,
      });
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.w && SENTENCE_END.test(tok.t)) {
      pushSentence(sStart, i + 1);
      sStart = i + 1;
    }
  }
  if (sStart < tokens.length) pushSentence(sStart, tokens.length);

  // Split any single giant unpunctuated sentence into bounded token slices.
  const units: typeof sentences = [];
  for (const s of sentences) {
    if (s.endSec - s.startSec <= targetSecs * 1.6 && s.words <= MAX_CHUNK_WORDS && s.chars <= MAX_CHUNK_CHARS) {
      units.push(s);
      continue;
    }
    let sliceStart = s.startToken;
    let sliceWords = 0;
    let sliceChars = 0;
    let sliceFirstSec = -1;
    for (let i = s.startToken; i < s.endToken; i++) {
      const tok = tokens[i];
      if (!tok.w) continue;
      const tm = wordTime.get(i);
      if (tm && sliceFirstSec < 0) sliceFirstSec = tm[0];
      sliceWords++;
      sliceChars += tok.e - tok.s;
      const elapsed = tm && sliceFirstSec >= 0 ? tm[1] - sliceFirstSec : 0;
      if (elapsed >= targetSecs || sliceWords >= MAX_CHUNK_WORDS || sliceChars >= MAX_CHUNK_CHARS) {
        const beforeLen = sentences.length;
        pushSentence(sliceStart, i + 1);
        if (sentences.length > beforeLen) units.push(sentences.pop()!);
        sliceStart = i + 1;
        sliceWords = 0;
        sliceChars = 0;
        sliceFirstSec = -1;
      }
    }
    if (sliceStart < s.endToken) {
      const beforeLen = sentences.length;
      pushSentence(sliceStart, s.endToken);
      if (sentences.length > beforeLen) units.push(sentences.pop()!);
    }
  }

  const chunks: AlignChunk[] = [];
  let cur: {
    startToken: number;
    endToken: number;
    startChar: number;
    endChar: number;
    startSec: number;
    endSec: number;
    words: number;
    chars: number;
  } | null = null;

  const flush = () => {
    if (!cur) return;
    chunks.push({
      index: chunks.length,
      startChar: cur.startChar,
      endChar: cur.endChar,
      startToken: cur.startToken,
      endToken: cur.endToken,
      approxStartSec: cur.startSec,
      approxEndSec: cur.endSec,
    });
    cur = null;
  };

  for (const u of units) {
    if (!cur) {
      cur = { ...u };
      continue;
    }
    const combinedDur = Math.max(cur.endSec, u.endSec) - Math.min(cur.startSec, u.startSec);
    const curDur = cur.endSec - cur.startSec;
    const combinedWords = cur.words + u.words;
    const combinedChars = cur.chars + u.chars;
    const wouldOverflow =
      (curDur >= targetSecs * 0.65 && combinedDur > targetSecs * 1.18) ||
      combinedWords > MAX_CHUNK_WORDS ||
      combinedChars > MAX_CHUNK_CHARS;

    if (wouldOverflow) {
      flush();
      cur = { ...u };
    } else {
      cur.endToken = u.endToken;
      cur.endChar = u.endChar;
      cur.startSec = Math.min(cur.startSec, u.startSec);
      cur.endSec = Math.max(cur.endSec, u.endSec);
      cur.words = combinedWords;
      cur.chars = combinedChars;
    }
  }
  flush();

  // Merge a tiny orphan tail chunk into the previous chunk if it stays comfortably short.
  if (chunks.length >= 2) {
    const last = chunks[chunks.length - 1];
    const prev = chunks[chunks.length - 2];
    const tailDur = last.approxEndSec - last.approxStartSec;
    const combinedDur = last.approxEndSec - prev.approxStartSec;
    if (tailDur < 6 && combinedDur <= targetSecs + 10) {
      prev.endChar = last.endChar;
      prev.endToken = last.endToken;
      prev.approxEndSec = last.approxEndSec;
      chunks.pop();
    }
  }

  return chunks;
}

/**
 * Locate the chunk containing the current playhead / spoken token.
 */
export function findActiveChunk(chunks: AlignChunk[], timeSec: number, cursorTokenIdx = -1): number {
  if (!chunks.length) return -1;
  if (cursorTokenIdx >= 0) {
    let lo = 0;
    let hi = chunks.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const c = chunks[mid];
      if (cursorTokenIdx < c.startToken) hi = mid - 1;
      else if (cursorTokenIdx >= c.endToken) lo = mid + 1;
      else return mid;
    }
    return Math.max(0, Math.min(chunks.length - 1, lo));
  }
  let lo = 0;
  let hi = chunks.length - 1;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (chunks[mid].approxStartSec <= timeSec) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/**
 * Minecraft-style render-distance picker: prioritizes current chunk C first,
 * then lookahead chunks C+1 .. C+lookahead.
 */
export function pickNextAlignChunk(
  chunks: AlignChunk[],
  activeIdx: number,
  aligned: ReadonlySet<number>,
  failed: ReadonlySet<number>,
  lookahead = 2,
): AlignChunk | null {
  if (!chunks.length || activeIdx < 0) return null;
  const end = Math.min(chunks.length - 1, activeIdx + Math.max(0, lookahead));
  for (let idx = activeIdx; idx <= end; idx++) {
    if (!aligned.has(idx) && !failed.has(idx)) return chunks[idx];
  }
  return null;
}

/**
 * Compute the audio search window [clipStart, clipEnd] for chunkIdx, chaining
 * measured drift from the previous aligned chunk whenever available.
 */
export function computeChunkClipHint(
  chunks: AlignChunk[],
  chunkIdx: number,
  anchors: ReadonlyMap<number, ChunkAnchor>,
  mediaDuration?: number,
): [number, number] | null {
  const chunk = chunks[chunkIdx];
  if (!chunk) return null;
  const expectedDur = Math.max(4, chunk.approxEndSec - chunk.approxStartSec);
  let start: number;
  let end: number;

  const prev = anchors.get(chunkIdx - 1);
  if (prev) {
    // Tight drift-chained window anchored directly to the real end of chunk C-1.
    start = Math.max(0, prev.alignedEnd - 2.5);
    end = prev.alignedEnd + expectedDur + 7.0;
  } else {
    // Check up to 3 chunks back for a recent drift estimate (e.g., if C-1 was skipped).
    let nearbyDrift: number | null = null;
    for (let back = 2; back <= 3; back++) {
      const a = anchors.get(chunkIdx - back);
      if (a) {
        nearbyDrift = a.driftSec;
        break;
      }
    }
    if (nearbyDrift != null) {
      start = Math.max(0, chunk.approxStartSec + nearbyDrift - 6.0);
      end = chunk.approxEndSec + nearbyDrift + 8.0;
    } else {
      // Cold seek / unanchored chunk: wider +/-10 s search window to catch existing drift.
      start = Math.max(0, chunk.approxStartSec - 10.0);
      end = chunk.approxEndSec + 10.0;
    }
  }

  if (mediaDuration != null && Number.isFinite(mediaDuration) && mediaDuration > 0) {
    end = Math.min(mediaDuration, end);
  }
  if (end - start > 120) end = start + 120;
  if (end <= start + 0.5) return null;
  return [Math.round(start * 100) / 100, Math.round(end * 100) / 100];
}

export function alignLessonFingerprint(textLength: number, chunkCount: number): string {
  return `v1:${textLength}:${chunkCount}`;
}

export function encodeAlignedChunks(fingerprint: string, aligned: ReadonlySet<number>): string {
  const sorted = [...aligned].filter((n) => Number.isInteger(n) && n >= 0).sort((a, b) => a - b);
  if (!sorted.length) return `${fingerprint}|`;
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const n = sorted[i];
    if (n === prev + 1) {
      prev = n;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = n;
      prev = n;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return `${fingerprint}|${ranges.join(",")}`;
}

export function decodeAlignedChunks(raw: string | undefined, expectedFingerprint: string): Set<number> {
  const out = new Set<number>();
  if (!raw) return out;
  const sep = raw.indexOf("|");
  if (sep < 0) return out;
  if (raw.slice(0, sep) !== expectedFingerprint) return out;
  const body = raw.slice(sep + 1).trim();
  if (!body) return out;
  for (const part of body.split(",")) {
    const dash = part.indexOf("-");
    if (dash < 0) {
      const n = Number(part);
      if (Number.isInteger(n) && n >= 0) out.add(n);
    } else {
      const a = Number(part.slice(0, dash));
      const b = Number(part.slice(dash + 1));
      if (Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= a && b - a <= 5000) {
        for (let k = a; k <= b; k++) out.add(k);
      }
    }
  }
  return out;
}

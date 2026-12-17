import type { Token } from "../../lib/types";

export interface ScrollChunk {
  index: number;
  start: number;
  end: number;
  hanChars: number;
  otherChars: number;
  paragraphs: number;
  rows: number;
}

const HAN_RE = /\p{Script=Han}/u;
const TARGET_TOKENS = 160;
const HARD_MAX_TOKENS = 280;

/**
 * Partition tokens into stable paragraph/sentence-aligned chunks (~160 tokens each)
 * so scroll mode only mounts the ~9 chunks near the viewport (O(1) live DOM nodes).
 */
export function buildScrollChunks(tokens: Token[], studyTable = false): ScrollChunk[] {
  const chunks: ScrollChunk[] = [];
  if (!tokens.length) return chunks;

  let start = 0;
  let hanChars = 0;
  let otherChars = 0;
  let paragraphs = 1;
  let rows = 0;

  const flush = (end: number) => {
    if (end <= start) return;
    chunks.push({ index: chunks.length, start, end, hanChars, otherChars, paragraphs, rows });
    rows = 0;
    start = end;
    hanChars = 0;
    otherChars = 0;
    paragraphs = 1;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.w) {
      rows++;
      if (HAN_RE.test(tk.t)) hanChars += Array.from(tk.t).length;
      else otherChars += tk.t.length;
    } else {
      otherChars += tk.t.length;
      if (tk.t.includes("\n")) paragraphs++;
    }

    const len = i - start + 1;
    const isParaBreak = !tk.w && /\n[^\S\n]*$/.test(tk.t);
    const isSentenceBreak = !tk.w && /[。！？.!?;]/.test(tk.t);
    if (studyTable) {
      if ((rows >= 36 && (isParaBreak || isSentenceBreak)) || len >= HARD_MAX_TOKENS) {
        while (i + 1 < tokens.length && !tokens[i + 1].w && /^[”’」』】）]+$/.test(tokens[i + 1].t)) i++;
        flush(i + 1);
      }
    } else if ((len >= TARGET_TOKENS && isParaBreak) || (len >= HARD_MAX_TOKENS && (isParaBreak || isSentenceBreak)) || len >= HARD_MAX_TOKENS + 80) {
      flush(i + 1);
    }
  }
  flush(tokens.length);
  return chunks;
}

export function chunkIndexOfToken(chunks: ScrollChunk[], tokenIndex: number): number {
  if (!chunks.length) return -1;
  if (tokenIndex <= 0) return 0;
  let lo = 0;
  let hi = chunks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tokenIndex < chunks[mid].start) hi = mid - 1;
    else if (tokenIndex >= chunks[mid].end) lo = mid + 1;
    else return mid;
  }
  return chunks.length - 1;
}

export function estimateChunkHeights(
  chunks: ScrollChunk[],
  opts: { width: number; fontSize: number; lineHeight: number; pinyinOnly: boolean; chineseStudy: boolean; studyTable?: boolean },
): Float64Array {
  const out = new Float64Array(chunks.length);
  const colWidth = Math.max(240, opts.width);
  const linePx = opts.fontSize * (opts.chineseStudy ? Math.max(opts.lineHeight, 2.7) : opts.lineHeight);
  // Calibrated character width: Pinyin words average ~1.65em per Han character (previously 2.5em overestimated by ~1.5x).
  const hanWidthPx = opts.fontSize * (opts.pinyinOnly ? 1.65 : opts.chineseStudy ? 2.2 : 1.04);
  const otherWidthPx = opts.fontSize * 0.56;
  const paraGapPx = opts.fontSize * 0.95;

  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (opts.studyTable) {
      out[i] = Math.round(opts.fontSize * (c.rows * 1.8 + Math.max(c.paragraphs, c.rows / 12) * 7));
      continue;
    }
    const totalPx = c.hanChars * hanWidthPx + c.otherChars * otherWidthPx;
    const lines = Math.max(c.paragraphs, Math.ceil(totalPx / colWidth) + Math.max(0, c.paragraphs - 1) * 0.35);
    out[i] = Math.max(linePx, Math.round(lines * linePx + c.paragraphs * paraGapPx));
  }
  return out;
}

export function computePrefixOffsets(heights: Float64Array): Float64Array {
  const offsets = new Float64Array(heights.length + 1);
  let acc = 0;
  for (let i = 0; i < heights.length; i++) {
    offsets[i] = acc;
    acc += heights[i];
  }
  offsets[heights.length] = acc;
  return offsets;
}

export interface CommittedVirtualLayout {
  mountStart: number;
  mountEnd: number;
  topSpacer: number;
  chunkHeights: Map<number, number>;
}

export interface VirtualCommitResult {
  changed: boolean;
  scrollDelta: number;
  topSpacer: number;
  bottomSpacer: number;
}

/**
 * Single authoritative geometry ledger for virtualized scroll chunks.
 *
 * Unlike splitting estimated offsets in `useMemo` from imperative DOM spacer writes,
 * this ledger is the sole source of truth for both React renders (`topSpacer` / `bottomSpacer`)
 * and post-commit measurement compensation.
 *
 * Zero-jump invariance proof:
 * For any chunk K mounted both before and after commit, its exact document Y inside `.page`
 * moved from:
 *   preTop(K)  = committed.topSpacer + sum_{j = committed.mountStart}^{K - 1} committed.chunkHeights[j]
 * to:
 *   postTop(K) = this.offsets[K]
 * Adding `scrollDelta = postTop(K) - preTop(K)` to `sc.scrollTop` cancels every height change
 * above K (newly mounted/unmounted chunks, spacer updates, async Pinyin reflows) to 0px error.
 */
export class VirtualScrollLedger {
  readonly heights: Float64Array;
  offsets: Float64Array;
  committed: CommittedVirtualLayout | null = null;

  constructor(initialHeights: Float64Array) {
    this.heights = new Float64Array(initialHeights);
    this.offsets = computePrefixOffsets(this.heights);
  }

  get count(): number {
    return this.heights.length;
  }

  get totalHeight(): number {
    return this.offsets[this.count] ?? 0;
  }

  topSpacer(mountStart: number): number {
    if (this.count === 0) return 0;
    const idx = Math.max(0, Math.min(this.count, mountStart));
    return this.offsets[idx] ?? 0;
  }

  bottomSpacer(mountEnd: number): number {
    if (this.count === 0) return 0;
    const after = Math.max(0, Math.min(this.count, mountEnd + 1));
    return Math.max(0, this.totalHeight - (this.offsets[after] ?? this.totalHeight));
  }

  resetCommitted(): void {
    this.committed = null;
  }

  commit(
    mountStart: number,
    mountEnd: number,
    measured: ReadonlyMap<number, number>,
    preViewTop: number,
    compensate: boolean,
  ): VirtualCommitResult {
    let changed = false;
    const nextHeights = new Map<number, number>();
    for (let i = mountStart; i <= mountEnd && i < this.count; i++) {
      const m = measured.get(i);
      const h = m !== undefined && m > 0 ? m : this.heights[i];
      nextHeights.set(i, h);
      if (m !== undefined && m > 0 && Math.abs(m - this.heights[i]) > 0.5) {
        this.heights[i] = m;
        changed = true;
      }
    }
    if (changed) {
      this.offsets = computePrefixOffsets(this.heights);
    }

    let scrollDelta = 0;
    const prev = this.committed;
    if (compensate && prev) {
      const overlapStart = Math.max(prev.mountStart, mountStart);
      const overlapEnd = Math.min(prev.mountEnd, mountEnd);
      if (overlapStart <= overlapEnd) {
        // Compute pre-commit document Y for each chunk in prev's window up to the first visible overlap chunk.
        let y = prev.topSpacer;
        let anchorIdx = -1;
        let anchorPreTop = 0;
        for (let i = prev.mountStart; i <= overlapEnd; i++) {
          const prevH = prev.chunkHeights.get(i) ?? this.heights[i] ?? 0;
          if (i >= overlapStart) {
            anchorIdx = i;
            anchorPreTop = y;
            if (y + prevH > preViewTop) break;
          }
          y += prevH;
        }
        if (anchorIdx >= 0) {
          const anchorPostTop = this.offsets[anchorIdx] ?? 0;
          const rawDelta = anchorPostTop - anchorPreTop;
          if (Math.abs(rawDelta) > 0.5) scrollDelta = rawDelta;
        }
      }
    }

    const topSpacer = this.topSpacer(mountStart);
    const bottomSpacer = this.bottomSpacer(mountEnd);
    this.committed = { mountStart, mountEnd, topSpacer, chunkHeights: nextHeights };
    return { changed, scrollDelta, topSpacer, bottomSpacer };
  }
}

export interface VirtualWindow {
  visibleStart: number;
  visibleEnd: number;
  mountStart: number;
  mountEnd: number;
}

export function visibleChunkRange(
  offsets: Float64Array,
  scrollTop: number,
  viewportHeight: number,
  headerHeight: number,
  overscanBefore = 3,
  overscanAfter = 5,
): VirtualWindow {
  const n = offsets.length - 1;
  if (n <= 0) return { visibleStart: 0, visibleEnd: 0, mountStart: 0, mountEnd: 0 };

  const viewTop = Math.max(0, scrollTop - headerHeight);
  const viewBottom = Math.max(viewTop + 1, scrollTop + viewportHeight - headerHeight);

  // First chunk whose bottom (offsets[i + 1]) > viewTop
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1] <= viewTop) lo = mid + 1;
    else hi = mid;
  }
  const visibleStart = lo;

  // Last chunk whose top (offsets[i]) < viewBottom
  lo = visibleStart;
  hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] < viewBottom) lo = mid;
    else hi = mid - 1;
  }
  const visibleEnd = lo;

  return {
    visibleStart,
    visibleEnd,
    mountStart: Math.max(0, visibleStart - overscanBefore),
    mountEnd: Math.min(n - 1, visibleEnd + overscanAfter),
  };
}

/** Standard lessons keep one continuous DOM from open to close. Reserve
 * windowing for book-sized texts and expensive Mandarin table layouts. */
export function needsWindowing(tokenCount: number, studyTable: boolean, pinyin: boolean) {
  return tokenCount > (studyTable ? 450 : pinyin ? 1800 : 6000);
}

/** Keep an inner runway. Reversing over one boundary must not repeatedly
 * prepend/remove the same paragraph while WebKit is decelerating. */
export function bufferedWindow(current: VirtualWindow, visible: VirtualWindow, count: number): VirtualWindow {
  if (visible.visibleStart >= current.mountStart + (current.mountStart === 0 ? 0 : 1) &&
      visible.visibleEnd <= current.mountEnd - (current.mountEnd === count - 1 ? 0 : 1)) return current;
  return { ...visible, mountStart: Math.max(0, visible.visibleStart - 5),
    mountEnd: Math.min(count - 1, visible.visibleEnd + 6) };
}

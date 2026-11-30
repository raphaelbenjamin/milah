/** Find the last source word whose bottom fits above a viewport line. */
export function wordAbove(words: NodeListOf<HTMLElement>, line: number): number | undefined {
  let low = 0;
  let high = words.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (words[mid].getBoundingClientRect().bottom <= line + 1) low = mid + 1;
    else high = mid;
  }
  return low > 0 ? Number(words[low - 1].dataset.i) : undefined;
}

export function scrollReadEnd(scroller: HTMLElement, source: HTMLElement, tokenCount: number): number {
  if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) return tokenCount;
  const line = scroller.getBoundingClientRect().top + scroller.clientHeight;
  const word = wordAbove(source.querySelectorAll<HTMLElement>("[data-i]"), line);
  return word === undefined ? 0 : word + 1;
}

/** Advance a screen at a time once the next spoken word falls below the visible text. */
export function playbackScrollTarget(
  word: { top: number; bottom: number },
  viewport: { top: number; bottom: number; height: number },
  scrollTop: number,
  maxScroll: number,
  requested: boolean,
): number | undefined {
  if (!requested && word.bottom <= viewport.bottom + 1) return;
  // Leave a little breathing room above the new line. The explicit return still centers it.
  const inset = requested ? viewport.height * 0.35 : 16;
  const target = Math.max(0, Math.min(maxScroll, scrollTop + word.top - viewport.top - inset));
  if (Math.abs(target - scrollTop) > 2) return target;
}

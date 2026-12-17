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

/** Advance a screen at a time once the spoken word leaves the visible text (below or above). */
export function playbackScrollTarget(
  word: { top: number; bottom: number },
  viewport: { top: number; bottom: number; height: number },
  scrollTop: number,
  maxScroll: number,
  requested: boolean,
): number | undefined {
  if (!requested && word.top >= viewport.top - 1 && word.bottom <= viewport.bottom + 1) return;
  // Leave breathing room above the new line; explicit returns center comfortably; upward follow leaves room above.
  const inset = requested ? viewport.height * 0.35 : word.top < viewport.top - 1 ? viewport.height * 0.25 : 16;
  const target = Math.max(0, Math.min(maxScroll, scrollTop + word.top - viewport.top - inset));
  if (Math.abs(target - scrollTop) > 2) return target;
}

/** Pure viewport visibility of a target word: -1 above, 0 visible, 1 below. */
export function tokenVisibility(
  word: { top: number; bottom: number },
  viewport: { top: number; bottom: number },
  tolerance = 2,
): -1 | 0 | 1 {
  if (word.bottom <= viewport.top + tolerance) return -1;
  if (word.top >= viewport.bottom - tolerance) return 1;
  return 0;
}

/**
 * Whether a manually scrolled reader should seamlessly re-engage auto-follow once scrolling settles.
 * Requires the spoken word to sit comfortably inside the viewport (away from the auto-advance bottom edge)
 * so re-engaging never unexpectedly yanks the page.
 */
export function shouldAutoReattach(
  word: { top: number; bottom: number },
  viewport: { top: number; bottom: number },
): boolean {
  return word.top >= viewport.top + 2 && word.bottom <= viewport.bottom - 20;
}

/** In continuous text, move before the next line disappears. Keep paged
 * reading's full-page step independent from this comfort band. */
export function continuousTarget(
  word: { top: number; bottom: number },
  view: { top: number; bottom: number; height: number },
  top: number, max: number, requested: boolean,
) {
  const margin = Math.min(view.height * 0.18, (word.bottom - word.top) * 1.6);
  if (!requested && word.top >= view.top - 1 && word.bottom <= view.bottom - margin) return;
  return playbackScrollTarget(word, view, top, max, true);
}

/** WebKit owns both wheel momentum and the entire return glide. Never
 * drive a trackpad scroll by writing scrollTop on successive frames. */
export class ReaderScrollDriver {
  private flight?: { element: HTMLElement; top: number; timer: number; done: () => void };
  private written?: { element: HTMLElement; top: number };

  get moving() { return !!this.flight; }

  cancel() {
    this.written = undefined;
    const flight = this.flight;
    if (!flight) return;
    this.flight = undefined;
    window.clearTimeout(flight.timer);
    // Stop only our own in-flight return. Normal wheel input never writes.
    const element = flight.element;
    if (element.isConnected) element.scrollTo({ top: element.scrollTop, behavior: "instant" });
  }

  jump(element: HTMLElement, target: number) {
    this.cancel();
    const top = Math.max(0, Math.min(element.scrollHeight - element.clientHeight, target));
    if (Math.abs(element.scrollTop - top) >= 0.5) element.scrollTo({ top, behavior: "instant" });
    this.written = { element, top: element.scrollTop };
  }

  follow(element: HTMLElement, top: number, reduced: boolean, done: () => void) {
    this.cancel();
    if (reduced || Math.abs(top - element.scrollTop) > element.clientHeight * 2.5) {
      this.jump(element, top);
      done();
      return;
    }
    const flight = { element, top, timer: 0, done };
    this.flight = flight;
    // Also cover a no-op scroll, a hidden window or a missed terminal event.
    flight.timer = window.setTimeout(() => this.finish(flight), 900);
    element.scrollTo({ top, behavior: "smooth" });
  }

  private finish(flight: NonNullable<ReaderScrollDriver["flight"]>) {
    if (this.flight !== flight) return;
    this.flight = undefined;
    window.clearTimeout(flight.timer);
    this.written = { element: flight.element, top: flight.element.scrollTop };
    flight.done();
  }

  owns(element: HTMLElement) {
    const flight = this.flight;
    if (flight && flight.element === element) {
      if (Math.abs(element.scrollTop - flight.top) < 1) this.finish(flight);
      return true;
    }
    const written = this.written;
    this.written = undefined;
    return written?.element === element && Math.abs(element.scrollTop - written.top) < 1;
  }
}

/** Punctuation and trailing whitespace have no DOM node. Resolve before
 * choosing the virtual window, including anchors on a chunk boundary. */
export function anchorWord(tokens: readonly { w: boolean }[], token: number): number {
  if (!tokens.length || !Number.isInteger(token)) return -1;
  const start = Math.max(0, Math.min(tokens.length - 1, token));
  for (let i = start; i < tokens.length; i++) if (tokens[i].w) return i;
  for (let i = start - 1; i >= 0; i--) if (tokens[i].w) return i;
  return -1;
}

export function layoutAnchorFor(
  following: boolean, cursor: number, saved: { token: number; viewportY: number } | null,
  fallback: number, viewportY: number,
) {
  if (following && cursor >= 0) return { token: cursor, viewportY };
  return saved ?? { token: fallback, viewportY };
}

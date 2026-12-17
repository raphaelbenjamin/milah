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

/**
 * ElevenReader-matched continuous follow geometry (relative to the visible prose viewport
 * between the fixed header's lower edge and the bottom player's top edge):
 * - Hold completely still while the active line center stays inside [3%, 85%] of usable height.
 * - Trigger one advance when the active line center reaches 85% (inside the 85–88% reference band).
 * - Land the active line center at 16.5% from the top (~3–5 preceding lines visible above).
 */
export const FOLLOW_TRIGGER_RATIO = 0.85;
export const FOLLOW_LANDING_RATIO = 0.165;

/** Compute target scrollTop placing the word's rendered line center at 16.5% from the top of the viewport. */
export function lineCenterLandingTarget(
  word: { top: number; bottom: number },
  viewport: { top: number; bottom: number; height: number },
  scrollTop: number,
  maxScroll: number,
): number {
  const lineCenter = (word.top + word.bottom) / 2;
  const desiredY = viewport.top + viewport.height * FOLLOW_LANDING_RATIO;
  const raw = scrollTop + (lineCenter - desiredY);
  return Math.max(0, Math.min(Math.max(0, maxScroll), raw));
}

/** Advance a screen at a time in paged mode once the spoken word leaves the visible text (below or above). */
export function playbackScrollTarget(
  word: { top: number; bottom: number },
  viewport: { top: number; bottom: number; height: number },
  scrollTop: number,
  maxScroll: number,
  requested: boolean,
): number | undefined {
  if (!requested && word.top >= viewport.top - 1 && word.bottom <= viewport.bottom + 1) return;
  const target = lineCenterLandingTarget(word, viewport, scrollTop, maxScroll);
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
 * Whether a manually scrolled reader sits comfortably around the active word.
 * Kept exported for compatibility; ElevenReader mode stays detached until explicit Back-to-current.
 */
export function shouldAutoReattach(
  word: { top: number; bottom: number },
  viewport: { top: number; bottom: number },
): boolean {
  return word.top >= viewport.top + 2 && word.bottom <= viewport.bottom - 20;
}

/**
 * Continuous follow target using the actual spoken word's rendered line center in the visible prose viewport.
 * Holds completely still until the line center crosses 85% (or moves above the top edge), then advances once
 * to land the active line center at 16.5% from the top. Explicit returns ("Back to current" or seeks) always
 * target 16.5% from the top in either direction, clamped at document boundaries.
 */
export function continuousTarget(
  word: { top: number; bottom: number },
  view: { top: number; bottom: number; height: number },
  top: number,
  max: number,
  requested: boolean,
): number | undefined {
  const height = Math.max(1, view.height);
  const lineCenter = (word.top + word.bottom) / 2;
  const relY = (lineCenter - view.top) / height;
  if (!requested && word.top >= view.top - 1 && relY >= 0.03 && relY <= FOLLOW_TRIGGER_RATIO) {
    return undefined;
  }
  const target = lineCenterLandingTarget(word, view, top, max);
  if (Math.abs(target - top) > 2) return target;
  return undefined;
}

/**
 * Calibrated cubic-bezier(0.22, 0.08, 0.08, 1.0) easing matching the ElevenReader recording:
 * - Single quick smooth acceleration (+100 ms ≈ 44%, +200 ms ≈ 80–82%)
 * - Long gentle deceleration (+300 ms ≈ 94%, complete by +480 ms)
 * - Zero bounce, zero overshoot, zero second correction.
 */
function sampleBezier(p1: number, p2: number, u: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u;
}

export function glideEase(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) * 0.5;
    if (sampleBezier(0.28, 0.11, mid) < t) lo = mid;
    else hi = mid;
  }
  return sampleBezier(0.06, 1.0, (lo + hi) * 0.5);
}

/** Adaptive glide duration: ~320–350 ms for short returns, ~480 ms for ~490 px advances, capped at 500 ms. */
export function glideDurationMs(distancePx: number): number {
  const d = Math.abs(distancePx);
  if (d <= 220) return 330;
  if (d >= 520) return 490;
  const ratio = (d - 220) / (520 - 220);
  return Math.round(330 + ratio * 155);
}

interface ActiveFlight {
  element: HTMLElement;
  startTop: number;
  targetTop: number;
  startTime: number;
  duration: number;
  prevTop: number;
  expectedTop: number;
  raf: number;
  timer: number;
  done: () => void;
}

/**
 * Single-flight, interruptible scroll glide driver.
 * Drives programmatic follow/return glides on requestAnimationFrame using the exact ElevenReader
 * deceleration curve while never writing scrollTop after user takeover so WebKit owns 100% of
 * native trackpad momentum.
 */
export class ReaderScrollDriver {
  private flight?: ActiveFlight;
  private written?: { element: HTMLElement; top: number; until: number };

  get moving() {
    return !!this.flight;
  }

  cancel() {
    this.written = undefined;
    const flight = this.flight;
    if (!flight) return;
    this.flight = undefined;
    if (flight.raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(flight.raf);
    if (flight.timer) window.clearTimeout(flight.timer);
  }

  jump(element: HTMLElement, target: number) {
    this.cancel();
    const maxScroll = Math.max(0, element.scrollHeight - element.clientHeight);
    const top = Math.max(0, Math.min(maxScroll, target));
    if (Math.abs(element.scrollTop - top) >= 0.5) {
      element.scrollTo({ top, behavior: "instant" });
    }
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.written = { element, top: element.scrollTop, until: now + 140 };
  }

  follow(element: HTMLElement, top: number, reduced: boolean, done: () => void) {
    this.cancel();
    const maxScroll = Math.max(0, element.scrollHeight - element.clientHeight);
    const clampedTop = Math.max(0, Math.min(maxScroll, top));
    const startTop = element.scrollTop;
    const delta = clampedTop - startTop;
    const hidden = typeof document !== "undefined" && document.hidden;

    if (reduced || hidden || Math.abs(delta) < 1 || typeof requestAnimationFrame !== "function") {
      this.jump(element, clampedTop);
      done();
      return;
    }

    const duration = glideDurationMs(delta);
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const flight: ActiveFlight = {
      element,
      startTop,
      targetTop: clampedTop,
      startTime: now,
      duration,
      prevTop: startTop,
      expectedTop: startTop,
      raf: 0,
      timer: 0,
      done,
    };
    this.flight = flight;

    const step = (ts: number) => {
      if (this.flight !== flight) return;
      if (!element.isConnected) {
        this.cancel();
        return;
      }
      const elapsed = Math.max(0, ts - flight.startTime);
      const progress = Math.min(1, elapsed / flight.duration);
      const nextTop = progress >= 1 ? flight.targetTop : flight.startTop + delta * glideEase(progress);
      flight.prevTop = flight.expectedTop;
      flight.expectedTop = nextTop;
      element.scrollTo({ top: nextTop, behavior: "instant" });
      if (progress >= 1) {
        this.finish(flight);
      } else {
        flight.raf = requestAnimationFrame(step);
      }
    };

    // Safety fallback if rAF is throttled or window becomes hidden mid-glide.
    flight.timer = window.setTimeout(() => {
      if (this.flight !== flight) return;
      flight.expectedTop = flight.targetTop;
      if (element.isConnected) element.scrollTo({ top: flight.targetTop, behavior: "instant" });
      this.finish(flight);
    }, duration + 180);

    flight.raf = requestAnimationFrame(step);
  }

  private finish(flight: ActiveFlight) {
    if (this.flight !== flight) return;
    this.flight = undefined;
    if (flight.raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(flight.raf);
    if (flight.timer) window.clearTimeout(flight.timer);
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.written = { element: flight.element, top: flight.element.scrollTop, until: now + 140 };
    flight.done();
  }

  /**
   * Returns true if the current scroll event was generated by our programmatic jump or active glide,
   * so scroll listeners never misinterpret programmatic motion (or WebKit's trailing duplicate scroll event)
   * as user browse intent.
   */
  owns(element: HTMLElement): boolean {
    const flight = this.flight;
    if (flight && flight.element === element) {
      const top = element.scrollTop;
      if (Math.abs(top - flight.expectedTop) <= 6 || Math.abs(top - flight.prevTop) <= 6) {
        return true;
      }
      // External scroll (e.g. scrollbar drag or keyboard jump) interrupted our glide.
      this.cancel();
      return false;
    }
    const written = this.written;
    if (written && written.element === element) {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now <= written.until && Math.abs(element.scrollTop - written.top) <= 2) {
        return true;
      }
      this.written = undefined;
    }
    return false;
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
  following: boolean,
  cursor: number,
  saved: { token: number; viewportY: number } | null,
  fallback: number,
  viewportY: number,
) {
  if (following && cursor >= 0) return { token: cursor, viewportY };
  return saved ?? { token: fallback, viewportY };
}

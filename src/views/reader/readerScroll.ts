/** Explicit scroll ownership state machine, kept independent of media playback state. */
export type ScrollFollowState = "following" | "browsing" | "returning";
export type GlideKind = "follow" | "return";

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
 * Viewport-aware continuous follow geometry (relative to the usable prose viewport
 * between the fixed top bar and bottom player lane):
 * - Hold completely still while the active annotated line fits above 80% (calibratable 70–90%).
 * - Trigger one smooth advance when the active line crosses the lower trigger threshold
 *   (or moves above the top edge).
 * - Land the active line center at 18% from the top (16–22% band, preserving preceding lines).
 */
export const FOLLOW_TRIGGER_RATIO = 0.80;
export const FOLLOW_TRIGGER_MIN = 0.70;
export const FOLLOW_TRIGGER_MAX = 0.90;
export const FOLLOW_LANDING_RATIO = 0.18;

export function clampTriggerRatio(ratio = FOLLOW_TRIGGER_RATIO): number {
  return Math.max(FOLLOW_TRIGGER_MIN, Math.min(FOLLOW_TRIGGER_MAX, ratio));
}

/** Expand a word's primary DOM rect to include its reserved under-word annotation lane. */
export function annotatedLineRect(
  word: { top: number; bottom: number },
  annotationLanePx = 0,
): { top: number; bottom: number } {
  const lane = Math.max(0, annotationLanePx);
  return lane > 0 ? { top: word.top, bottom: word.bottom + lane } : word;
}

/** Compute target scrollTop placing the annotated line center at 18% from the top of the viewport. */
export function lineCenterLandingTarget(
  word: { top: number; bottom: number },
  viewport: { top: number; bottom: number; height: number },
  scrollTop: number,
  maxScroll: number,
  annotationLanePx = 0,
): number {
  const line = annotatedLineRect(word, annotationLanePx);
  const lineCenter = (line.top + line.bottom) / 2;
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
  annotationLanePx = 0,
): number | undefined {
  const line = annotatedLineRect(word, annotationLanePx);
  if (!requested && line.top >= viewport.top - 1 && line.bottom <= viewport.bottom + 1) return;
  const target = lineCenterLandingTarget(word, viewport, scrollTop, maxScroll, annotationLanePx);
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

/** Whether a manually scrolled reader sits comfortably around the active word. */
export function shouldAutoReattach(
  word: { top: number; bottom: number },
  viewport: { top: number; bottom: number },
): boolean {
  return word.top >= viewport.top + 2 && word.bottom <= viewport.bottom - 20;
}

/**
 * Continuous follow target using the active word's full annotated line geometry in the usable
 * reading viewport. Holds stationary until the annotated line bottom crosses the lower trigger
 * threshold (default 80%) or moves above the top edge, then lands the line center in the upper
 * landing zone (18%) with strong hysteresis to prevent micro-scrolls.
 */
export function continuousTarget(
  word: { top: number; bottom: number },
  view: { top: number; bottom: number; height: number },
  top: number,
  max: number,
  requested: boolean,
  annotationLanePx = 0,
  triggerRatio = FOLLOW_TRIGGER_RATIO,
): number | undefined {
  const height = Math.max(1, view.height);
  const line = annotatedLineRect(word, annotationLanePx);
  const lineCenter = (line.top + line.bottom) / 2;
  const relCenter = (lineCenter - view.top) / height;
  const relBottom = (line.bottom - view.top) / height;
  const trigger = clampTriggerRatio(triggerRatio);
  if (!requested && line.top >= view.top - 1 && relCenter >= 0.03 && relBottom <= trigger) {
    return undefined;
  }
  const target = lineCenterLandingTarget(word, view, top, max, annotationLanePx);
  if (Math.abs(target - top) > 2) return target;
  return undefined;
}

/**
 * Responsive, zero-overshoot ease-out curve: cubic-bezier(0.22, 0.72, 0.30, 1.0).
 * Initiates movement immediately on frame 1 and decelerates smoothly to a predictable stop.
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
    if (sampleBezier(0.22, 0.30, mid) < t) lo = mid;
    else hi = mid;
  }
  return sampleBezier(0.72, 1.0, (lo + hi) * 0.5);
}

/**
 * Distance-aware, bounded animation duration:
 * - Automatic follow: 250–350ms
 * - Nearby Back to current: 200–300ms
 * - Distant Back to current: 300–450ms (capped at 450ms)
 */
export function glideDurationMs(distancePx: number, kind: GlideKind = "follow"): number {
  const d = Math.abs(distancePx);
  if (kind === "follow") {
    if (d <= 220) return 250;
    if (d >= 640) return 350;
    return Math.round(250 + ((d - 220) / (640 - 220)) * 100);
  }
  if (d <= 260) return Math.round(200 + (d / 260) * 80);
  if (d >= 1800) return 450;
  return Math.round(280 + ((d - 260) / (1800 - 260)) * 170);
}

/**
 * For extremely distant returns (> 3.5 viewports), stage within ~1.15 viewports of the destination
 * so the return stays perceptibly animated and bounded without crawling through thousands of lines.
 */
export function stagedReturnStart(startTop: number, targetTop: number, viewportHeight: number): number {
  const delta = targetTop - startTop;
  const threshold = Math.max(viewportHeight * 3.5, 2400);
  if (Math.abs(delta) <= threshold) return startTop;
  const runway = Math.min(Math.max(viewportHeight * 1.15, 520), 920);
  return Math.max(0, targetTop - Math.sign(delta) * runway);
}

interface ActiveFlight {
  element: HTMLElement;
  kind: GlideKind;
  startTop: number;
  targetTop: number;
  startTime: number;
  duration: number;
  prevTop: number;
  expectedTop: number;
  raf: number;
  timer: number;
  resolveTarget?: () => number | undefined;
  done: () => void;
}

/**
 * Single-flight, interruptible scroll glide driver.
 * Owns all programmatic scroll motion on requestAnimationFrame, supports live target retargeting
 * if narration continues during a return flight, and yields immediately on any user input so
 * WebKit retains 100% native trackpad inertia.
 */
export class ReaderScrollDriver {
  private flight?: ActiveFlight;
  private written?: { element: HTMLElement; top: number; until: number };

  get moving() {
    return !!this.flight;
  }

  get activeKind(): GlideKind | undefined {
    return this.flight?.kind;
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
    this.written = { element, top: element.scrollTop, until: now + 120 };
  }

  follow(
    element: HTMLElement,
    top: number,
    reduced: boolean,
    done: () => void,
    options?: { kind?: GlideKind; resolveTarget?: () => number | undefined },
  ) {
    this.cancel();
    const kind = options?.kind ?? "follow";
    const maxScroll = Math.max(0, element.scrollHeight - element.clientHeight);
    const clampedTop = Math.max(0, Math.min(maxScroll, top));
    const rawStart = element.scrollTop;
    const rawDelta = clampedTop - rawStart;
    const hidden = typeof document !== "undefined" && document.hidden;

    if (reduced || hidden || Math.abs(rawDelta) < 1 || typeof requestAnimationFrame !== "function") {
      this.jump(element, clampedTop);
      done();
      return;
    }

    const startTop = kind === "return"
      ? stagedReturnStart(rawStart, clampedTop, element.clientHeight || 680)
      : rawStart;
    if (Math.abs(startTop - rawStart) >= 1) {
      element.scrollTo({ top: startTop, behavior: "instant" });
    }

    const duration = glideDurationMs(clampedTop - startTop, kind);
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const flight: ActiveFlight = {
      element,
      kind,
      startTop,
      targetTop: clampedTop,
      startTime: now,
      duration,
      prevTop: startTop,
      expectedTop: startTop,
      raf: 0,
      timer: 0,
      resolveTarget: options?.resolveTarget,
      done,
    };
    this.flight = flight;

    const step = (ts: number) => {
      if (this.flight !== flight) return;
      if (!element.isConnected) {
        this.cancel();
        return;
      }
      // Keep target accurate if narration advances during a return animation.
      if (flight.resolveTarget) {
        const fresh = flight.resolveTarget();
        if (fresh !== undefined && Number.isFinite(fresh)) {
          const maxNow = Math.max(0, element.scrollHeight - element.clientHeight);
          const clampedFresh = Math.max(0, Math.min(maxNow, fresh));
          if (Math.abs(clampedFresh - flight.targetTop) > 2) {
            flight.targetTop = clampedFresh;
          }
        }
      }
      const elapsed = Math.max(0, ts - flight.startTime);
      const progress = Math.min(1, elapsed / flight.duration);
      const eased = glideEase(progress);
      const nextTop = progress >= 1
        ? flight.targetTop
        : flight.startTop + (flight.targetTop - flight.startTop) * eased;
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
      if (flight.resolveTarget) {
        const fresh = flight.resolveTarget();
        if (fresh !== undefined && Number.isFinite(fresh)) {
          const maxNow = Math.max(0, element.scrollHeight - element.clientHeight);
          flight.targetTop = Math.max(0, Math.min(maxNow, fresh));
        }
      }
      flight.expectedTop = flight.targetTop;
      if (element.isConnected) element.scrollTo({ top: flight.targetTop, behavior: "instant" });
      this.finish(flight);
    }, duration + 160);

    flight.raf = requestAnimationFrame(step);
  }

  private finish(flight: ActiveFlight) {
    if (this.flight !== flight) return;
    this.flight = undefined;
    if (flight.raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(flight.raf);
    if (flight.timer) window.clearTimeout(flight.timer);
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.written = { element: flight.element, top: flight.element.scrollTop, until: now + 120 };
    flight.done();
  }

  /**
   * Returns true if the current scroll event was generated by our programmatic jump or active glide,
   * so scroll listeners never misinterpret programmatic motion (or WebKit's trailing duplicate scroll event)
   * as manual browsing.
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

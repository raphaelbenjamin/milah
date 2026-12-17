import assert from "node:assert/strict";
import test from "node:test";
import {
  buildScrollChunks,
  estimateChunkHeights,
  VirtualScrollLedger,
  visibleChunkRange,
} from "../src/views/reader/virtualScroll.ts";
import {
  playbackScrollTarget,
  shouldAutoReattach,
  tokenVisibility,
} from "../src/views/reader/readerScroll.ts";

function makeTokens(paragraphs) {
  const tokens = [];
  let offset = 0;
  for (let p = 0; p < paragraphs; p++) {
    for (let w = 0; w < 22; w++) {
      const t = w % 2 === 0 ? "环境" : "变化";
      tokens.push({ t, w: true, k: t, s: offset, e: offset + t.length });
      offset += t.length;
    }
    const sep = "。\n";
    tokens.push({ t: sep, w: false, k: "", s: offset, e: offset + sep.length });
    offset += sep.length;
  }
  return tokens;
}

/**
 * Simulates a real browser scroll container with `overflow-anchor: none`,
 * real DOM chunk heights that wildly disagree with initial estimates,
 * and verifies that visible content NEVER teleports by even 0.5px.
 */
test("VirtualScrollLedger preserves 0px anchor stability when scrolling up into wildly overestimated unmeasured chunks", () => {
  const tokens = makeTokens(200);
  const chunks = buildScrollChunks(tokens);
  assert.ok(chunks.length >= 25, `expected >= 25 chunks, got ${chunks.length}`);

  // Deliberately corrupt initial estimates to be 2.2x larger than actual DOM heights (reproducing the video teleport).
  const realHeights = chunks.map((_, i) => 420 + (i % 5) * 65);
  const badEstimates = Float64Array.from(realHeights, (h) => Math.round(h * 2.2));
  const ledger = new VirtualScrollLedger(badEstimates);

  const headerH = 120;
  const viewportH = 720;

  // Start deep in the lesson (chunk 18, like 16:04 into a 4-hour audiobook where chunks 0..14 are unmeasured).
  let scrollTop = headerH + ledger.offsets[18];
  let win = visibleChunkRange(ledger.offsets, scrollTop, viewportH, headerH);

  const measureWindow = (w) => {
    const m = new Map();
    for (let i = w.mountStart; i <= w.mountEnd; i++) m.set(i, realHeights[i]);
    return m;
  };

  // Initial commit at start position.
  ledger.commit(win.mountStart, win.mountEnd, measureWindow(win), Math.max(0, scrollTop - headerH), false);

  // Track exact screen Y of a visible reference chunk before and after each scroll step.
  const screenYOf = (chunkIdx, currentTopSpacer, currentWin, currentScrollTop) => {
    let y = headerH + currentTopSpacer;
    for (let i = currentWin.mountStart; i < chunkIdx; i++) {
      y += realHeights[i];
    }
    return y - currentScrollTop;
  };

  // Scroll UP 150 steps of 60px each (9,000px total), crossing ~15 unmeasured chunks above!
  for (let step = 0; step < 150; step++) {
    const userDelta = -60;
    const prevWin = win;
    const prevTopSpacer = ledger.topSpacer(prevWin.mountStart);
    const refChunk = Math.max(prevWin.mountStart, Math.min(prevWin.mountEnd, prevWin.visibleStart));

    // User scrolls up by 60px: expected new screen Y of refChunk is oldY + 60px.
    const oldScreenY = screenYOf(refChunk, prevTopSpacer, prevWin, scrollTop);
    scrollTop = Math.max(0, scrollTop + userDelta);
    const expectedScreenY = oldScreenY - userDelta;

    const nextWin = visibleChunkRange(ledger.offsets, scrollTop, viewportH, headerH);
    const res = ledger.commit(
      nextWin.mountStart,
      nextWin.mountEnd,
      measureWindow(nextWin),
      Math.max(0, scrollTop - headerH),
      true,
    );
    scrollTop = Math.max(0, scrollTop + res.scrollDelta);
    win = nextWin;

    // Verify refChunk did NOT teleport (unless clamped at top of document scrollTop === 0).
    if (scrollTop > 0 && refChunk >= win.mountStart && refChunk <= win.mountEnd) {
      const actualScreenY = screenYOf(refChunk, res.topSpacer, win, scrollTop);
      assert.ok(
        Math.abs(actualScreenY - expectedScreenY) < 0.5,
        `step ${step}: refChunk ${refChunk} jumped by ${(actualScreenY - expectedScreenY).toFixed(1)}px`,
      );
    }

    // Also verify unrelated re-renders (e.g. setCursor / setLanternPins) NEVER revert topSpacer!
    assert.equal(ledger.topSpacer(win.mountStart), res.topSpacer);
    assert.equal(ledger.bottomSpacer(win.mountEnd), res.bottomSpacer);
  }
});

test("VirtualScrollLedger preserves 0px anchor stability when Pinyin arrives asynchronously above viewport", () => {
  const chunks = buildScrollChunks(makeTokens(200));
  assert.ok(chunks.length >= 25);
  const initial = estimateChunkHeights(chunks, {
    width: 640,
    fontSize: 20,
    lineHeight: 2.85,
    pinyinOnly: true,
    chineseStudy: false,
  });
  const ledger = new VirtualScrollLedger(initial);
  const headerH = 100;
  const viewportH = 700;

  // Mount window around chunk 12 with initial Hanzi heights (400px each).
  const domHeights = chunks.map(() => 400);
  const startWin = visibleChunkRange(ledger.offsets, headerH + ledger.offsets[12], viewportH, headerH);
  const measure = () => {
    const m = new Map();
    for (let i = startWin.mountStart; i <= startWin.mountEnd; i++) m.set(i, domHeights[i]);
    return m;
  };
  ledger.commit(startWin.mountStart, startWin.mountEnd, measure(), ledger.offsets[12], false);
  // Settle viewport squarely on chunk 12 (just like jumpToScrollToken does on lesson open).
  let scrollTop = headerH + ledger.offsets[12] + 40;
  const visibleChunk = 12;
  const beforeScreenY = headerH + ledger.offsets[visibleChunk] - scrollTop;

  // Pinyin arrives for two chunks strictly ABOVE visibleChunk (+320px each) and one BELOW (+400px).
  domHeights[startWin.mountStart] += 320;
  domHeights[startWin.mountStart + 1] += 320;
  domHeights[visibleChunk + 2] += 400;

  const res = ledger.commit(startWin.mountStart, startWin.mountEnd, measure(), Math.max(0, scrollTop - headerH), true);
  assert.equal(res.scrollDelta, 640);
  scrollTop += res.scrollDelta;

  const afterScreenY = headerH + ledger.offsets[visibleChunk] - scrollTop;
  assert.equal(afterScreenY, beforeScreenY);
});

test("VirtualScrollLedger skips compensation on non-overlapping teleport jumps (e.g. scrollbar drag)", () => {
  const initial = new Float64Array(40).fill(600);
  const ledger = new VirtualScrollLedger(initial);

  const first = new Map([[0, 500], [1, 500], [2, 500], [3, 500]]);
  ledger.commit(0, 3, first, 200, false);

  const far = new Map([[25, 800], [26, 800], [27, 800], [28, 800]]);
  const res = ledger.commit(25, 28, far, 15200, true);
  assert.equal(res.scrollDelta, 0);
});

test("tokenVisibility and shouldAutoReattach drive honest Back-to-current and seamless re-engagement", () => {
  const vp = { top: 80, bottom: 760, height: 680 };

  // Word visible in middle of viewport -> away === 0 (never show Back to current), safe to auto-reattach.
  assert.equal(tokenVisibility({ top: 300, bottom: 332 }, vp), 0);
  assert.equal(shouldAutoReattach({ top: 300, bottom: 332 }, vp), true);

  // Word scrolled off top -> away === -1 (show Back to current), do not auto-reattach.
  assert.equal(tokenVisibility({ top: 40, bottom: 72 }, vp), -1);
  assert.equal(shouldAutoReattach({ top: 40, bottom: 72 }, vp), false);

  // Word scrolled off bottom -> away === 1 (show Back to current), do not auto-reattach.
  assert.equal(tokenVisibility({ top: 762, bottom: 794 }, vp), 1);
  assert.equal(shouldAutoReattach({ top: 762, bottom: 794 }, vp), false);

  // Word barely touching bottom edge (within 20px) -> visible (0), but wait before auto-reattaching so it doesn't yank.
  assert.equal(tokenVisibility({ top: 720, bottom: 752 }, vp), 0);
  assert.equal(shouldAutoReattach({ top: 720, bottom: 752 }, vp), false);

  // Playback target advances once word crosses bottom edge, landing line center at 18% from viewport top.
  assert.equal(playbackScrollTarget({ top: 762, bottom: 794 }, vp, 1000, 5000, false), 1000 + 778 - (80 + 680 * 0.18));

  // Playback target also follows upward if spoken word jumped above viewport (e.g. replay/loop/back-seek).
  assert.equal(playbackScrollTarget({ top: 20, bottom: 52 }, vp, 1000, 5000, false), 1000 + 36 - (80 + 680 * 0.18));

  // Visible word inside viewport does not trigger unnecessary scroll.
  assert.equal(playbackScrollTarget({ top: 200, bottom: 232 }, vp, 1000, 5000, false), undefined);
});

test("continuous follow triggers at 80% (accounting for full annotated line), lands at 18%, and bounds glide durations", async () => {
  const { continuousTarget, FOLLOW_LANDING_RATIO, glideEase, glideDurationMs, stagedReturnStart } = await import("../src/views/reader/readerScroll.ts");
  const view = { top: 50, bottom: 650, height: 600 };
  // Primary word bottom at 520 (relBottom = 470/600 = 78.3% <= 80%): completely stationary without annotations.
  assert.equal(continuousTarget({ top: 495, bottom: 520 }, view, 100, 2000, false, 0), undefined);
  // Same primary word WITH a 19px annotation lane (relBottom = 489/600 = 81.5% > 80%): triggers cleanly!
  const annotatedTarget = continuousTarget({ top: 495, bottom: 520 }, view, 100, 2000, false, 19);
  assert.equal(annotatedTarget, 100 + (495 + 539) / 2 - (50 + 600 * FOLLOW_LANDING_RATIO));
  // Past 80% without annotations (bottom 630 -> relBottom 96.7%): advances so line center lands at 18% (50 + 108 = 158).
  const target = continuousTarget({ top: 600, bottom: 630 }, view, 100, 2000, false);
  assert.equal(target, 100 + 615 - (50 + 600 * FOLLOW_LANDING_RATIO));
  // After landing near 18% (center ~158), stays completely still (strong hysteresis).
  assert.equal(continuousTarget({ top: 143, bottom: 173 }, view, target, 2000, false), undefined);
  // Explicit Back-to-current upward return lands at 18%.
  assert.equal(continuousTarget({ top: -50, bottom: -20 }, view, 700, 2000, true), 700 + (-35) - (50 + 600 * FOLLOW_LANDING_RATIO));
  // Clamped at bottom boundary.
  assert.equal(continuousTarget({ top: 620, bottom: 650 }, view, 2000, 2000, false), undefined);

  // Verify responsive zero-overshoot ease-out curve.
  assert.equal(glideEase(0), 0);
  assert.equal(glideEase(1), 1);
  let prev = 0;
  for (let i = 1; i <= 20; i++) {
    const v = glideEase(i / 20);
    assert.ok(v >= prev && v <= 1, `Curve must be monotonic in [0,1], got ${v}`);
    prev = v;
  }
  assert.ok(glideEase(0.2) > 0.35 && glideEase(0.2) < 0.65, `Expected immediate initiation at t=0.2, got ${glideEase(0.2)}`);
  assert.ok(glideDurationMs(150, "follow") >= 250 && glideDurationMs(150, "follow") <= 350);
  assert.ok(glideDurationMs(500, "follow") >= 250 && glideDurationMs(500, "follow") <= 350);
  assert.ok(glideDurationMs(180, "return") >= 200 && glideDurationMs(180, "return") <= 300);
  assert.ok(glideDurationMs(1500, "return") >= 300 && glideDurationMs(1500, "return") <= 450);
  assert.equal(glideDurationMs(9000, "return"), 450);

  // Extremely distant returns stage cleanly within ~1.15 viewports instead of crawling thousands of pixels.
  assert.equal(stagedReturnStart(100, 900, 700), 100);
  const staged = stagedReturnStart(100, 8000, 700);
  assert.ok(staged > 7000 && staged < 7500, `Expected staged return near destination, got ${staged}`);
});

test("manual takeover cancels rAF glide immediately and rejects late completions", async () => {
  const { ReaderScrollDriver } = await import("../src/views/reader/readerScroll.ts");
  const calls = [], timers = [];
  let rafQueue = [];
  let now = 1000;
  const origPerf = globalThis.performance;
  const origRaf = globalThis.requestAnimationFrame;
  const origCaf = globalThis.cancelAnimationFrame;
  globalThis.performance = { now: () => now };
  globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.window = { setTimeout(cb) { timers.push(cb); return timers.length; }, clearTimeout() {} };
  try {
    const el = { isConnected: true, clientHeight: 700, scrollHeight: 5000, scrollTop: 100,
      scrollTo(request) { calls.push(request); this.scrollTop = request.top; } };
    const driver = new ReaderScrollDriver();
    let finished = 0;
    driver.follow(el, 770, false, () => finished++);
    assert.equal(driver.moving, true);
    // Step two rAF frames and verify driver owns them.
    now += 100;
    rafQueue.shift()(now);
    assert.equal(driver.owns(el), true);
    const midTop = el.scrollTop;
    assert.ok(midTop > 150 && midTop < 700, `Expected smooth intermediate scrollTop, got ${midTop}`);
    // User manual takeover cancels glide without writing another scrollTop.
    const callsBeforeCancel = calls.length;
    driver.cancel();
    assert.equal(calls.length, callsBeforeCancel);
    assert.equal(driver.moving, false);
    el.scrollTop = midTop - 50;
    assert.equal(driver.owns(el), false);
    // Stale timer callback from cancelled flight cannot fire done().
    timers[0]();
    assert.equal(finished, 0);
    // Start a fresh glide and let it complete.
    driver.follow(el, 630, false, () => finished++);
    now += 600;
    rafQueue.pop()(now);
    assert.equal(finished, 1);
    assert.equal(el.scrollTop, 630);
    assert.equal(driver.moving, false);
    // Reduced motion jumps immediately.
    driver.follow(el, 800, true, () => finished++);
    assert.equal(finished, 2);
    assert.equal(el.scrollTop, 800);
    assert.ok(driver.owns(el));
  } finally {
    globalThis.performance = origPerf;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
  }
});

test("four-page prose has no spacers and long books keep stable mounts across boundary reversals", async () => {
  const { needsWindowing, bufferedWindow } = await import("../src/views/reader/virtualScroll.ts");
  assert.equal(needsWindowing(2300, false, false), false);
  assert.equal(needsWindowing(45000, false, false), true);
  assert.equal(needsWindowing(2300, true, false), true);
  const old = { visibleStart:8, visibleEnd:10, mountStart:5, mountEnd:15 };
  for (const index of [8, 9, 8, 9, 7, 6, 8]) {
    assert.equal(bufferedWindow(old, {visibleStart:index, visibleEnd:index+2}, 100), old);
  }
  const far = bufferedWindow(old, {visibleStart:89, visibleEnd:93}, 100);
  assert.equal(far.mountStart, 84);
  assert.equal(far.mountEnd, 99);
});

test("virtual anchor resolution crosses punctuation, handles the last token and empty lessons", async () => {
  const { anchorWord } = await import("../src/views/reader/readerScroll.ts");
  const words = [false, true, false, false, true, false].map(w => ({ w }));
  assert.equal(anchorWord(words, 0), 1);
  assert.equal(anchorWord(words, 2), 4);
  assert.equal(anchorWord(words, 5), 4);
  assert.equal(anchorWord(words, 800), 4);
  assert.equal(anchorWord([], 0), -1);
  assert.equal(anchorWord([{w:false}], 0), -1);
});

test("reflow uses the playing word only when following, otherwise preserves browsing", async () => {
  const { layoutAnchorFor } = await import("../src/views/reader/readerScroll.ts");
  const saved = {token: 300, viewportY: 87};
  assert.deepEqual(layoutAnchorFor(true, 52, saved, 4, 200), { token: 52, viewportY: 200 });
  assert.equal(layoutAnchorFor(false, 52, saved, 4, 200), saved);
  assert.equal(layoutAnchorFor(true, -1, saved, 4, 200), saved);
  assert.deepEqual(layoutAnchorFor(false, 52, null, 4, 200), { token: 4, viewportY: 200 });
});

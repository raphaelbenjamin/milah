import test from "node:test";
import assert from "node:assert/strict";
import { playbackTiming } from "../src/views/reader/playbackTiming.ts";

const tokens = [
  { t: "l’homme", s: 0, e: 7, w: true },
  { t: " ", s: 7, e: 8, w: false },
  { t: "ici", s: 8, e: 11, w: true },
];

test("partial timing data ignores corrupt rows without assigning punctuation to a word", () => {
  const t = playbackTiming(JSON.stringify([
    null, {}, [0, 7, -1, 2], [0, 7, 1, 2], [7, 8, 2, 2.2],
    [900, 999, 300, 301], [8, 11, 0.8, 1], [8, 11, 3, 4], [8, 11, 5, 3],
  ]), "fr", tokens);
  assert.deepEqual(t.tokIdx, [0, 2]);
  assert.equal(t.at(0, 0, 0), -1);
  assert.equal(t.at(2.99, 0.06, 0), 2);
  assert.equal(t.at(3, 0.06, 0.2), 0);
  assert.equal(t.at(1, 0, 0), 0);
  assert.equal(t.seekIndex(1), 1);
  assert.equal(t.seekIndex(99), 1);
  for (const json of ["[]", "bad", "null", "[[7,8,1,2]]"]) assert.equal(playbackTiming(json, "fr", tokens), null);
});

test("Mandarin pair boundaries agree during playback and backwards seeks", () => {
  const han = ["你", "好"].map((t, i) => ({t, w: true, s: i, e: i + 1}));
  const timing = playbackTiming("[[0,2,1,2]]", "zh", han);
  assert.equal(timing.at(1.5, 0, 0), 1);
  assert.equal(timing.at(1.49, 0, 0), 0);
  assert.equal(timing.raw[timing.seekIndex(1)][2], 1.5);
});

import { ReaderClips, ReaderPosition } from "../src/views/reader/playbackSession.ts";

test("a shadow loop owns EOF, waits once, and cannot restart after a seek or manual play", () => {
  const timers = new Map(), resumed = [];
  let id = 0;
  globalThis.window = {
    setTimeout(cb, delay) { assert.equal(delay, 750); timers.set(++id, cb); return id; },
    clearTimeout(key) { timers.delete(key); },
  };
  const clips = new ReaderClips();
  const resume = start => resumed.push(start);
  clips.start(12.25, 8);
  assert.equal(clips.reached(11.9, resume), false);
  assert.equal(clips.reached(Infinity, resume), true);
  assert.equal(clips.reached(Infinity, resume), true);
  assert.equal(timers.size, 1);
  const old = timers.get(1);
  clips.clear();
  assert.equal(timers.size, 0);
  clips.start(6, 2);
  old();
  assert.equal(clips.reached(6, resume), true);
  timers.get(2)();
  assert.deepEqual(resumed, [2]);
  assert.equal(clips.waiting, false);
  clips.start(10);
  assert.ok(clips.reached(Infinity, resume));
  assert.equal(clips.reached(Infinity, resume), false);
});

test("completion drains outstanding writes and ignores late pause and pagehide", async () => {
  let release;
  const writes = [];
  const save = async value => {
    writes.push(value);
    if (value === 10) await new Promise(resolve => { release = resolve; });
  };
  const position = new ReaderPosition(0);
  position.remember(10, false, save);
  await Promise.resolve();
  position.remember(10.3, true, save);
  const done = position.forget().then(() => writes.push(0));
  position.remember(11, true, save);
  assert.deepEqual(writes, [10]);
  release();
  await done;
  assert.equal(position.current, 0);
  position.remember(11, true, save);
  position.resume();
  position.remember(2.15, true, save);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [10, 0, 2.2]);
});

test("position writes follow user order even if the first save is slow", async () => {
  const position = new ReaderPosition(5);
  const writes = [];
  const save = async value => {
    if (value === 50) await new Promise(resolve => setImmediate(resolve));
    writes.push(value);
  };
  for (const t of [50, 50.1, 25, 3, NaN, -4]) position.remember(t, false, save);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(writes, [50, 25, 3]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { NativeReaderAudio } from "../src/views/reader/NativeReaderAudio.ts";

const drain = () => new Promise(resolve => setImmediate(resolve));

test("rapid toggles keep every command ordered and ignore stale pause and poll replies", async () => {
  const calls = [];
  let pauses = 0;
  let ends = 0;
  let frame = 0;
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (_, { action, value }) => {
    calls.push(action);
    if (action === 0) return 14400;
    if (action === 3) frame = value;
    return frame;
  } } };
  const audio = new NativeReaderAudio(1, () => pauses++, () => ends++, assert.fail);
  await audio.open();
  audio.currentTime = 1161;
  for (let i = 0; i < 8; ++i) {
    void audio.play();
    audio.poll();
    audio.pause();
  }
  await drain();
  assert.equal(audio.paused, true);
  assert.equal(pauses, 1);
  assert.equal(audio.currentTime, 1161);
  assert.deepEqual(calls, [0, 3, 1, 6, 2, ...Array(7).fill([1, 2]).flat()]);
  await audio.play();
  audio.poll();
  audio.currentTime = 2500;
  await drain();
  assert.equal(audio.currentTime, 2500);
  frame = 14400;
  audio.poll();
  await drain();
  assert.equal(ends, 1);
  assert.equal(audio.paused, true);
  audio.close();
  await drain();
  assert.equal(calls.at(-1), 5);
});

test("close during open runs before the next lesson opens", async () => {
  const calls = [];
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (_, { id, action }) => {
    calls.push([id, action]);
    return 40;
  } } };
  const first = new NativeReaderAudio(1, assert.fail, assert.fail, assert.fail);
  const next = new NativeReaderAudio(2, assert.fail, assert.fail, assert.fail);
  void first.open();
  first.close();
  await next.open();
  next.close();
  await drain();
  assert.deepEqual(calls, [[1,0],[1,5],[2,0],[2,5]]);
});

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

test("remote commands are idempotent and expire when the lesson closes", async () => {
  let remote;
  const actions = [];
  globalThis.window = { __TAURI_INTERNALS__: {
    transformCallback: () => 42,
    invoke: async (_, request) => {
      actions.push(request.action);
      if (request.action === 0) {
        assert.equal(request.title, "Sample");
        remote = request.remote;
        return 120;
      }
      return 10;
    },
  } };
  const audio = new NativeReaderAudio(2, assert.fail, assert.fail, assert.fail);
  await audio.open("Sample", () => audio.paused ? audio.play() : audio.pause());
  for (const action of [1, 1, 2, 2, 0]) remote.onmessage(action);
  await drain();
  audio.close();
  remote.onmessage(0);
  await drain();
  assert.deepEqual(actions, [0, 1, 2, 1, 5]);
});

test("late controls, invalid input and duplicate play cannot disturb a closed or active engine", async () => {
  const calls = [];
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (_, { action }) => {
    calls.push(action);
    return action === 0 ? 20 : 2;
  } } };
  const audio = new NativeReaderAudio(2, assert.fail, assert.fail, assert.fail);
  await audio.open();
  await audio.play();
  audio.currentTime = NaN;
  audio.playbackRate = Infinity;
  audio.playbackRate = 0;
  await audio.play();
  audio.close();
  audio.pause();
  audio.currentTime = 3;
  audio.playbackRate = 1.5;
  await audio.play();
  audio.poll();
  await drain();
  assert.equal(audio.paused, true);
  assert.deepEqual(calls, [0, 1, 5]);
});

test("stalled polls and speed changes never bounce the displayed word backwards", async t => {
  let now = 100;
  t.mock.method(performance, "now", () => now);
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (_, { action }) =>
    action === 0 ? 60 : action === 1 ? 0 : 1 } };
  const audio = new NativeReaderAudio(3, () => {}, assert.fail, assert.fail);
  await audio.open();
  await audio.play();
  audio.poll();
  await drain();
  now += 240;
  const before = audio.currentTime;
  assert.equal(before, 1.24);
  audio.poll();
  await drain();
  audio.playbackRate = 1.5;
  await drain();
  assert.ok(audio.currentTime >= before);
  audio.pause();
  await drain();
  assert.equal(audio.currentTime, 1);
  audio.close();
  await drain();
});

test("seeking to the end while paused restarts at zero and end is delivered once", async () => {
  let ends = 0;
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (_, { action }) => action === 1 ? 0 : 20 } };
  const audio = new NativeReaderAudio(4, assert.fail, () => ends++, assert.fail);
  await audio.open();
  audio.currentTime = 100;
  await drain();
  assert.equal(ends, 0);
  const started = audio.play();
  assert.equal(audio.currentTime, 0);
  await started;
  audio.poll();
  await drain();
  audio.poll();
  assert.equal(ends, 1);
  audio.close();
  await drain();
});

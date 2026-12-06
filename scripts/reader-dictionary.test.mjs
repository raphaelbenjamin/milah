import assert from "node:assert/strict";
import test from "node:test";
import { resolveClickKnownCycle } from "../src/views/reader/clickKnownCycle.ts";
import { loadReaderDictionary } from "../src/views/reader/dictionaryLookup.ts";
import { compactWordGloss } from "../src/views/reader/wordGloss.ts";

test("single-word glosses reject sentences, empty placeholders, and multiline text", () => {
  assert.equal(compactWordGloss("nerve-racking"), true);
  assert.equal(compactWordGloss("I got used to it"), true);
  assert.equal(compactWordGloss("I can't believe how much more the pigs ate from a piece of wood"), false);
  assert.equal(compactWordGloss("word\nwhole translation"), false);
  assert.equal(compactWordGloss("–"), false);
  assert.equal(compactWordGloss({}), false);
});

const entry = (word) => ({ entries: [{ word, pos: "", ipa: "", glosses: [word] }] });
const noListener = async () => () => {};

test("a slower lookup cannot overwrite a word clicked after it", async () => {
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const results = [];
  const closeFirst = loadReaderDictionary("zh", () => first.promise, noListener, (result) => results.push(result));
  closeFirst();
  const closeSecond = loadReaderDictionary("zh", () => second.promise, noListener, (result) => results.push(result));
  second.resolve(entry("书"));
  await second.promise;
  first.resolve(entry("本"));
  await first.promise;
  closeSecond();
  assert.deepEqual(results, [entry("书")]);
});

test("a download retry is scoped to the active word and language", async () => {
  const retry = Promise.withResolvers();
  const subscribed = Promise.withResolvers();
  const pending = { entries: [], pending: true };
  const results = [];
  let requests = 0;
  let unsubscribed = false;
  const close = loadReaderDictionary(
    "he",
    () => ++requests === 1 ? Promise.resolve(pending) : retry.promise,
    async (onChange) => {
      subscribed.resolve(onChange);
      return () => { unsubscribed = true; };
    },
    (result) => results.push(result),
  );
  const onChange = await subscribed.promise;
  onChange("zh");
  assert.equal(requests, 1);
  onChange("he");
  onChange("he");
  assert.equal(requests, 2);
  close();
  retry.resolve(entry("שנה"));
  await retry.promise;
  assert.deepEqual(results, [pending]);
  assert.equal(unsubscribed, true);
});

test("click-to-known cycle promotes pinned Learning words and only reverts lesson-promoted Known words", () => {
  // New -> Learning + show translation
  assert.deepEqual(resolveClickKnownCycle(0, false, false), { nextStatus: 1, inline: "show" });
  // Learning without translation -> stay Learning + show translation
  assert.deepEqual(resolveClickKnownCycle(1, false, false), { inline: "show" });
  assert.deepEqual(resolveClickKnownCycle(3, false, false), { inline: "show" });
  // Learning with translation -> Known + hide translation + mark promoted
  assert.deepEqual(resolveClickKnownCycle(1, true, false), { nextStatus: 4, inline: "hide", markPromoted: true });
  // Promoted Known -> back to Learning + automatically show translation
  assert.deepEqual(resolveClickKnownCycle(4, false, true), { nextStatus: 1, inline: "show" });
  // Ordinary Known (never promoted in this lesson, e.g. accidental click on "un") -> stays Known, no translation
  assert.deepEqual(resolveClickKnownCycle(4, false, false), { inline: "none" });
});

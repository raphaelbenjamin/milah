import assert from "node:assert/strict";
import test from "node:test";
import { featuredItem, filterFinds, searchKey } from "../src/views/discover/feed.ts";

test("local search handles accents and niqqud without conflating Japanese kana", () => {
  assert.equal(searchKey("  CAFÉ "), "cafe");
  assert.equal(searchKey("שָׁלוֹם"), "שלום");
  assert.notEqual(searchKey("か"), searchKey("が"));
  assert.equal(searchKey("学习"), "学习");
});

test("featured choice prefers recent unimported lessons and leaves order intact", () => {
  const now = 2_000_000;
  const old = { published: 1, image: "cover", kind: "video", shelf: "learn" };
  const recent = { published: now - 1, kind: "text" };
  const imported = { ...old, published: now, lesson_id: 8 };
  const items = Object.freeze([old, imported, recent]);
  assert.equal(featuredItem(items, now), recent);
  assert.equal(featuredItem([imported, old], now), old);
  assert.equal(featuredItem([imported], now), null);
});

test("filter before limiting local results, including duration boundaries", () => {
  const items = Array.from({ length: 12 }, () => ({ lesson_id: 1, duration: 240 }));
  items.push(...[0, 239, 240, 1200, 1201].map(duration => ({ duration })));
  const matches = length => filterFinds(items, { hideKnown: true, length }).slice(0, 12).map(x => x.duration);
  assert.deepEqual(matches("short"), [239]);
  assert.deepEqual(matches("medium"), [240, 1200]);
  assert.deepEqual(matches("long"), [1201]);
});

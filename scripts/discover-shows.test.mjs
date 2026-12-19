import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { rank, coverage } from "../src/views/discover/recommend.ts";

const catalog = JSON.parse(
  readFileSync(new URL("../src/views/discover/catalog.json", import.meta.url)),
);
test("the starter catalog only exposes verified episodes and isolates multi-show publishers", () => {
  assert.equal(catalog.length, 46);
  const available = catalog.filter((s) => s.id);
  assert.equal(available.length, 41);
  assert.equal(new Set(available.map((s) => s.id)).size, available.length);
  for (const s of available) {
    assert.match(s.channel, /^UC[\w-]{22}$/);
    assert.ok(s.id === s.channel || /^PL[\w-]+$/.test(s.id));
    assert.ok(s.episodes.length);
    for (const e of s.episodes) {
      assert.match(e.id, /^[\w-]{11}$/);
      assert.ok(e.duration >= s.minimum && e.title);
    }
  }
  const stories = available.find((s) => s.name === "Stories by Cecilia Sala");
  const other = available.find((s) => s.name === "Non hanno un amico");
  assert.equal(stories.channel, other.channel);
  assert.notEqual(stories.id, other.id);
});
test("latest, recommendations and imported videos stay distinct", () => {
  const shows = catalog.filter((s) => s.lang === "it" && s.id);
  const followed = shows[0];
  const { latest, recommended } = rank(
    [...shows, followed],
    [],
    { [followed.id]: true },
    2,
    () => undefined,
    (e) => e.id === shows[1].episodes[0].id,
  );
  assert.ok(latest.length > 0 && latest.every((x) => x.show === followed));
  assert.equal(recommended.length, 4);
  assert.ok(
    recommended.every(
      (x) => x.show.learner && x.e.id !== shows[1].episodes[0].id,
    ),
  );
  const all = [...latest, ...recommended];
  assert.equal(new Set(all.map((x) => x.e.id)).size, all.length);
});
test("coverage requires actual words and overrides coarse level guesses", () => {
  assert.equal(coverage(), null);
  assert.equal(coverage({ total: 0, known: 0 }), null);
  const shows = catalog.filter((s) => s.lang === "es" && s.id);
  const id = shows.find((s) => !s.learner).episodes[0].id;
  const { recommended } = rank(
    shows,
    [],
    {},
    1,
    (k) => (k === id ? { known: 94, total: 100 } : undefined),
    () => false,
  );
  assert.equal(recommended[0].e.id, id);
});

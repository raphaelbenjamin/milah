import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import {
  catalog,
  playlistId,
  episodeOrder,
  feedKey,
} from "../src/catalog/podcasts.ts";
import { rank, coverage } from "../src/views/discover/recommend.ts";

test("catalog keys, artwork and platform identities are consistent", () => {
  for (const field of ["id", "apple", "rss", "spotify"]) {
    const values = catalog.map((s) => s[field]).filter(Boolean);
    assert.equal(new Set(values).size, values.length, field);
  }
  for (const s of catalog) {
    assert.ok(s.name && s.id && s.lang && s.topic && s.difficulty);
    if (s.personal) assert.ok((s.publisher && s.art) || s.review);
    if (s.art?.startsWith("/"))
      assert.ok(
        existsSync(new URL("../public" + s.art, import.meta.url)),
        s.name,
      );
    for (const url of [s.apple, s.rss, s.spotify, s.official].filter(Boolean))
      assert.equal(new URL(url).protocol, "https:");
    assert.ok(
      feedKey(s) || s.review || s.apple || s.spotify || s.official,
      s.name,
    );
    if (!s.channel) continue;
    assert.match(s.channel, /^UC[\w-]{22}$/);
    assert.ok(s.id === s.channel || /^PL[\w-]+$/.test(s.id));
    assert.ok(s.episodes.length, s.name);
    for (const e of s.episodes) {
      assert.match(e.id, /^[\w-]{11}$/);
      assert.ok(e.duration >= s.minimum && e.title);
    }
  }
});
test("playlist links accept shared lists only and views sort without mutating source order", () => {
  const id = "PL1234567890123456789";
  for (const url of [
    "https://www.youtube.com/playlist?list=",
    "https://youtu.be/video?list=",
  ])
    assert.equal(playlistId(url + id), id);
  for (const url of [
    "https://evil.test/?list=" + id,
    "https://youtube.com/?list=WL",
    "broken",
  ])
    assert.equal(playlistId(url), null);
  const es = [{}, { views: 0 }, { views: 99 }, { views: 10 }];
  assert.deepEqual(episodeOrder(es, true), [es[2], es[3], es[1], es[0]]);
  assert.equal(episodeOrder(es, false), es);
});
test("languages group into five categories with stable source identities", () => {
  for (const lang of ["it", "es", "he", "de"]) {
    const categories = new Set(
      catalog.filter((s) => s.lang === lang).map((s) => s.category),
    );
    assert.deepEqual(
      categories,
      new Set(["language", "world", "knowledge", "stories", "life"]),
    );
  }
  assert.equal(catalog.find((s) => s.name.includes("BenNaNa")).lang, "it");
  assert.equal(catalog.find((s) => s.name === "Geopolítica Pop").lang, "es");
  assert.equal(catalog.filter((s) => s.name === "Veleno").length, 1);
  const radio = catalog.find((s) => s.rss && !s.channel);
  assert.equal(feedKey(radio), "rss:" + radio.id);
  const show = catalog.find((s) => s.channel && s.rss);
  assert.equal(feedKey(show), show.id);
  assert.equal(feedKey(show, true), "rss:" + show.id);
  const available = catalog.filter((s) => s.channel);
  const stories = available.find((s) => s.name === "Stories");
  const other = available.find((s) => s.name === "Non hanno un amico");
  assert.equal(stories.channel, other.channel);
  assert.notEqual(stories.id, other.id);
});
test("latest, recommendations and imported videos stay distinct", () => {
  const shows = catalog.filter((s) => s.lang === "it" && s.channel);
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
  const shows = catalog.filter((s) => s.lang === "es" && s.channel);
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

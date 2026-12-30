import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createNodeSqliteAdapter, openLocalSyncDb } from "../mobile-sync/local-server.mjs";
import { handleApiRequest } from "../mobile-sync/src/syncCore.mjs";
import {
  applyPulledDeltasToMilahDb,
  cacheHash,
  exportFromMilahDb,
  pushBundleToSync,
  selectionContext,
  tokenizeText,
} from "./mobile-sync.mjs";

function createSyntheticMilahDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE lessons(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uid TEXT,
      lang TEXT NOT NULL,
      title TEXT NOT NULL,
      collection TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'text',
      source TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL,
      media_path TEXT,
      timings TEXT,
      hue INTEGER NOT NULL DEFAULT 210,
      word_count INTEGER NOT NULL DEFAULT 0,
      page INTEGER NOT NULL DEFAULT 0,
      completed INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      opened_at INTEGER,
      position REAL NOT NULL DEFAULT 0,
      anchor INTEGER NOT NULL DEFAULT 0,
      duration REAL NOT NULL DEFAULT 0,
      cover_path TEXT
    );
    CREATE TABLE terms(
      lang TEXT NOT NULL,
      term TEXT NOT NULL,
      status INTEGER NOT NULL,
      translation TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      lemma TEXT NOT NULL DEFAULT '',
      context TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(lang, term)
    );
    CREATE TABLE tcache(k TEXT PRIMARY KEY, v TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE tombstones(kind TEXT NOT NULL, key TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(kind, key));
  `);

  db.prepare("INSERT INTO settings(key, value) VALUES (?, ?)").run("ui_lang", "en");
  db.prepare("INSERT INTO settings(key, value) VALUES (?, ?)").run("online_model_chatgpt_preload", "gpt-6.2-sol");
  db.prepare("INSERT INTO settings(key, value) VALUES (?, ?)").run("level_zh", "B1");

  // 1. Spanish chapter with preloaded GPT-6.2 Sol contextual glosses + audio timings
  const esText = "Exponte a la luz solar temprano.";
  const esTimings = JSON.stringify([[0, 7, 0.1, 0.6], [10, 12, 0.7, 0.9], [13, 16, 1.0, 1.3]]);
  db.prepare(
    `INSERT INTO lessons(id, uid, lang, title, collection, kind, text, media_path, timings, duration, word_count, page, anchor, completed, created_at, opened_at)
     VALUES (10, 'uid-es-1', 'es', 'Capítulo 1', 'Protocolos', 'book', ?, '/tmp/ep.m4a', ?, 42.5, 6, 1, 2, 0, 1700000000, 1700000100)`,
  ).run(esText, esTimings);

  const esTokens = tokenizeText(esText, "es");
  const exponteIdx = esTokens.findIndex((t) => t.k === "exponte");
  const esCtx = selectionContext(esText, esTokens, exponteIdx);
  const preloadKey = cacheHash([
    "word-preload-1",
    "gpt-6.2-sol",
    "es",
    "en",
    esTokens[exponteIdx].t,
    esCtx.sentence,
    String(esCtx.offset),
  ]);
  db.prepare("INSERT INTO tcache(k, v, created_at) VALUES (?, ?, ?)").run(preloadKey, "expose yourself", 1700000050);

  // Saved terms: one Learning, one to be reset to New (tombstoned)
  db.prepare(
    "INSERT INTO terms(lang, term, status, translation, note, lemma, context, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run("es", "luz", 1, "light", "", "luz", esText, 1700000010, 1700000010);
  db.prepare(
    "INSERT INTO terms(lang, term, status, translation, note, lemma, context, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run("es", "temprano", 1, "early", "", "temprano", esText, 1700000010, 1700000010);

  // Existing inline pin on "luz"
  const luzToken = esTokens.find((t) => t.k === "luz");
  db.prepare("INSERT INTO settings(key, value) VALUES (?, ?)").run(
    "lesson_inline_translations_10",
    JSON.stringify({ [luzToken.s]: { word: luzToken.t, translation: "light", pinnedAt: 1700000080 } }),
  );

  // 2. Mandarin lesson with tutor-unified-v1 contextual pinyin reading
  const zhText = "我坐火车回家。";
  db.prepare(
    `INSERT INTO lessons(id, uid, lang, title, collection, kind, text, word_count, page, anchor, completed, created_at, opened_at)
     VALUES (11, 'uid-zh-1', 'zh', '第一课', 'Mandarin', 'text', ?, 4, 0, 0, 0, 1700000000, 1700000050)`,
  ).run(zhText);
  const zhTokens = tokenizeText(zhText, "zh");
  const trainIdx = zhTokens.findIndex((t) => t.t === "火车");
  assert.ok(trainIdx >= 0, "Mandarin segmentation should isolate 火车");
  const zhCtx = selectionContext(zhText, zhTokens, trainIdx);
  const tutorBase = cacheHash(["tutor-v5", "chatgpt:gpt-6.2-sol", "zh", "en", "B1", "火车", zhCtx.sentence]);
  const tutorKey = cacheHash(["tutor-unified-v1", tutorBase, String(zhCtx.offset)]);
  db.prepare("INSERT INTO tcache(k, v, created_at) VALUES (?, ?, ?)").run(
    tutorKey,
    JSON.stringify({ reading: "huǒchē", meaning: "train" }),
    1700000060,
  );

  // 3. Hebrew RTL lesson with niqqud
  const heText = "שָׁלוֹם עוֹלָם.";
  db.prepare(
    `INSERT INTO lessons(id, uid, lang, title, collection, kind, text, word_count, page, anchor, completed, created_at, opened_at)
     VALUES (12, 'uid-he-1', 'he', 'פרק 1', 'Hebrew', 'text', ?, 2, 0, 0, 0, 1700000000, 1700000040)`,
  ).run(heText);

  db.close();
  return { esTokens, exponteIdx };
}

test("mobile sync: auth, Mac preloaded export, Mandarin pinyin, conflict resolution, and bidirectional round-trip", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "milah-mobile-test-"));
  const macDbPath = path.join(tmpDir, "lumen.db");
  const serverDbPath = path.join(tmpDir, "sync.db");
  const token = "milah-test-secret-token-2026-abcdef";

  const { esTokens, exponteIdx } = createSyntheticMilahDb(macDbPath);
  const sqlite = openLocalSyncDb(serverDbPath);
  const dbAdapter = createNodeSqliteAdapter(sqlite);
  const baseUrl = "https://milah-mobile.local";

  // Intercept fetch in-process to run the exact Cloudflare Worker handler (zero sockets needed)
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const req = new Request(typeof input === "string" ? input : input.url, init);
    return handleApiRequest(req, dbAdapter, token);
  };

  try {
    // 1. Auth enforcement
    const unauth = await fetch(`${baseUrl}/api/health`);
    assert.equal(unauth.status, 401);

    const wrongAuth = await fetch(`${baseUrl}/api/health`, {
      headers: { authorization: "Bearer wrong-token-value-123456" },
    });
    assert.equal(wrongAuth.status, 401);

    const okAuth = await fetch(`${baseUrl}/api/health`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(okAuth.status, 200);

    // 2. Read-only Mac export verifies preloaded glosses, Mandarin contextual pinyin, and Hebrew tokens
    const esBundle = exportFromMilahDb(macDbPath, { lesson: "10" });
    assert.equal(esBundle.lessons.length, 1);
    assert.equal(esBundle.stats[0].preloadedHits, 1);
    assert.equal(esBundle.lessons[0].glosses[esTokens[exponteIdx].s].g, "expose yourself");
    assert.equal(esBundle.terms.length, 2);
    assert.equal(esBundle.inline_pins.length, 1);

    const zhBundle = exportFromMilahDb(macDbPath, { lesson: "11" });
    assert.equal(zhBundle.stats[0].readingHits, 1);
    const zhGlossEntries = Object.values(zhBundle.lessons[0].glosses);
    assert.equal(zhGlossEntries[0].r, "huǒchē");
    assert.equal(zhGlossEntries[0].g, "train");

    // 3. Push Mac bundle to sync server
    const pushRes = await pushBundleToSync(baseUrl, token, esBundle);
    assert.ok(pushRes.rev >= 1);

    // 4. iPhone pulls bootstrap + full lesson
    const bootRes = await fetch(`${baseUrl}/api/sync/bootstrap`, {
      headers: { authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    assert.equal(bootRes.lessons.length, 1);
    assert.equal(bootRes.lessons[0].uid, "uid-es-1");
    assert.equal(bootRes.lessons[0].has_audio, 1);
    assert.equal(bootRes.lessons[0].duration, 42.5);
    assert.equal(bootRes.lessons[0].timings, undefined);
    assert.equal(bootRes.terms.length, 2);

    const fullLessonRes = await fetch(`${baseUrl}/api/sync/lesson/uid-es-1`, {
      headers: { authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    assert.equal(fullLessonRes.lesson.text, "Exponte a la luz solar temprano.");
    assert.equal(fullLessonRes.lesson.has_audio, 1);
    assert.equal(fullLessonRes.lesson.duration, 42.5);
    assert.deepEqual(JSON.parse(fullLessonRes.lesson.timings), [[0, 7, 0.1, 0.6], [10, 12, 0.7, 0.9], [13, 16, 1.0, 1.3]]);
    const packed = JSON.parse(fullLessonRes.lesson.tokens_json);
    assert.equal(packed.v, 2);

    // 5. Simulate iPhone offline mutations pushed back + stale conflict rejection
    const mobilePush = await fetch(`${baseUrl}/api/sync/push`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        progress: [
          // Newer mobile reading position
          { lesson_uid: "uid-es-1", page: 4, anchor: 9, completed: false, opened_at: 1700000500, progress_updated_at: 1700000500 },
          // Stale older reading position that must NOT win
          { lesson_uid: "uid-es-1", page: 0, anchor: 0, completed: false, opened_at: 1700000001, progress_updated_at: 1700000001 },
        ],
        terms: [
          // New -> Learning
          { lang: "es", term: "exponte", status: 1, translation: "expose yourself", updated_at: 1700000505, deleted: 0 },
          // Learning -> Known (empty translation preserves existing "light")
          { lang: "es", term: "luz", status: 4, translation: "", updated_at: 1700000506, deleted: 0 },
          // Reset to New (tombstone)
          { lang: "es", term: "temprano", status: 0, translation: "", updated_at: 1700000507, deleted: 1 },
          // Stale term edit must NOT overwrite
          { lang: "es", term: "luz", status: 1, translation: "wrong", updated_at: 1700000002, deleted: 0 },
        ],
        inline_pins: [
          { lesson_uid: "uid-es-1", token_s: esTokens[exponteIdx].s, word: "Exponte", translation: "expose yourself", updated_at: 1700000510, deleted: 0 },
        ],
      }),
    }).then((r) => r.json());

    assert.equal(mobilePush.ok, true);
    assert.equal(mobilePush.applied.progress, 1);
    assert.equal(mobilePush.applied.terms, 3);
    assert.equal(mobilePush.applied.inline_pins, 1);

    // 6. Verify re-pushing Mac content does NOT clobber newer mobile reading progress
    await pushBundleToSync(baseUrl, token, esBundle);
    const afterMacRepush = await fetch(`${baseUrl}/api/sync/lesson/uid-es-1`, {
      headers: { authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    assert.equal(afterMacRepush.lesson.anchor, 9);
    assert.equal(afterMacRepush.lesson.page, 4);

    // 7. Pull deltas back into Mac SQLite (record-level transaction) and verify exact state
    const delta = await fetch(`${baseUrl}/api/sync/pull?since_rev=0`, {
      headers: { authorization: `Bearer ${token}` },
    }).then((r) => r.json());

    const pullReport = applyPulledDeltasToMilahDb(macDbPath, delta);
    assert.equal(pullReport.lessonsUpdated, 1);
    assert.equal(pullReport.termsUpserted, 2);
    assert.equal(pullReport.termsDeleted, 1);
    assert.ok(pullReport.pinsMerged >= 1);

    const verifyDb = new DatabaseSync(macDbPath, { readOnly: true });
    try {
      const lessonRow = verifyDb.prepare("SELECT page, anchor, opened_at FROM lessons WHERE uid = 'uid-es-1'").get();
      assert.equal(lessonRow.page, 4);
      assert.equal(lessonRow.anchor, 9);
      assert.equal(lessonRow.opened_at, 1700000500);

      const exponteRow = verifyDb.prepare("SELECT status, translation FROM terms WHERE lang = 'es' AND term = 'exponte'").get();
      assert.equal(exponteRow.status, 1);
      assert.equal(exponteRow.translation, "expose yourself");

      const luzRow = verifyDb.prepare("SELECT status, translation FROM terms WHERE lang = 'es' AND term = 'luz'").get();
      assert.equal(luzRow.status, 4);
      assert.equal(luzRow.translation, "light"); // preserved!

      const tempranoRow = verifyDb.prepare("SELECT * FROM terms WHERE lang = 'es' AND term = 'temprano'").get();
      assert.equal(tempranoRow, undefined);

      const tomb = verifyDb.prepare("SELECT at FROM tombstones WHERE kind = 'term' AND key = 'es:temprano'").get();
      assert.equal(tomb.at, 1700000507);

      const pinsSetting = JSON.parse(
        verifyDb.prepare("SELECT value FROM settings WHERE key = 'lesson_inline_translations_10'").get().value,
      );
      assert.equal(pinsSetting[String(esTokens[exponteIdx].s)].translation, "expose yourself");
    } finally {
      verifyDb.close();
    }
    // 8. Verify lesson deletion propagation (soft-delete in D1 + omitted from bootstrap + flagged in pull)
    const delRes = await fetch(`${baseUrl}/api/sync/push`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ deleted_lessons: ["uid-es-1"] }),
    }).then((r) => r.json());
    assert.equal(delRes.ok, true);
    assert.equal(delRes.applied.deleted_lessons, 1);

    const uidsRes = await fetch(`${baseUrl}/api/sync/lesson-uids`, {
      headers: { authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    assert.deepEqual(uidsRes.uids, []);

    const bootAfterDel = await fetch(`${baseUrl}/api/sync/bootstrap`, {
      headers: { authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    assert.equal(bootAfterDel.lessons.length, 0);

    const pullAfterDel = await fetch(`${baseUrl}/api/sync/pull?since_rev=${delRes.rev - 1}`, {
      headers: { authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    assert.equal(pullAfterDel.lessons.length, 1);
    assert.equal(pullAfterDel.lessons[0].deleted, 1);
  } finally {
    globalThis.fetch = originalFetch;
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("private recording upload, availability and byte-for-byte download", async () => {
  const token = "synthetic-test-token";
  const db = { first: async (_, [uid]) => uid === "one" ? { uid } : null };
  const objects = new Map();
  const bucket = {
    async put(key, stream, { httpMetadata }) {
      const body = await new Response(stream).arrayBuffer();
      objects.set(key, { body, size: body.byteLength, httpMetadata });
    },
    head: key => objects.get(key),
    get: key => objects.get(key),
  };
  const bytes = new Uint8Array([0, 255, 12, 4]);
  function request(method, uid = "one", auth = token, type = "audio/mp4", size = bytes.length) {
    return new Request("https://example.test/api/sync/audio/" + uid, {
      method, headers: { authorization: "Bearer " + auth, "content-type": type, "content-length": String(size) },
      body: method === "PUT" ? bytes : null,
    });
  }
  const run = (...args) => handleApiRequest(request(...args), db, token, bucket);
  assert.equal((await handleApiRequest(request("PUT"), db, token)).status, 404);
  assert.equal((await run("HEAD")).status, 404);
  assert.equal((await run("PUT", "missing")).status, 404);
  assert.equal((await run("PUT", "one", "bad")).status, 401);
  assert.equal((await run("PUT", "one", token, "text/html")).status, 415);
  assert.equal((await run("PUT", "one", token, "audio/mp4", 100000001)).status, 413);
  assert.equal((await run("PUT")).status, 204);
  assert.equal((await run("GET", "one", "bad")).status, 401);
  assert.equal((await run("HEAD")).body, null);
  const response = await run("GET");
  assert.equal(response.headers.get("content-type"), "audio/mp4");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
});

/**
 * Milah Mobile Sync — shared record-level HTTP sync engine.
 * Runs identically on Cloudflare Workers (D1) and local Node (node:sqlite).
 * Uses single-statement conflict-guarded SQL upserts executed via db.batch()
 * so hundreds of terms/pins sync in milliseconds with zero per-row SELECT round-trips.
 */

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

const D1_BATCH_CHUNK = 80;

let schemaReady = false;
async function ensureSchemaV2(db) {
  if (schemaReady) return;
  try {
    await db.run(
      "CREATE TABLE IF NOT EXISTS covers (key TEXT PRIMARY KEY, data TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0)",
    );
    await db.run("CREATE INDEX IF NOT EXISTS idx_covers_rev ON covers(rev)");
  } catch {
    // already exists
  }
  for (const ddl of [
    "ALTER TABLE lessons ADD COLUMN cover_key TEXT",
    "ALTER TABLE lessons ADD COLUMN preloaded_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE lessons ADD COLUMN timings TEXT",
    "ALTER TABLE lessons ADD COLUMN duration REAL NOT NULL DEFAULT 0",
    "ALTER TABLE lessons ADD COLUMN has_audio INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE lessons ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0",
  ]) {
    try {
      await db.run(ddl);
    } catch {
      // column already exists
    }
  }
  schemaReady = true;
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function isAuthorized(request, expectedToken) {
  if (!expectedToken || typeof expectedToken !== "string" || expectedToken.length < 16) {
    return false;
  }
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return false;
  const provided = header.slice(7).trim();
  return timingSafeEqual(provided, expectedToken);
}

async function getCurrentRev(db) {
  const row = await db.first("SELECT value FROM sync_meta WHERE key = 'rev'");
  return row ? Number(row.value) || 0 : 0;
}

async function bumpRev(db) {
  const next = (await getCurrentRev(db)) + 1;
  await db.run(
    "INSERT INTO sync_meta (key, value) VALUES ('rev', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [String(next)],
  );
  return next;
}

function sanitizeInt(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function sanitizeString(v, maxLen = 4096) {
  if (typeof v !== "string") return "";
  return v.length > maxLen ? v.slice(0, maxLen) : v;
}

function buildLessonUpsert(lesson, rev) {
  const uid = sanitizeString(lesson?.uid, 128).trim();
  if (!uid) return null;
  const lang = sanitizeString(lesson.lang, 16).trim();
  const title = sanitizeString(lesson.title, 512);
  const collection = sanitizeString(lesson.collection, 512);
  const kind = sanitizeString(lesson.kind || "text", 32);
  const text = typeof lesson.text === "string" ? lesson.text : "";
  const tokensJson = typeof lesson.tokens_json === "string"
    ? lesson.tokens_json
    : JSON.stringify(lesson.tokens ?? []);
  const glossesJson = typeof lesson.glosses_json === "string"
    ? lesson.glosses_json
    : JSON.stringify(lesson.glosses ?? {});
  const timings = typeof lesson.timings === "string" && lesson.timings.trim() ? lesson.timings : null;
  const rawDuration = Number(lesson.duration);
  const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;
  const hasAudio = lesson.has_audio ? 1 : 0;
  const coverData = typeof lesson.cover_data === "string" ? lesson.cover_data : null;
  const coverKey = typeof lesson.cover_key === "string" && lesson.cover_key.trim() ? sanitizeString(lesson.cover_key, 256) : null;
  const preloadedCount = Math.max(0, sanitizeInt(lesson.preloaded_count, 0));
  const wordCount = Math.max(0, sanitizeInt(lesson.word_count, 0));
  const page = Math.max(0, sanitizeInt(lesson.page, 0));
  const anchor = Math.max(0, sanitizeInt(lesson.anchor, 0));
  const completed = lesson.completed ? 1 : 0;
  const openedAt = Math.max(0, sanitizeInt(lesson.opened_at, 0));
  const progressUpdatedAt = Math.max(0, sanitizeInt(lesson.progress_updated_at, openedAt));
  const contentUpdatedAt = Math.max(0, sanitizeInt(lesson.content_updated_at, Date.now()));

  return {
    sql: `INSERT INTO lessons (
            uid, lang, title, collection, kind, text, tokens_json, glosses_json, timings, duration, has_audio,
            cover_data, cover_key, preloaded_count,
            word_count, page, anchor, completed, opened_at, progress_updated_at, content_updated_at, rev
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(uid) DO UPDATE SET
            lang = excluded.lang,
            title = excluded.title,
            collection = excluded.collection,
            kind = excluded.kind,
            text = CASE WHEN excluded.content_updated_at >= lessons.content_updated_at THEN excluded.text ELSE lessons.text END,
            tokens_json = CASE WHEN excluded.content_updated_at >= lessons.content_updated_at THEN excluded.tokens_json ELSE lessons.tokens_json END,
            glosses_json = CASE WHEN excluded.content_updated_at >= lessons.content_updated_at THEN excluded.glosses_json ELSE lessons.glosses_json END,
            timings = CASE WHEN excluded.timings IS NOT NULL AND (lessons.timings IS NULL OR excluded.content_updated_at >= lessons.content_updated_at) THEN excluded.timings ELSE lessons.timings END,
            duration = CASE WHEN excluded.duration > 0 AND (lessons.duration <= 0 OR excluded.content_updated_at >= lessons.content_updated_at) THEN excluded.duration ELSE lessons.duration END,
            has_audio = MAX(lessons.has_audio, excluded.has_audio),
            cover_data = COALESCE(excluded.cover_data, lessons.cover_data),
            cover_key = COALESCE(excluded.cover_key, lessons.cover_key),
            preloaded_count = CASE WHEN excluded.content_updated_at >= lessons.content_updated_at THEN excluded.preloaded_count ELSE lessons.preloaded_count END,
            word_count = excluded.word_count,
            page = CASE WHEN excluded.progress_updated_at >= lessons.progress_updated_at THEN excluded.page ELSE lessons.page END,
            anchor = CASE WHEN excluded.progress_updated_at >= lessons.progress_updated_at THEN excluded.anchor ELSE lessons.anchor END,
            completed = CASE WHEN excluded.progress_updated_at >= lessons.progress_updated_at THEN excluded.completed ELSE lessons.completed END,
            opened_at = MAX(lessons.opened_at, excluded.opened_at),
            progress_updated_at = MAX(lessons.progress_updated_at, excluded.progress_updated_at),
            content_updated_at = MAX(lessons.content_updated_at, excluded.content_updated_at),
            deleted = 0,
            rev = excluded.rev`,
    params: [
      uid, lang, title, collection, kind, text, tokensJson, glossesJson, timings, duration, hasAudio,
      coverData, coverKey, preloadedCount,
      wordCount, page, anchor, completed, openedAt, progressUpdatedAt, contentUpdatedAt, rev,
    ],
  };
}

function buildCoverUpsert(cover, rev) {
  const key = sanitizeString(cover?.key, 256).trim();
  const data = typeof cover?.data === "string" ? cover.data : "";
  if (!key || !data) return null;
  return {
    sql: `INSERT INTO covers (key, data, rev) VALUES (?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET data = excluded.data, rev = excluded.rev`,
    params: [key, data, rev],
  };
}

function buildProgressUpdate(item, rev) {
  const uid = sanitizeString(item?.lesson_uid ?? item?.uid, 128).trim();
  if (!uid) return null;
  const updatedAt = Math.max(0, sanitizeInt(item.progress_updated_at ?? item.updated_at, Date.now()));
  const page = Math.max(0, sanitizeInt(item.page, 0));
  const anchor = Math.max(0, sanitizeInt(item.anchor, 0));
  const completed = item.completed ? 1 : 0;
  const openedAt = Math.max(0, sanitizeInt(item.opened_at, updatedAt));

  return {
    sql: `UPDATE lessons
            SET page = ?,
                anchor = ?,
                completed = ?,
                opened_at = MAX(opened_at, ?),
                progress_updated_at = ?,
                rev = ?
          WHERE uid = ? AND ? >= progress_updated_at`,
    params: [page, anchor, completed, openedAt, updatedAt, rev, uid, updatedAt],
  };
}

function buildTermUpsert(item, rev) {
  const lang = sanitizeString(item?.lang, 16).trim();
  const term = sanitizeString(item?.term, 256).trim();
  if (!lang || !term) return null;

  const updatedAt = Math.max(0, sanitizeInt(item.updated_at, Date.now()));
  const deleted = item.deleted || item.status === 0 ? 1 : 0;
  const status = deleted ? 0 : Math.min(5, Math.max(1, sanitizeInt(item.status, 1)));
  const translation = deleted ? "" : sanitizeString(item.translation, 512);
  const note = deleted ? "" : sanitizeString(item.note, 2048);
  const lemma = deleted ? "" : sanitizeString(item.lemma, 256);
  const context = deleted ? "" : sanitizeString(item.context, 2048);

  return {
    sql: `INSERT INTO terms (lang, term, status, translation, note, lemma, context, updated_at, deleted, rev)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(lang, term) DO UPDATE SET
            status = CASE WHEN excluded.updated_at >= terms.updated_at THEN excluded.status ELSE terms.status END,
            translation = CASE
              WHEN excluded.updated_at >= terms.updated_at THEN
                CASE WHEN excluded.deleted = 1 THEN '' WHEN excluded.translation <> '' THEN excluded.translation ELSE terms.translation END
              ELSE terms.translation
            END,
            note = CASE
              WHEN excluded.updated_at >= terms.updated_at THEN
                CASE WHEN excluded.deleted = 1 THEN '' WHEN excluded.note <> '' THEN excluded.note ELSE terms.note END
              ELSE terms.note
            END,
            lemma = CASE
              WHEN excluded.updated_at >= terms.updated_at THEN
                CASE WHEN excluded.deleted = 1 THEN '' WHEN excluded.lemma <> '' THEN excluded.lemma ELSE terms.lemma END
              ELSE terms.lemma
            END,
            context = CASE
              WHEN excluded.updated_at >= terms.updated_at THEN
                CASE WHEN excluded.deleted = 1 THEN '' WHEN excluded.context <> '' THEN excluded.context ELSE terms.context END
              ELSE terms.context
            END,
            deleted = CASE WHEN excluded.updated_at >= terms.updated_at THEN excluded.deleted ELSE terms.deleted END,
            rev = CASE WHEN excluded.updated_at >= terms.updated_at THEN excluded.rev ELSE terms.rev END,
            updated_at = MAX(terms.updated_at, excluded.updated_at)
          WHERE excluded.updated_at >= terms.updated_at
            AND (
              terms.status <> excluded.status
              OR terms.deleted <> excluded.deleted
              OR (excluded.translation <> '' AND terms.translation <> excluded.translation)
              OR (excluded.note <> '' AND terms.note <> excluded.note)
            )`,
    params: [lang, term, status, translation, note, lemma, context, updatedAt, deleted, rev],
  };
}

function buildInlinePinUpsert(item, rev) {
  const lessonUid = sanitizeString(item?.lesson_uid, 128).trim();
  const tokenS = sanitizeInt(item?.token_s, -1);
  if (!lessonUid || tokenS < 0) return null;

  const updatedAt = Math.max(0, sanitizeInt(item.updated_at, Date.now()));
  const deleted = item.deleted ? 1 : 0;
  const word = sanitizeString(item.word, 256);
  const translation = sanitizeString(item.translation, 256);

  return {
    sql: `INSERT INTO inline_pins (lesson_uid, token_s, word, translation, updated_at, deleted, rev)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(lesson_uid, token_s) DO UPDATE SET
            word = excluded.word,
            translation = excluded.translation,
            updated_at = excluded.updated_at,
            deleted = excluded.deleted,
            rev = excluded.rev
          WHERE excluded.updated_at >= inline_pins.updated_at`,
    params: [lessonUid, tokenS, word, translation, updatedAt, deleted, rev],
  };
}

async function execBatched(db, statements) {
  if (!statements.length) return 0;
  let changed = 0;
  if (typeof db.batch === "function") {
    for (let i = 0; i < statements.length; i += D1_BATCH_CHUNK) {
      const chunk = statements.slice(i, i + D1_BATCH_CHUNK);
      const results = await db.batch(chunk);
      for (const r of results) {
        changed += Number(r?.changes ?? r?.meta?.changes ?? 0);
      }
    }
    return changed;
  }
  for (const st of statements) {
    const r = await db.run(st.sql, st.params);
    changed += Number(r?.changes ?? r?.meta?.changes ?? 0);
  }
  return changed;
}

/**
 * Main API router for /api/* routes.
 */
export async function handleApiRequest(request, db, expectedToken, audio) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  if (!expectedToken || expectedToken.length < 16) {
    return jsonResponse(
      { error: "Server sync token is not configured. Set MILAH_SYNC_TOKEN (min 16 chars)." },
      503,
    );
  }

  if (!isAuthorized(request, expectedToken)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  try {
    const recording = path.match(/^\/api\/sync\/audio\/([^/]+)$/);
    if (recording) {
      if (!audio) return new Response(null, { status: 404 });
      const uid = decodeURIComponent(recording[1]);
      if (!uid || uid.length > 128) return new Response(null, { status: 400 });
      const key = "lessons/" + encodeURIComponent(uid);
      if (request.method === "PUT") {
        const contentType = request.headers.get("content-type");
        const size = Number(request.headers.get("content-length"));
        if (!["audio/mp4", "audio/mpeg", "audio/wav", "audio/aac", "audio/flac"].includes(contentType))
          return new Response(null, { status: 415 });
        if (!request.body || !Number.isSafeInteger(size) || size <= 0 || size > 100_000_000)
          return new Response(null, { status: 413 });
        if (!await db.first("SELECT uid FROM lessons WHERE uid = ?", [uid]))
          return new Response(null, { status: 404 });
        await audio.put(key, request.body, { httpMetadata: { contentType } });
        return new Response(null, { status: 204 });
      }
      const head = request.method === "HEAD";
      if (!head && request.method !== "GET") return new Response(null, { status: 405 });
      const obj = head ? await audio.head(key) : await audio.get(key);
      if (!obj) return new Response(null, { status: 404 });
      return new Response(head ? null : obj.body, { headers: {
        "content-type": obj.httpMetadata.contentType,
        "content-length": String(obj.size),
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      } });
    }
    await ensureSchemaV2(db);

    if (request.method === "GET" && path === "/api/health") {
      const rev = await getCurrentRev(db);
      const lessonCount = await db.first("SELECT count(*) AS n FROM lessons WHERE deleted = 0");
      const termCount = await db.first("SELECT count(*) AS n FROM terms WHERE deleted = 0");
      return jsonResponse({
        ok: true,
        rev,
        counts: {
          lessons: Number(lessonCount?.n || 0),
          terms: Number(termCount?.n || 0),
        },
      });
    }

    if (request.method === "GET" && path === "/api/sync/lesson-uids") {
      const rows = await db.all("SELECT uid FROM lessons WHERE deleted = 0");
      return jsonResponse({ uids: rows.map((r) => r.uid) });
    }

    if (request.method === "GET" && path === "/api/sync/bootstrap") {
      const rev = await getCurrentRev(db);
      // Omit duplicated per-chapter cover_data when cover_key is present to keep bootstrap lean
      const lessons = await db.all(
        `SELECT uid, lang, title, collection, kind,
                CASE WHEN cover_key IS NOT NULL AND cover_key <> '' THEN NULL ELSE cover_data END AS cover_data,
                cover_key, preloaded_count, word_count, duration, has_audio,
                page, anchor, completed, opened_at, progress_updated_at, content_updated_at, deleted, rev
         FROM lessons
         WHERE deleted = 0
         ORDER BY opened_at DESC, title ASC`,
      );
      const covers = await db.all("SELECT key, data, rev FROM covers");
      const terms = await db.all(
        `SELECT lang, term, status, translation, note, lemma, context, updated_at, deleted, rev
         FROM terms`,
      );
      const inlinePins = await db.all(
        `SELECT lesson_uid, token_s, word, translation, updated_at, deleted, rev
         FROM inline_pins`,
      );
      return jsonResponse({ rev, lessons, covers, terms, inline_pins: inlinePins });
    }

    const lessonMatch = path.match(/^\/api\/sync\/lesson\/([^/]+)$/);
    if (request.method === "GET" && lessonMatch) {
      const uid = decodeURIComponent(lessonMatch[1]);
      const lesson = await db.first("SELECT * FROM lessons WHERE uid = ?", [uid]);
      if (!lesson) {
        return jsonResponse({ error: "Lesson not found" }, 404);
      }
      return jsonResponse({ lesson });
    }

    if (request.method === "GET" && path === "/api/sync/pull") {
      const sinceRev = Math.max(0, sanitizeInt(url.searchParams.get("since_rev"), 0));
      const rev = await getCurrentRev(db);
      const lessons = await db.all(
        `SELECT uid, lang, title, collection, kind,
                CASE WHEN cover_key IS NOT NULL AND cover_key <> '' THEN NULL ELSE cover_data END AS cover_data,
                cover_key, preloaded_count, word_count, duration, has_audio,
                page, anchor, completed, opened_at, progress_updated_at, content_updated_at, deleted, rev
         FROM lessons
         WHERE rev > ?
         ORDER BY rev ASC`,
        [sinceRev],
      );
      const covers = await db.all("SELECT key, data, rev FROM covers WHERE rev > ? ORDER BY rev ASC", [sinceRev]);
      const terms = await db.all(
        `SELECT lang, term, status, translation, note, lemma, context, updated_at, deleted, rev
         FROM terms
         WHERE rev > ?
         ORDER BY rev ASC`,
        [sinceRev],
      );
      const inlinePins = await db.all(
        `SELECT lesson_uid, token_s, word, translation, updated_at, deleted, rev
         FROM inline_pins
         WHERE rev > ?
         ORDER BY rev ASC`,
        [sinceRev],
      );
      return jsonResponse({ audio_enabled: !!audio, rev, since_rev: sinceRev, lessons, covers, terms, inline_pins: inlinePins });
    }

    if (request.method === "POST" && path === "/api/sync/push") {
      const payload = await request.json();
      const lessons = Array.isArray(payload?.lessons) ? payload.lessons : [];
      const deletedLessons = Array.isArray(payload?.deleted_lessons)
        ? payload.deleted_lessons.map((u) => sanitizeString(u, 128).trim()).filter(Boolean)
        : [];
      const covers = Array.isArray(payload?.covers) ? payload.covers : [];
      const progress = Array.isArray(payload?.progress) ? payload.progress : [];
      const terms = Array.isArray(payload?.terms) ? payload.terms : [];
      const inlinePins = Array.isArray(payload?.inline_pins) ? payload.inline_pins : [];

      const hasWork =
        lessons.length ||
        deletedLessons.length ||
        covers.length ||
        progress.length ||
        terms.length ||
        inlinePins.length;
      const rev = hasWork ? await bumpRev(db) : await getCurrentRev(db);

      const lessonStmts = lessons.map((l) => buildLessonUpsert(l, rev)).filter(Boolean);
      const deleteLessonStmts = deletedLessons.map((uid) => ({
        sql: `UPDATE lessons
                 SET deleted = 1,
                     text = '',
                     tokens_json = '[]',
                     glosses_json = '{}',
                     timings = NULL,
                     has_audio = 0,
                     rev = ?
               WHERE uid = ? AND deleted = 0`,
        params: [rev, uid],
      }));
      const coverStmts = covers.map((c) => buildCoverUpsert(c, rev)).filter(Boolean);
      const progressStmts = progress.map((p) => buildProgressUpdate(p, rev)).filter(Boolean);
      const termStmts = terms.map((t) => buildTermUpsert(t, rev)).filter(Boolean);
      const pinStmts = inlinePins.map((p) => buildInlinePinUpsert(p, rev)).filter(Boolean);

      const appliedLessons = await execBatched(db, lessonStmts);
      const appliedDeletedLessons = await execBatched(db, deleteLessonStmts);
      const appliedCovers = await execBatched(db, coverStmts);
      const appliedProgress = await execBatched(db, progressStmts);
      const appliedTerms = await execBatched(db, termStmts);
      const appliedPins = await execBatched(db, pinStmts);

      if (audio && deletedLessons.length && typeof audio.delete === "function") {
        await Promise.all(
          deletedLessons.map((uid) =>
            Promise.resolve(audio.delete("lessons/" + encodeURIComponent(uid))).catch(() => {}),
          ),
        );
      }

      return jsonResponse({
        ok: true,
        rev,
        applied: {
          lessons: appliedLessons,
          deleted_lessons: appliedDeletedLessons,
          covers: appliedCovers,
          progress: appliedProgress,
          terms: appliedTerms,
          inline_pins: appliedPins,
        },
      });
    }

    return jsonResponse({ error: "Not found" }, 404);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isQuota = /exceeded D1's free tier|daily row write limit/i.test(message);
    return jsonResponse({ error: message, quota_exceeded: isQuota }, isQuota ? 429 : 500);
  }
}

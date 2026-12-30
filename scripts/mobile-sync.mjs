#!/usr/bin/env node
/**
 * Milah Mobile Sync CLI — safe record-level exporter & bidirectional sync bridge
 * between local Mac Milah SQLite and the Cloudflare Workers + D1 sync API.
 *
 * Guarantees:
 * - Export / push opens the database strictly read-only.
 * - Pull / sync only applies record-level changes inside a SQLite transaction
 *   with timestamp conflict checks (never overwrites live DB files or touches AI keys).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const DEFAULT_MILAH_DB = path.join(
  os.homedir(),
  "Library",
  "Application Support",
  "com.raphaelbenjamin.milah",
  "lumen.db",
);

const STRIPS_ACCENTS = new Set(["", "en", "it", "de", "pt", "ru", "es", "uk", "bg"]);
const ELISION_LANGS = new Set(["it", "fr", "pt", "ca"]);
const LETTER = /\p{L}/u;
const SENTENCE_END = /[.!?…;。！？।؟׃]|\n/;

function stripHebrewMarks(text) {
  return text.normalize("NFD").replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g, "");
}

export function normalizeWord(s, lang = "") {
  let t = s.trim().toLowerCase().replace(/’/g, "'");
  if (lang === "he") {
    t = stripHebrewMarks(t).replace(/׳/g, "'").replace(/״/g, '"');
  }
  t = STRIPS_ACCENTS.has(lang)
    ? t.normalize("NFD").replace(/[\u0301\u0300]/g, "").normalize("NFC")
    : t.normalize("NFC");
  return t.split(/\s+/).filter(Boolean).join(" ");
}

export function tokenizeText(text, lang) {
  const seg = new Intl.Segmenter(lang || "en", { granularity: "word" });
  const out = [];
  const push = (t, s) => {
    const w = LETTER.test(t);
    out.push({ t, w, k: w ? normalizeWord(t, lang) : "", s, e: s + t.length });
  };
  for (const part of seg.segment(text)) {
    const t = part.segment;
    if (ELISION_LANGS.has(lang) && LETTER.test(t)) {
      const m = t.match(/^(\p{L}{1,6}['’])(\p{L}.*)$/u);
      if (m) {
        push(m[1], part.index);
        push(m[2], part.index + m[1].length);
        continue;
      }
    }
    push(t, part.index);
  }
  return out;
}

export function sentenceBounds(tokens, i) {
  let a = i;
  while (a > 0) {
    const p = tokens[a - 1];
    if (!p.w && SENTENCE_END.test(p.t)) break;
    a--;
  }
  let b = i;
  while (b < tokens.length) {
    const n = tokens[b];
    if (!n.w && SENTENCE_END.test(n.t)) break;
    b++;
  }
  if (b < tokens.length && !tokens[b].w) b++;
  while (b < tokens.length && !tokens[b].w && /^[»"”’)\]]+$/.test(tokens[b].t.trim()) && tokens[b].t.trim()) b++;
  while (a < b && !tokens[a].w && !tokens[a].t.trim()) a++;
  return [a, b];
}

export function selectionContext(text, tokens, index) {
  const [start, end] = sentenceBounds(tokens, index);
  const sentenceStart = tokens[start]?.s ?? 0;
  const sentenceEnd = tokens[Math.max(end - 1, start)]?.e ?? sentenceStart;
  return {
    sentenceStart,
    sentenceEnd,
    sentence: text.slice(sentenceStart, sentenceEnd).replace(/\s+/g, " ").trim(),
    offset: text.slice(sentenceStart, tokens[index]?.s ?? sentenceStart).replace(/\s+/g, " ").trimStart().length,
  };
}

/** Exact mirror of src-tauri/src/commands.rs `hash(parts: &[&str])`. */
export function cacheHash(parts) {
  const h = crypto.createHash("sha256");
  for (const p of parts) {
    h.update(Buffer.from(String(p), "utf8"));
    h.update(Buffer.from([0]));
  }
  return h.digest("hex");
}

function compactWordGloss(value) {
  if (typeof value !== "string") return false;
  const gloss = value.trim();
  return (
    Array.from(gloss).length <= 64 &&
    !/[\n\r\u2028\u2029]/.test(gloss) &&
    /[\p{L}\p{N}]/u.test(gloss) &&
    gloss.split(/\s+/).length <= 5
  );
}

function readSettingsMap(db) {
  const map = {};
  for (const row of db.prepare("SELECT key, value FROM settings").all()) {
    map[row.key] = row.value;
  }
  return map;
}

function encodeCoverData(coverPath) {
  if (!coverPath || !fs.existsSync(coverPath)) return null;
  try {
    const stat = fs.statSync(coverPath);
    // Keep D1 rows lean; skip unusually huge raw images (> 300 KB)
    if (stat.size > 300 * 1024) return null;
    const ext = path.extname(coverPath).toLowerCase();
    const mime =
      ext === ".png" ? "image/png" :
      ext === ".webp" ? "image/webp" :
      "image/jpeg";
    const b64 = fs.readFileSync(coverPath).toString("base64");
    return `data:${mime};base64,${b64}`;
  } catch {
    return null;
  }
}

/**
 * Resolve preloaded contextual translations and Mandarin contextual readings from Mac `tcache`
 * keyed by each token's stable UTF-16 character offset `token.s`.
 */
export function resolveLessonGlosses(db, lesson, tokens, settings) {
  const native = settings.ui_lang === "fr" ? "fr" : "en";
  const preloadModels = [...new Set([
    settings.online_model_chatgpt_preload,
    settings.online_model_chatgpt,
    "gpt-6.2-sol",
    "gpt-6.1-sol",
  ].filter(Boolean))];
  const brainIds = [...new Set([
    ...preloadModels.map((m) => `chatgpt:${m}`),
    settings.online_model_chatgpt_explain ? `chatgpt:${settings.online_model_chatgpt_explain}` : null,
    settings.llm_model || null,
  ].filter(Boolean))];
  const levels = [...new Set([
    settings[`level_${lesson.lang}`],
    "beginner to intermediate",
    "A2",
    "B1",
    "B2",
  ].filter(Boolean))];
  const wordVersions = lesson.lang === "zh"
    ? [`w5${native === "en" ? "en" : ""}`, `w4${native === "en" ? "en" : ""}`]
    : [`w3${native === "en" ? "en" : ""}`];
  const batchVersions = lesson.lang === "zh" ? ["word-preload-3", "word-preload-2"] : ["word-preload-1"];
  const tutorVersions = lesson.lang === "zh" ? ["tutor-unified-v2", "tutor-unified-v1"] : ["tutor-unified-v1"];

  const cacheStmt = db.prepare("SELECT v FROM tcache WHERE k = ?");
  const getCache = (k) => cacheStmt.get(k)?.v ?? null;

  const glosses = {};
  let preloadedHits = 0;
  let contextHits = 0;
  let readingHits = 0;

  // Cache sentence bounds per sentence start to avoid redundant slicing
  const contextCache = new Map();

  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (!tk.w) continue;
    const ctx = selectionContext(lesson.text, tokens, i);
    const word = tk.t.trim();
    const sentence = ctx.sentence;
    if (!word || !sentence) continue;

    let gloss = "";
    let source = "";
    let reading = "";

    // 1. Preloaded 300-word batch cache — highest priority
    preloadLoop: for (const bv of batchVersions) {
      for (const model of preloadModels) {
        const key = cacheHash([bv, model, lesson.lang, native, word, sentence, String(ctx.offset)]);
        const hit = getCache(key);
        if (hit && compactWordGloss(hit)) {
          gloss = hit.trim();
          source = "preload";
          preloadedHits++;
          break preloadLoop;
        }
      }
    }

    // 2. Single-word contextual cache
    if (!gloss) {
      const ctxKey = `${tk.k}\u0000${sentence}`;
      if (contextCache.has(ctxKey)) {
        const cached = contextCache.get(ctxKey);
        if (cached) {
          gloss = cached.gloss;
          source = cached.source;
          contextHits++;
        }
      } else {
        let found = null;
        wordLoop: for (const wv of wordVersions) {
          for (const brainId of brainIds) {
            const key = cacheHash([wv, brainId, lesson.lang, tk.k, sentence]);
            const hit = getCache(key);
            if (hit) {
              const [tr] = hit.split("\u001f");
              if (tr && compactWordGloss(tr)) {
                found = { gloss: tr.trim(), source: "context" };
                break wordLoop;
              }
            }
          }
        }
        contextCache.set(ctxKey, found);
        if (found) {
          gloss = found.gloss;
          source = found.source;
          contextHits++;
        }
      }
    }

    // 3. Mandarin contextual reading (pinyin) or fallback meaning from unified Tutor cache
    if (lesson.lang === "zh" || !gloss) {
      outer: for (const tv of tutorVersions) {
        for (const brainId of brainIds) {
          for (const level of levels) {
            const base = cacheHash(["tutor-v5", brainId, lesson.lang, native, level, word, sentence]);
            const tutorKey = cacheHash([tv, base, String(ctx.offset)]);
            const raw = getCache(tutorKey);
            if (raw) {
              try {
                const parsed = JSON.parse(raw);
                if (typeof parsed.reading === "string" && parsed.reading.trim()) {
                  reading = parsed.reading.trim();
                  readingHits++;
                }
                if (!gloss && typeof parsed.meaning === "string" && compactWordGloss(parsed.meaning)) {
                  gloss = parsed.meaning.trim();
                  source = "tutor";
                }
              } catch {
                // ignore malformed entry
              }
              break outer;
            }
          }
        }
      }
    }

    if (gloss || reading) {
      const entry = { g: gloss };
      if (reading) entry.r = reading;
      if (source) entry.src = source;
      glosses[tk.s] = entry;
    }
  }

  return {
    glosses,
    stats: {
      tokens: tokens.length,
      words: tokens.filter((tk) => tk.w).length,
      preloadedHits,
      contextHits,
      readingHits,
      totalGlosses: Object.keys(glosses).length,
    },
  };
}

/**
 * Export selected lesson(s), matching vocabulary terms, and inline pins read-only from the desktop database.
 */
export function exportFromMilahDb(dbPath, options = {}) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const settings = readSettingsMap(db);
    let rows = [];

    if (options.lesson) {
      const byId = Number(options.lesson);
      if (Number.isInteger(byId) && String(byId) === String(options.lesson)) {
        rows = db.prepare("SELECT * FROM lessons WHERE id = ?").all(byId);
      } else {
        rows = db.prepare("SELECT * FROM lessons WHERE uid = ?").all(String(options.lesson));
      }
    } else if (options.book) {
      const limit = Number(options.limit || 200);
      rows = db
        .prepare("SELECT * FROM lessons WHERE collection = ? ORDER BY id ASC LIMIT ?")
        .all(String(options.book), limit);
    } else {
      // Default PoC selection: single most recently opened lesson
      const limit = Number(options.limit || 1);
      rows = db
        .prepare("SELECT * FROM lessons WHERE opened_at IS NOT NULL ORDER BY opened_at DESC LIMIT ?")
        .all(limit);
      if (!rows.length) {
        rows = db.prepare("SELECT * FROM lessons ORDER BY created_at DESC LIMIT ?").all(limit);
      }
    }

    if (!rows.length) {
      throw new Error("No matching lessons found in Milah database.");
    }

    const exportedLessons = [];
    const wordKeysByLang = new Map();
    const inlinePins = [];
    const summaryStats = [];

    for (const row of rows) {
      const uid = row.uid || `local-${row.id}`;
      const tokens = tokenizeText(row.text || "", row.lang);
      const { glosses, stats } = resolveLessonGlosses(db, row, tokens, settings);

      if (!wordKeysByLang.has(row.lang)) wordKeysByLang.set(row.lang, new Set());
      const langSet = wordKeysByLang.get(row.lang);
      for (const tk of tokens) {
        if (tk.w && tk.k) langSet.add(tk.k);
      }

      // Extract existing inline translation pins from settings (`lesson_inline_translations_<id>`)
      const pinRaw = settings[`lesson_inline_translations_${row.id}`];
      if (pinRaw) {
        try {
          const parsed = JSON.parse(pinRaw);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            for (const [tokenS, pin] of Object.entries(parsed)) {
              const s = Number(tokenS);
              if (Number.isInteger(s) && s >= 0 && typeof pin?.word === "string" && typeof pin?.translation === "string") {
                inlinePins.push({
                  lesson_uid: uid,
                  token_s: s,
                  word: pin.word,
                  translation: pin.translation,
                  updated_at: Number(pin.pinnedAt || row.opened_at || row.created_at || Date.now()),
                  deleted: 0,
                });
              }
            }
          }
        } catch {
          // ignore unparseable pins
        }
      }

      const coverData = encodeCoverData(row.cover_path);
      const openedAt = Number(row.opened_at || 0);
      // Compact deterministic token encoding: UTF-16 lengths preserve exact Mac boundaries
      // (including Mandarin segmentation and elisions) at ~24x smaller D1/IndexedDB size.
      const packedTokens = JSON.stringify({ v: 2, lens: tokens.map((tk) => tk.e - tk.s) });
      exportedLessons.push({
        uid,
        lang: row.lang,
        title: row.title,
        collection: row.collection || "",
        kind: row.kind || "text",
        text: row.text || "",
        tokens_json: packedTokens,
        glosses,
        timings: typeof row.timings === "string" && row.timings.trim() ? row.timings : null,
        duration: Number(row.duration || 0),
        has_audio: Boolean(row.media_path && /\.(m4a|mp3|wav|aac|flac)$/i.test(String(row.media_path))),
        cover_data: coverData,
        word_count: Number(row.word_count || stats.words),
        page: Number(row.page || 0),
        anchor: Number(row.anchor || 0),
        completed: Boolean(row.completed),
        opened_at: openedAt,
        progress_updated_at: openedAt,
        content_updated_at: Number(row.created_at || Date.now()),
      });

      summaryStats.push({
        id: row.id,
        uid,
        lang: row.lang,
        title: row.title,
        collection: row.collection || "",
        ...stats,
        coverBytes: coverData ? coverData.length : 0,
      });
    }

    // Export matching vocabulary terms for the words present in exported lesson(s)
    const exportedTerms = [];
    const termStmt = db.prepare(
      "SELECT lang, term, status, translation, note, lemma, context, updated_at FROM terms WHERE lang = ? AND term = ?",
    );
    for (const [lang, keys] of wordKeysByLang.entries()) {
      for (const term of keys) {
        const hit = termStmt.get(lang, term);
        if (hit) {
          exportedTerms.push({
            lang: hit.lang,
            term: hit.term,
            status: Number(hit.status),
            translation: hit.translation || "",
            note: hit.note || "",
            lemma: hit.lemma || "",
            context: hit.context || "",
            updated_at: Number(hit.updated_at || 0),
            deleted: 0,
          });
        }
      }
    }

    return {
      lessons: exportedLessons,
      terms: exportedTerms,
      inline_pins: inlinePins,
      stats: summaryStats,
    };
  } finally {
    db.close();
  }
}

/**
 * Safely apply record-level delta changes pulled from Cloudflare D1 into local Mac Milah SQLite.
 * Only touches:
 * - lessons(page, anchor, completed, opened_at) matched by uid (latest timestamp wins)
 * - terms + tombstones matched by (lang, term) (latest updated_at wins)
 * - settings(`lesson_inline_translations_<id>`) merged by token_s
 */
export function applyPulledDeltasToMilahDb(dbPath, delta, { dryRun = false } = {}) {
  const db = new DatabaseSync(dbPath, { readOnly: dryRun });
  const report = {
    lessonsUpdated: 0,
    termsUpserted: 0,
    termsDeleted: 0,
    pinsMerged: 0,
    skippedOlder: 0,
  };

  try {
    const lessonRows = Array.isArray(delta?.lessons) ? delta.lessons : [];
    const termRows = Array.isArray(delta?.terms) ? delta.terms : [];
    const pinRows = Array.isArray(delta?.inline_pins) ? delta.inline_pins : [];

    const findLesson = db.prepare("SELECT id, opened_at, page, anchor, completed FROM lessons WHERE uid = ?");
    const updateLesson = dryRun
      ? null
      : db.prepare("UPDATE lessons SET page = ?, anchor = ?, completed = ?, opened_at = ? WHERE id = ?");

    const findTerm = db.prepare(
      "SELECT status, translation, note, lemma, context, updated_at FROM terms WHERE lang = ? AND term = ?",
    );
    const upsertTermStmt = dryRun
      ? null
      : db.prepare(
          `INSERT INTO terms (lang, term, status, translation, note, lemma, context, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(lang, term) DO UPDATE SET
             status = excluded.status,
             translation = CASE WHEN excluded.translation <> '' THEN excluded.translation ELSE terms.translation END,
             note = CASE WHEN excluded.note <> '' THEN excluded.note ELSE terms.note END,
             lemma = CASE WHEN excluded.lemma <> '' THEN excluded.lemma ELSE terms.lemma END,
             context = CASE WHEN excluded.context <> '' THEN excluded.context ELSE terms.context END,
             updated_at = excluded.updated_at`,
        );
    const deleteTermStmt = dryRun ? null : db.prepare("DELETE FROM terms WHERE lang = ? AND term = ?");
    const upsertTombstone = dryRun
      ? null
      : db.prepare(
          `INSERT INTO tombstones (kind, key, at) VALUES ('term', ?, ?)
           ON CONFLICT(kind, key) DO UPDATE SET at = MAX(tombstones.at, excluded.at)`,
        );
    const deleteTombstone = dryRun ? null : db.prepare("DELETE FROM tombstones WHERE kind = 'term' AND key = ?");

    const getSetting = db.prepare("SELECT value FROM settings WHERE key = ?");
    const putSetting = dryRun
      ? null
      : db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");

    if (!dryRun) db.exec("BEGIN IMMEDIATE");
    try {
      for (const l of lessonRows) {
        const local = findLesson.get(l.uid);
        if (!local) continue;
        const incomingTs = Number(l.progress_updated_at || l.opened_at || 0);
        const localTs = Number(local.opened_at || 0);
        if (incomingTs <= localTs) {
          report.skippedOlder++;
          continue;
        }
        if (!dryRun) {
          updateLesson.run(
            Number(l.page || 0),
            Number(l.anchor || 0),
            l.completed ? 1 : 0,
            incomingTs,
            local.id,
          );
        }
        report.lessonsUpdated++;
      }

      for (const item of termRows) {
        const existing = findTerm.get(item.lang, item.term);
        const incomingTs = Number(item.updated_at || 0);
        const existingTs = Number(existing?.updated_at || 0);
        if (existing && incomingTs < existingTs) {
          report.skippedOlder++;
          continue;
        }
        const tombKey = `${item.lang}:${item.term}`;
        if (item.deleted || Number(item.status) === 0) {
          if (existing) {
            if (!dryRun) {
              deleteTermStmt.run(item.lang, item.term);
              upsertTombstone.run(tombKey, incomingTs || Math.floor(Date.now() / 1000));
            }
            report.termsDeleted++;
          }
          continue;
        }
        if (!dryRun) {
          upsertTermStmt.run(
            item.lang,
            item.term,
            Number(item.status),
            item.translation || "",
            item.note || "",
            item.lemma || "",
            item.context || "",
            incomingTs || Math.floor(Date.now() / 1000),
            incomingTs || Math.floor(Date.now() / 1000),
          );
          deleteTombstone.run(tombKey);
        }
        report.termsUpserted++;
      }

      // Group inline pins by lesson_uid
      const pinsByUid = new Map();
      for (const pin of pinRows) {
        if (!pinsByUid.has(pin.lesson_uid)) pinsByUid.set(pin.lesson_uid, []);
        pinsByUid.get(pin.lesson_uid).push(pin);
      }

      for (const [uid, pins] of pinsByUid.entries()) {
        const local = findLesson.get(uid);
        if (!local) continue;
        const settingKey = `lesson_inline_translations_${local.id}`;
        let current = {};
        try {
          const raw = getSetting.get(settingKey)?.value;
          if (raw) current = JSON.parse(raw);
        } catch {
          current = {};
        }
        let changed = false;
        for (const pin of pins) {
          const key = String(pin.token_s);
          const existingPin = current[key];
          const existingTs = Number(existingPin?.pinnedAt || 0);
          const incomingTs = Number(pin.updated_at || 0);
          if (existingPin && incomingTs < existingTs) continue;
          if (pin.deleted) {
            if (key in current) {
              delete current[key];
              changed = true;
              report.pinsMerged++;
            }
          } else {
            current[key] = { word: pin.word, translation: pin.translation, pinnedAt: incomingTs };
            changed = true;
            report.pinsMerged++;
          }
        }
        if (changed && !dryRun) {
          putSetting.run(settingKey, JSON.stringify(current));
        }
      }

      if (!dryRun) db.exec("COMMIT");
    } catch (err) {
      if (!dryRun) db.exec("ROLLBACK");
      throw err;
    }

    return report;
  } finally {
    db.close();
  }
}

async function apiFetch(baseUrl, token, route, init = {}) {
  const url = `${baseUrl.replace(/\/+$/, "")}${route}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${route}: ${json?.error || text}`);
  }
  return json;
}

export async function pushBundleToSync(baseUrl, token, bundle) {
  let latestRev = 0;
  // Push lessons one by one so Worker request payloads stay compact
  for (const lesson of bundle.lessons) {
    const res = await apiFetch(baseUrl, token, "/api/sync/push", {
      method: "POST",
      body: JSON.stringify({ lessons: [lesson] }),
    });
    latestRev = Math.max(latestRev, Number(res.rev || 0));
  }
  // Push terms in batches of 400
  for (let i = 0; i < bundle.terms.length; i += 400) {
    const chunk = bundle.terms.slice(i, i + 400);
    const res = await apiFetch(baseUrl, token, "/api/sync/push", {
      method: "POST",
      body: JSON.stringify({ terms: chunk }),
    });
    latestRev = Math.max(latestRev, Number(res.rev || 0));
  }
  // Push inline pins in batches of 400
  for (let i = 0; i < bundle.inline_pins.length; i += 400) {
    const chunk = bundle.inline_pins.slice(i, i + 400);
    const res = await apiFetch(baseUrl, token, "/api/sync/push", {
      method: "POST",
      body: JSON.stringify({ inline_pins: chunk }),
    });
    latestRev = Math.max(latestRev, Number(res.rev || 0));
  }
  return { rev: latestRev };
}

function parseArgs(argv) {
  const [cmd = "help", ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = rest[i + 1];
      if (!next || next.startsWith("--")) {
        opts[key] = true;
      } else {
        opts[key] = next;
        i++;
      }
    }
  }
  return { cmd, opts };
}

function readState(statePath) {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return { sinceRev: 0 };
  }
}

function writeState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  const dbPath = opts.db || process.env.MILAH_DB_PATH || DEFAULT_MILAH_DB;
  const url = opts.url || process.env.MILAH_SYNC_URL || "";
  const token = opts.token || process.env.MILAH_SYNC_TOKEN || "";
  const statePath = opts.state || path.join(os.homedir(), ".config", "milah-mobile-sync", "state.json");

  if (cmd === "help" || opts.help) {
    console.log(`Usage:
  node scripts/mobile-sync.mjs export [--recent | --lesson <id|uid> | --book "<name>"] [--limit N] [--db <path>] [--out <file.json>]
  node scripts/mobile-sync.mjs push   [--recent | --lesson <id|uid> | --book "<name>"] [--limit N] --url <url> --token <token>
  node scripts/mobile-sync.mjs pull   [--dry-run] [--db <path>] --url <url> --token <token>
  node scripts/mobile-sync.mjs sync   [--recent | --lesson <id|uid> | --book "<name>"] --url <url> --token <token>`);
    return;
  }

  if (cmd === "export") {
    const bundle = exportFromMilahDb(dbPath, opts);
    if (opts.out) {
      fs.writeFileSync(opts.out, JSON.stringify(bundle, null, 2));
    }
    const payloadBytes = Buffer.byteLength(JSON.stringify(bundle), "utf8");
    console.log(JSON.stringify({
      lessons: bundle.lessons.length,
      terms: bundle.terms.length,
      inline_pins: bundle.inline_pins.length,
      payloadKB: Math.round(payloadBytes / 1024),
      details: bundle.stats,
    }, null, 2));
    return;
  }

  if (!url || !token) {
    console.error("Missing --url / MILAH_SYNC_URL or --token / MILAH_SYNC_TOKEN.");
    process.exit(1);
  }

  if (cmd === "pull" || cmd === "sync") {
    const state = readState(statePath);
    const sinceRev = opts.since !== undefined ? Number(opts.since) : Number(state.sinceRev || 0);
    const delta = await apiFetch(url, token, `/api/sync/pull?since_rev=${sinceRev}`);
    const report = applyPulledDeltasToMilahDb(dbPath, delta, { dryRun: Boolean(opts["dry-run"]) });
    if (!opts["dry-run"]) {
      writeState(statePath, { ...state, sinceRev: Number(delta.rev || sinceRev), lastPullAt: Date.now() });
    }
    console.log("Pull report:", JSON.stringify({ fromRev: sinceRev, toRev: delta.rev, dryRun: Boolean(opts["dry-run"]), ...report }));
  }

  if (cmd === "push" || cmd === "sync") {
    const bundle = exportFromMilahDb(dbPath, opts);
    const pushed = await pushBundleToSync(url, token, bundle);
    const state = readState(statePath);
    writeState(statePath, { ...state, sinceRev: Math.max(Number(state.sinceRev || 0), pushed.rev), lastPushAt: Date.now() });
    console.log("Push report:", JSON.stringify({
      rev: pushed.rev,
      lessons: bundle.lessons.length,
      terms: bundle.terms.length,
      inline_pins: bundle.inline_pins.length,
      details: bundle.stats,
    }, null, 2));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

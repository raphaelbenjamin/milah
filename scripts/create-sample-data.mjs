#!/usr/bin/env node
/**
 * Generates deterministic synthetic sample data for Milah development and testing:
 * 1. Browser preview seed JSON (`milah-mock-db` shape)
 * 2. Umbra/Milah FORMAT=1 compatible backup directory (`Milah/Sample MacBook (...)/Progression.lumen`, `Infos.json`, `Médias/`)
 *
 * Usage:
 *   node scripts/create-sample-data.mjs [--mock-out <path>] [--backup-out <dir>] [--with-missing-media]
 */
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { deflateSync, gzipSync } from "node:zlib";

function arg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const mockOut = arg("--mock-out", "/tmp/milah-sample-profile/milah-mock-db.json");
const backupOut = arg("--backup-out", "/tmp/milah-sample-backup");
const withMissingMedia = process.argv.includes("--with-missing-media");

// ---------- minimal PNG generator (valid RGB PNG via Node zlib) ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

function makeCoverPng(width, height, topRgb, bottomRgb, accentRgb) {
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter none
    const ty = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const tx = x / Math.max(1, width - 1);
      const dx = tx - 0.5;
      const dy = ty - 0.42;
      const dist = Math.hypot(dx, dy);
      const glow = Math.max(0, 1 - dist * 2.7);
      const band = Math.abs(ty - 0.78) < 0.015 ? 0.35 : 0;
      const mix = Math.min(1, glow * 0.75 + band);
      const r = Math.round((topRgb[0] * (1 - ty) + bottomRgb[0] * ty) * (1 - mix) + accentRgb[0] * mix);
      const g = Math.round((topRgb[1] * (1 - ty) + bottomRgb[1] * ty) * (1 - mix) + accentRgb[1] * mix);
      const b = Math.round((topRgb[2] * (1 - ty) + bottomRgb[2] * ty) * (1 - mix) + accentRgb[2] * mix);
      const px = rowStart + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function pngDataUrl(buf) {
  return `data:image/png;base64,${buf.toString("base64")}`;
}

// ---------- deterministic synthetic fixtures ----------

const nowSec = 1796070000; // fixed deterministic timestamp (2026-11-30)
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const covers = {
  book: {
    file: "sample-book-cover.png",
    bytes: makeCoverPng(180, 270, [24, 42, 68], [15, 23, 42], [238, 178, 92]),
  },
  podcast: {
    file: "sample-podcast-cover.png",
    bytes: makeCoverPng(200, 200, [52, 34, 62], [24, 18, 34], [244, 152, 114]),
  },
  hebrew: {
    file: "sample-hebrew-cover.png",
    bytes: makeCoverPng(180, 270, [30, 56, 72], [17, 30, 42], [246, 200, 110]),
  },
};

const hebrewText1 =
  "📖 שָׁלוֹם־עוֹלָם! Today: 42.\n" +
  "שלום עולם. הַסֵּפֶר הַזֶּה פָּתוּחַ עַל הַשֻּׁלְחָן, וְהַקָּפֶה הַחַם כְּבָר מוּכָן. " +
  "אֲנִי קוֹרֵא בְּכָל בֹּקֶר עַמּוּד אֶחָד אוֹ שְׁנַיִם בְּשֶׁקֶט, וְכוֹתֵב מִלִּים חֲדָשׁוֹת בַּמַּחְבֶּרֶת.\n\n" +
  "כַּאֲשֶׁר אַתָּה שׁוֹמֵעַ אֶת הַקּוֹל וְרוֹאֶה אֶת הַמִּלָּה בְּאוֹתוֹ רֶגַע, הַקְּרִיאָה הוֹפֶכֶת לְהַרְבֵּה יוֹתֵר טִבְעִית.";

const hebrewText2 =
  "בֹּקֶר טוֹב מִתֵּל אָבִיב. הַיּוֹם אֲנַחְנוּ מְדַבְּרִים עַל הֶרְגְּלֵי קְרִיאָה יוֹמִיִּים וְעַל הַדֶּרֶךְ לִלְמֹד מִלִּים חֲדָשׁוֹת בְּאֶמְצָעוּת סִפּוּרִים קְצָרִים.";

const chineseText =
  "清晨的街角很安静。我的丈夫每天早上都会去楼下的面包店买热茶和面包。\n\n" +
  "老板笑着问他今天想读哪本书，他总是先翻开桌上那本旧笔记，再慢慢听一段故事。";

const frenchBookChapters = [
  {
    title: "Chapitre 1 · La lanterne du cap",
    text: "Chaque matin, Clara montait les marches étroites du vieux phare. De là-haut, la mer semblait calme et infinie, et les bateaux glissaient lentement vers le port.",
  },
  {
    title: "Chapitre 2 · La lettre oubliée",
    text: "Dans une boîte de fer, elle découvrit un carnet couvert de notes anciennes. Chaque page racontait un voyage différent à travers les îles du nord.",
  },
  {
    title: "Chapitre 3 · Le retour au port",
    text: "Le soir venu, le vent tomba et la lumière dorée éclaira les quais. Clara referma le carnet en souriant, prête pour le lendemain.",
  },
];

const frenchPodcastText =
  "Bienvenue dans les carnets du matin. Aujourd'hui nous parlons de lecture quotidienne, de patience, et du plaisir simple d'écouter une histoire en marchant.";

const frenchArticleText =
  "Lire dix minutes chaque matin change doucement notre rapport à une langue étrangère. Les mots familiers reviennent sans effort, et les phrases s'éclairent d'elles-mêmes.";

const lessons = [
  {
    id: 1,
    lang: "he",
    title: "שלום עולם · Morning Reading",
    collection: "Everyday Hebrew",
    kind: "text",
    source: "",
    text: hebrewText1,
    media_path: null,
    timings: null,
    video_path: null,
    hue: 215,
    word_count: 37,
    page: 0,
    completed: false,
    position: 0,
    anchor: 0,
    duration: 0,
    cover_file: covers.hebrew.file,
    timing_v: 0,
    created_at: nowSec - 7200,
    opened_at: nowSec - 1200,
  },
  {
    id: 2,
    lang: "he",
    title: "בֹּקֶר בְּתֵל אָבִיב · Café Podcast",
    collection: "Café Podcast",
    kind: "audio",
    source: "https://example.invalid/hebrew-cafe.rss",
    text: hebrewText2,
    media_path: withMissingMedia ? "missing-sample-audio.m4a" : null,
    timings: null,
    video_path: null,
    hue: 28,
    word_count: 20,
    page: 0,
    completed: false,
    position: 14,
    anchor: 0,
    duration: 75,
    cover_file: covers.podcast.file,
    timing_v: 0,
    created_at: nowSec - 86400,
    opened_at: nowSec - 43200,
  },
  {
    id: 3,
    lang: "zh",
    title: "清晨的街角 · Morning Street Corner",
    collection: "Mandarin Stories",
    kind: "text",
    source: "",
    text: chineseText,
    media_path: null,
    timings: null,
    video_path: null,
    hue: 158,
    word_count: 42,
    page: 0,
    completed: false,
    position: 0,
    anchor: 0,
    duration: 0,
    cover_file: null,
    timing_v: 0,
    created_at: nowSec - 36000,
    opened_at: nowSec - 18000,
  },
  ...frenchBookChapters.map((ch, idx) => ({
    id: 4 + idx,
    lang: "fr",
    title: ch.title,
    collection: "Le Phare du Nord",
    kind: "book",
    source: "synthetic://le-phare-du-nord.epub",
    text: ch.text,
    media_path: null,
    timings: null,
    video_path: null,
    hue: 210,
    word_count: ch.text.split(/\s+/).length,
    page: idx === 0 ? 1 : 0,
    completed: idx === 0,
    position: 0,
    anchor: 0,
    duration: 0,
    cover_file: covers.book.file,
    timing_v: 0,
    created_at: nowSec - 172800 + idx,
    opened_at: idx === 1 ? nowSec - 600 : idx === 0 ? nowSec - 3600 : null,
  })),
  {
    id: 7,
    lang: "fr",
    title: "Épisode 12 · Les carnets du matin",
    collection: "Carnets Radio",
    kind: "audio",
    source: "https://example.invalid/carnets-12.mp3",
    text: frenchPodcastText,
    media_path: null,
    timings: null,
    video_path: null,
    hue: 332,
    word_count: 23,
    page: 0,
    completed: false,
    position: 84,
    anchor: 0,
    duration: 312,
    cover_file: covers.podcast.file,
    timing_v: 0,
    created_at: nowSec - 90000,
    opened_at: nowSec - 3200,
  },
  {
    id: 8,
    lang: "fr",
    title: "Lire un peu chaque matin",
    collection: "Articles choisis",
    kind: "web",
    source: "https://example.invalid/lire-chaque-matin",
    text: frenchArticleText,
    media_path: null,
    timings: null,
    video_path: null,
    hue: 192,
    word_count: 25,
    page: 0,
    completed: true,
    position: 0,
    anchor: 0,
    duration: 0,
    cover_file: null,
    timing_v: 0,
    created_at: nowSec - 260000,
    opened_at: nowSec - 180000,
  },
];

const termsList = [
  // Hebrew
  { lang: "he", term: "שלום", status: 4, translation: "peace, hello", note: "Common greeting", lemma: "שלום", context: "שָׁלוֹם־עוֹלָם!" },
  { lang: "he", term: "עולם", status: 2, translation: "world", note: "", lemma: "עולם", context: "שלום עולם." },
  { lang: "he", term: "שלום עולם", status: 1, translation: "hello world", note: "Greeting phrase", lemma: "", context: "שלום עולם." },
  { lang: "he", term: "הספר", status: 1, translation: "the book", note: "ה־ + ספר", lemma: "ספר", context: "הַסֵּפֶר הַזֶּה פָּתוּחַ עַל הַשֻּׁלְחָן" },
  { lang: "he", term: "השולחן", status: 3, translation: "the table", note: "", lemma: "שולחן", context: "עַל הַשֻּׁלְחָן" },
  { lang: "he", term: "קורא", status: 4, translation: "reading", note: "", lemma: "קרא", context: "אֲנִי קוֹרֵא בְּכָל בֹּקֶר" },
  { lang: "he", term: "בכל", status: 4, translation: "in every", note: "", lemma: "כל", context: "בְּכָל בֹּקֶר" },
  { lang: "he", term: "42", status: 5, translation: "", note: "", lemma: "", context: "Today: 42." },
  // Chinese
  { lang: "zh", term: "清晨", status: 2, translation: "early morning", note: "qīngchén", lemma: "清晨", context: "清晨的街角很安静。" },
  { lang: "zh", term: "丈夫", status: 1, translation: "husband", note: "zhàngfu", lemma: "丈夫", context: "我的丈夫每天早上都会去楼下的面包店买热茶和面包。" },
  { lang: "zh", term: "安静", status: 4, translation: "quiet", note: "ānjìng", lemma: "安静", context: "清晨的街角很安静。" },
  { lang: "zh", term: "面包", status: 3, translation: "bread", note: "miànbāo", lemma: "面包", context: "买热茶和面包。" },
  // French
  { lang: "fr", term: "phare", status: 2, translation: "lighthouse", note: "masculine noun", lemma: "phare", context: "du vieux phare." },
  { lang: "fr", term: "marches", status: 1, translation: "steps, stairs", note: "", lemma: "marche", context: "montait les marches étroites" },
  { lang: "fr", term: "étroites", status: 3, translation: "narrow", note: "", lemma: "étroit", context: "les marches étroites" },
  { lang: "fr", term: "carnet", status: 2, translation: "notebook", note: "", lemma: "carnet", context: "elle découvrit un carnet" },
  { lang: "fr", term: "matin", status: 4, translation: "morning", note: "", lemma: "matin", context: "Chaque matin, Clara montait" },
  { lang: "fr", term: "lumière", status: 4, translation: "light", note: "", lemma: "lumière", context: "la lumière dorée éclaira les quais." },
];

const trainingDeckHe = {
  "עולם": { definition: "world, eternity", example: "הַסִּפּוּר הַזֶּה מֻכָּר בְּכָל הָעוֹלָם.", note: "Often used in שלום עולם.", difficulty: "beginner" },
  "הספר": { definition: "the book", example: "הַסֵּפֶר הַזֶּה פָּתוּחַ עַל הַשֻּׁלְחָן.", note: "Definite prefix הַ־ + סֵפֶר.", difficulty: "beginner" },
  "השולחן": { definition: "the table", example: "הַקָּפֶה כְּבָר מוּכָן עַל הַשֻּׁלְחָן.", note: "", difficulty: "beginner" },
  "שלום עולם": { definition: "hello world", example: "שָׁלוֹם עוֹלָם!", note: "Classic greeting phrase.", difficulty: "misc" },
};

const trainingDeckFr = {
  "phare": { definition: "lighthouse", example: "La lumière du phare guide les navires.", note: "Masculine noun.", difficulty: "beginner" },
  "marches": { definition: "steps, stairs", example: "Elle monte les marches lentement.", note: "Plural of marche.", difficulty: "beginner" },
  "carnet": { definition: "notebook", example: "Il écrit ses mots nouveaux dans un carnet.", note: "", difficulty: "intermediate" },
  "étroites": { definition: "narrow (feminine plural)", example: "Les rues étroites du vieux port.", note: "From étroit.", difficulty: "intermediate" },
};

const settings = {
  ui_lang: "en",
  theme: "light",
  lang: "fr",
  langs: "fr,he,zh",
  onboarded: "1",
  tour_done: "1",
  guide_seen: "1",
  seen_version: "2.0.60",
  library_view: "large",
  library_sort: "date:desc",
  daily_goal: "15",
  user_name: "Maya",
  user_avatar: "sun:210:3",
  user_why: "Reading short stories and podcasts every morning",
  training_deck_he: JSON.stringify(trainingDeckHe),
  training_deck_fr: JSON.stringify(trainingDeckFr),
};

const activityRows = [];
for (let offset = 14; offset >= 0; offset--) {
  const d = new Date(Date.now() - offset * 86400_000);
  const day = ymd(d);
  for (const lang of ["fr", "he", "zh"]) {
    const active = (offset + lang.charCodeAt(0)) % 3 !== 0 || offset < 5;
    if (!active) continue;
    const learn = offset === 0 ? 720 : 600 + ((offset * 137 + lang.charCodeAt(0) * 19) % 780);
    activityRows.push({
      day,
      lang,
      words_read: 180 + ((offset * 43) % 340),
      known_added: 3 + ((offset * 7) % 9),
      lingqs: 2 + ((offset * 5) % 6),
      listen_secs: Math.round(learn * 0.45),
      learn_secs: learn,
      goal_met: learn >= 900,
    });
  }
}

// ---------- 1. Write browser preview seed ----------

const coverDataUrls = {
  [covers.book.file]: pngDataUrl(covers.book.bytes),
  [covers.podcast.file]: pngDataUrl(covers.podcast.bytes),
  [covers.hebrew.file]: pngDataUrl(covers.hebrew.bytes),
};

const mockDb = {
  settings,
  lessons: lessons.map((l) => ({
    id: l.id,
    lang: l.lang,
    title: l.title,
    collection: l.collection,
    kind: l.kind,
    source: l.source,
    text: l.text,
    media_path: l.media_path,
    timings: l.timings,
    video_path: l.video_path,
    hue: l.hue,
    word_count: l.word_count,
    page: l.page,
    completed: l.completed,
    position: l.position,
    anchor: l.anchor,
    duration: l.duration,
    cover_path: l.cover_file ? coverDataUrls[l.cover_file] : null,
    timing_v: l.timing_v,
    created_at: l.created_at,
    opened_at: l.opened_at,
  })),
  terms: Object.fromEntries(
    termsList.map((tm) => [
      `${tm.lang}|${tm.term}`,
      {
        term: tm.term,
        status: tm.status,
        translation: tm.translation,
        note: tm.note,
        lemma: tm.lemma,
        context: tm.context,
        updated_at: nowSec - 1000,
      },
    ]),
  ),
  activity: Object.fromEntries(activityRows.map((a) => [`${a.day}|${a.lang}`, a])),
  nextId: lessons.length + 1,
  installed: ["qwen3.5-2b", "whisper-turbo", "supertonic-3"],
  playlists: [
    {
      id: 1,
      lang: "fr",
      name: "Le Phare du Nord",
      lessons: [4, 5, 6],
      current: 5,
      created_at: nowSec - 172800,
      kind: "book",
      looping: false,
    },
    {
      id: 2,
      lang: "fr",
      name: "Morning Audio Queue",
      lessons: [7, 8],
      current: 7,
      created_at: nowSec - 90000,
      kind: "",
      looping: true,
    },
  ],
  chats: [],
};

mkdirSync(dirname(mockOut), { recursive: true });
writeFileSync(mockOut, JSON.stringify(mockDb, null, 2));

// ---------- 2. Write FORMAT=1 Umbra/Milah backup fixture ----------

const backupRoot = join(backupOut, "Milah");
const mediaDir = join(backupRoot, "Médias");
const profileId = "milah01020304";
const deviceId = "dev0a1b2c3d4";
const folderKey = profileId.slice(0, 6) + deviceId.slice(0, 6);
const deviceDir = join(backupRoot, `Sample MacBook (${folderKey})`);

rmSync(backupRoot, { recursive: true, force: true });
mkdirSync(mediaDir, { recursive: true });
mkdirSync(deviceDir, { recursive: true });

for (const c of Object.values(covers)) {
  writeFileSync(join(mediaDir, c.file), c.bytes);
}

const rawDbPath = join(deviceDir, "raw.db");
const db = new DatabaseSync(rawDbPath);
db.exec(`
  PRAGMA journal_mode = DELETE;
  CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE lessons(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
    video_path TEXT,
    ext_id TEXT,
    position REAL NOT NULL DEFAULT 0,
    anchor INTEGER NOT NULL DEFAULT 0,
    duration REAL NOT NULL DEFAULT 0,
    cover_path TEXT,
    timing_v INTEGER NOT NULL DEFAULT 0,
    uid TEXT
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
  CREATE TABLE activity(
    day TEXT NOT NULL,
    lang TEXT NOT NULL,
    words_read INTEGER NOT NULL DEFAULT 0,
    known_added INTEGER NOT NULL DEFAULT 0,
    lingqs INTEGER NOT NULL DEFAULT 0,
    listen_secs INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(day, lang)
  );
  CREATE TABLE tcache(k TEXT PRIMARY KEY, v TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE playlists(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lang TEXT NOT NULL,
    name TEXT NOT NULL,
    current_id INTEGER,
    created_at INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT '',
    looping INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE playlist_items(
    playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY(playlist_id, lesson_id)
  );
`);

const setStmt = db.prepare("INSERT INTO settings(key, value) VALUES(?, ?)");
for (const [k, v] of Object.entries({ ...settings, profile_id: profileId })) {
  setStmt.run(k, v);
}

const lessonStmt = db.prepare(`
  INSERT INTO lessons(id, lang, title, collection, kind, source, text, media_path, timings, hue, word_count, page, completed, created_at, opened_at, video_path, position, anchor, duration, cover_path, timing_v, uid)
  VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
for (const l of lessons) {
  const uid = createHash("sha256").update(`${l.lang}:${l.title}:${l.text.slice(0, 64)}`).digest("hex").slice(0, 24);
  lessonStmt.run(
    l.id,
    l.lang,
    l.title,
    l.collection,
    l.kind,
    l.source,
    l.text,
    l.media_path ? `/Users/sample/Library/Application Support/com.raphaelbenjamin.umbra/media/${l.media_path}` : null,
    l.timings,
    l.hue,
    l.word_count,
    l.page,
    l.completed ? 1 : 0,
    l.created_at,
    l.opened_at,
    l.video_path,
    l.position,
    l.anchor,
    l.duration,
    l.cover_file ? `/Users/sample/Library/Application Support/com.raphaelbenjamin.umbra/media/${l.cover_file}` : null,
    l.timing_v,
    uid,
  );
}

const termStmt = db.prepare("INSERT INTO terms(lang, term, status, translation, note, lemma, context, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)");
for (const tm of termsList) {
  termStmt.run(tm.lang, tm.term, tm.status, tm.translation, tm.note, tm.lemma, tm.context, nowSec - 2000, nowSec - 1000);
}

const actStmt = db.prepare("INSERT INTO activity(day, lang, words_read, known_added, lingqs, listen_secs) VALUES(?, ?, ?, ?, ?, ?)");
for (const a of activityRows) {
  actStmt.run(a.day, a.lang, a.words_read, a.known_added, a.lingqs, a.listen_secs);
}

const plStmt = db.prepare("INSERT INTO playlists(id, lang, name, current_id, created_at, kind, looping) VALUES(?, ?, ?, ?, ?, ?, ?)");
const pliStmt = db.prepare("INSERT INTO playlist_items(playlist_id, lesson_id, position) VALUES(?, ?, ?)");
for (const pl of mockDb.playlists) {
  plStmt.run(pl.id, pl.lang, pl.name, pl.current, pl.created_at, pl.kind, pl.looping ? 1 : 0);
  pl.lessons.forEach((lid, idx) => pliStmt.run(pl.id, lid, idx));
}
db.close();

import { readFileSync } from "node:fs";
const gz = gzipSync(readFileSync(rawDbPath), { level: 6 });
const snapshotPath = join(deviceDir, "Progression.lumen");
writeFileSync(snapshotPath, gz);
rmSync(rawDbPath);

const mediaNames = Object.values(covers).map((c) => c.file).sort();
const mediaSize = Object.values(covers).reduce((acc, c) => acc + c.bytes.length, 0);
const manifest = {
  format: 1,
  app_version: "2.0.60",
  profile: profileId,
  device: deviceId,
  device_name: "Sample MacBook",
  saved_at: nowSec,
  size: statSync(snapshotPath).size,
  counts: {
    known: termsList.filter((t) => t.status === 4 && !t.term.includes(" ")).length,
    learning: termsList.filter((t) => t.status >= 1 && t.status <= 3).length,
    phrases: termsList.filter((t) => t.term.includes(" ") && t.status !== 5).length,
    lessons: lessons.length,
    langs: ["fr", "he", "zh"],
  },
  media: mediaNames,
  media_size: mediaSize,
  name: "Maya",
  avatar: "sun:210:3",
  photo: "",
};
writeFileSync(join(deviceDir, "Infos.json"), JSON.stringify(manifest, null, 2));

console.log(JSON.stringify({ mockOut, backupRoot, deviceDir, lessons: lessons.length, terms: termsList.length, mediaNames, withMissingMedia }));

-- Milah Mobile Sync — Cloudflare D1 (SQLite) Schema
-- Record-level bidirectional sync using stable Milah IDs (lesson uid, (lang, term), (lesson_uid, token_s)).

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO sync_meta (key, value) VALUES ('rev', '0');

CREATE TABLE IF NOT EXISTS lessons (
  uid TEXT PRIMARY KEY,
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  collection TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text',
  text TEXT NOT NULL,
  tokens_json TEXT NOT NULL,
  glosses_json TEXT NOT NULL DEFAULT '{}',
  timings TEXT,
  duration REAL NOT NULL DEFAULT 0,
  has_audio INTEGER NOT NULL DEFAULT 0,
  cover_data TEXT,
  cover_key TEXT,
  preloaded_count INTEGER NOT NULL DEFAULT 0,
  word_count INTEGER NOT NULL DEFAULT 0,
  page INTEGER NOT NULL DEFAULT 0,
  anchor INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  opened_at INTEGER NOT NULL DEFAULT 0,
  progress_updated_at INTEGER NOT NULL DEFAULT 0,
  content_updated_at INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_lessons_rev ON lessons(rev);
CREATE INDEX IF NOT EXISTS idx_lessons_lang_opened ON lessons(lang, opened_at DESC);

CREATE TABLE IF NOT EXISTS terms (
  lang TEXT NOT NULL,
  term TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 0,
  translation TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  lemma TEXT NOT NULL DEFAULT '',
  context TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (lang, term)
);

CREATE INDEX IF NOT EXISTS idx_terms_rev ON terms(rev);
CREATE INDEX IF NOT EXISTS idx_terms_lang_status ON terms(lang, status);

CREATE TABLE IF NOT EXISTS inline_pins (
  lesson_uid TEXT NOT NULL,
  token_s INTEGER NOT NULL,
  word TEXT NOT NULL,
  translation TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (lesson_uid, token_s)
);

CREATE INDEX IF NOT EXISTS idx_inline_pins_rev ON inline_pins(rev);
CREATE INDEX IF NOT EXISTS idx_inline_pins_lesson ON inline_pins(lesson_uid);

CREATE TABLE IF NOT EXISTS covers (
  key TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_covers_rev ON covers(rev);

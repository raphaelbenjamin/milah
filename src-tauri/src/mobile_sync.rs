//! Automatic bidirectional synchronization between macOS Milah and the mobile PWA
//! via the user's private Cloudflare Workers + D1 endpoint.
//!
//! Safety guarantees:
//! - Credentials live strictly in `<data_dir>/mobile-sync.json` (0600 on Unix), never in SQLite
//!   or iCloud backups, and AI/ChatGPT tokens never leave the Mac.
//! - Pull applies record-level changes inside a single SQLite transaction with timestamp guards.
//! - Push snapshots local records under a brief DB lock, then performs async HTTP calls unlocked.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::Duration;

use anyhow::{anyhow, bail, Result};
use base64::Engine as _;
use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{Emitter, Manager};

use crate::backup::Synced;
use crate::db;
use crate::dict::Dicts;
use crate::state::AppState;
use crate::sync::Report;
use crate::text::{self, Token};

const CONFIG_FILE: &str = "mobile-sync.json";
const TERMS_CACHE_FILE: &str = "mobile-sync-terms.txt";
const AUTO_POLL_SECS: u64 = 15;
const QUOTA_BACKOFF_SECS: u64 = 900;
const INITIAL_DELAY_SECS: u64 = 6;
const MAX_COVER_BYTES: u64 = 300 * 1024;
const DICT_GLOSS_VERSION: u32 = 4;

#[derive(Default)]
pub struct Tracker {
    pub lock: tokio::sync::Mutex<()>,
    pub running: AtomicBool,
    pub last_sync_at: AtomicI64,
    pub backoff_until: AtomicI64,
    pub last_error: Mutex<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
struct StoredConfig {
    #[serde(default)]
    enabled: bool,
    #[serde(default)]
    url: String,
    #[serde(default)]
    token: String,
    #[serde(default)]
    since_rev: i64,
    #[serde(default)]
    last_term_push_at: i64,
    #[serde(default)]
    last_sync_at: i64,
    /// Map of lesson `uid` -> last pushed AI gloss count (preload/context/tutor, excludes dict fallback).
    #[serde(default)]
    pushed_lessons: HashMap<String, usize>,
    /// Deduplicated cover keys already uploaded to Cloudflare D1 `covers` table.
    #[serde(default)]
    pushed_covers: HashSet<String>,
    #[serde(default)]
    pushed_audio: HashMap<String, (String, u64)>,
    /// Signature of last pushed `(timings, duration, has_audio)` per lesson `uid`.
    #[serde(default)]
    pushed_timings: HashMap<String, String>,
    /// Offline dictionary gloss resolver version last pushed per lesson `uid`.
    #[serde(default)]
    pushed_dict_v: HashMap<String, u32>,
    /// Last Unix timestamp when Mac reconciled remote D1 lesson UIDs to prune deletions.
    #[serde(default)]
    last_prune_at: i64,
    /// Last pushed progress tuple per lesson `uid`: (page, anchor, completed, opened_at).
    #[serde(default)]
    pushed_progress: HashMap<String, (i64, i64, bool, i64)>,
    /// Last pushed inline pin timestamp per `"uid:token_s"`.
    #[serde(default)]
    pushed_pins: HashMap<String, i64>,
}

#[derive(Serialize, Clone, Debug)]
pub struct MobileSyncStatus {
    pub enabled: bool,
    pub url: String,
    pub has_token: bool,
    pub syncing: bool,
    pub since_rev: i64,
    pub last_sync_at: i64,
    pub last_error: String,
    pub pushed_lessons: usize,
    pub total_lessons: usize,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct MobileSyncRunReport {
    pub pulled_terms: u64,
    pub pulled_progress: u64,
    pub pulled_pins: u64,
    pub pushed_lessons: usize,
    pub pushed_terms: usize,
    pub pushed_progress: usize,
    pub pushed_pins: usize,
    pub rev: i64,
}

#[derive(Deserialize, Debug, Default)]
struct PullResponse {
    #[serde(default)]
    audio_enabled: bool,
    #[serde(default)]
    rev: i64,
    #[serde(default)]
    lessons: Vec<RemoteLessonProgress>,
    #[serde(default)]
    terms: Vec<RemoteTerm>,
    #[serde(default)]
    inline_pins: Vec<RemotePin>,
}

#[derive(Deserialize, Debug, Clone)]
struct RemoteLessonProgress {
    uid: String,
    #[serde(default)]
    page: i64,
    #[serde(default)]
    anchor: i64,
    #[serde(default)]
    completed: i64,
    #[serde(default)]
    opened_at: i64,
    #[serde(default)]
    progress_updated_at: i64,
}

#[derive(Deserialize, Serialize, Debug, Clone)]
struct RemoteTerm {
    lang: String,
    term: String,
    #[serde(default)]
    status: i64,
    #[serde(default)]
    translation: String,
    #[serde(default)]
    note: String,
    #[serde(default)]
    lemma: String,
    #[serde(default)]
    context: String,
    #[serde(default)]
    updated_at: i64,
    #[serde(default)]
    deleted: i64,
}

#[derive(Deserialize, Serialize, Debug, Clone)]
struct RemotePin {
    lesson_uid: String,
    token_s: i64,
    #[serde(default)]
    word: String,
    #[serde(default)]
    translation: String,
    #[serde(default)]
    updated_at: i64,
    #[serde(default)]
    deleted: i64,
}

#[derive(Serialize, Debug)]
struct PushLessonPayload {
    uid: String,
    lang: String,
    title: String,
    collection: String,
    kind: String,
    text: String,
    tokens_json: String,
    glosses_json: String,
    timings: Option<String>,
    duration: f64,
    has_audio: bool,
    cover_data: Option<String>,
    cover_key: Option<String>,
    preloaded_count: usize,
    word_count: i64,
    page: i64,
    anchor: i64,
    completed: bool,
    opened_at: i64,
    progress_updated_at: i64,
    content_updated_at: i64,
}

#[derive(Serialize, Debug)]
struct PushCoverPayload {
    key: String,
    data: String,
}

#[derive(Serialize, Debug)]
struct PushProgressPayload {
    lesson_uid: String,
    page: i64,
    anchor: i64,
    completed: bool,
    opened_at: i64,
    progress_updated_at: i64,
}

#[derive(Serialize, Debug)]
struct ResolvedGloss {
    g: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    r: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    src: Option<&'static str>,
}

fn config_path(data_dir: &Path) -> PathBuf {
    data_dir.join(CONFIG_FILE)
}

fn terms_cache_path(data_dir: &Path) -> PathBuf {
    data_dir.join(TERMS_CACHE_FILE)
}

fn load_pushed_terms(data_dir: &Path) -> HashSet<String> {
    let Ok(raw) = fs::read_to_string(terms_cache_path(data_dir)) else {
        return HashSet::new();
    };
    raw.lines().filter(|l| !l.is_empty()).map(str::to_string).collect()
}

fn append_pushed_terms(data_dir: &Path, keys: &[String]) {
    if keys.is_empty() {
        return;
    }
    if let Ok(mut f) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(terms_cache_path(data_dir))
    {
        use std::io::Write;
        for k in keys {
            let _ = writeln!(f, "{k}");
        }
    }
}

async fn response_error(label: &str, resp: reqwest::Response) -> anyhow::Error {
    let code = resp.status().as_u16();
    let text = resp.text().await.unwrap_or_default();
    let msg = serde_json::from_str::<Value>(&text)
        .ok()
        .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string))
        .unwrap_or(text);
    if code == 429 || msg.contains("daily row write limit") || msg.contains("exceeded D1's free tier") {
        anyhow!("D1_QUOTA: Cloudflare D1 daily write limit reached — sync will resume automatically after midnight UTC.")
    } else if msg.is_empty() {
        anyhow!("{label} (HTTP {code})")
    } else {
        anyhow!("{label} (HTTP {code}): {msg}")
    }
}

fn load_config(data_dir: &Path) -> StoredConfig {
    let path = config_path(data_dir);
    let Ok(raw) = fs::read_to_string(path) else {
        return StoredConfig::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save_config(data_dir: &Path, cfg: &StoredConfig) -> Result<()> {
    let path = config_path(data_dir);
    let tmp = data_dir.join(format!("{CONFIG_FILE}.tmp"));
    let body = serde_json::to_string_pretty(cfg)?;
    fs::write(&tmp, body)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    }
    fs::rename(&tmp, &path)?;
    Ok(())
}

fn normalize_url(raw: &str) -> Result<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let parsed = reqwest::Url::parse(trimmed).map_err(|_| anyhow!("Invalid sync URL."))?;
    let host = parsed.host_str().unwrap_or("");
    let is_https = parsed.scheme() == "https";
    let is_local = parsed.scheme() == "http" && matches!(host, "localhost" | "127.0.0.1");
    if !is_https && !is_local {
        bail!("Sync URL must use https:// (or http://127.0.0.1 for local testing).");
    }
    Ok(trimmed.to_string())
}

fn cache_hash(parts: &[&str]) -> String {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p.as_bytes());
        h.update([0u8]);
    }
    hex::encode(h.finalize())
}

fn compact_word_gloss(value: &str) -> bool {
    let gloss = value.trim();
    if gloss.is_empty() || gloss.chars().count() > 64 {
        return false;
    }
    if gloss.contains('\n') || gloss.contains('\r') || gloss.contains('\u{2028}') || gloss.contains('\u{2029}') {
        return false;
    }
    if !gloss.chars().any(|c| c.is_alphanumeric()) {
        return false;
    }
    gloss.split_whitespace().count() <= 5
}

fn encode_cover(cover_path: Option<&str>) -> Option<String> {
    let p = cover_path.filter(|s| !s.trim().is_empty())?;
    let path = Path::new(p);
    let meta = fs::metadata(path).ok()?;
    if meta.len() == 0 || meta.len() > MAX_COVER_BYTES {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "webp" => "image/webp",
        _ => "image/jpeg",
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(format!("data:{mime};base64,{b64}"))
}

fn normalize_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn utf16_slice(text: &str, start16: usize, end16: usize) -> &str {
    let mut byte_start = text.len();
    let mut byte_end = text.len();
    let mut pos16 = 0usize;
    for (byte_idx, ch) in text.char_indices() {
        if pos16 == start16 {
            byte_start = byte_idx;
        }
        if pos16 == end16 {
            byte_end = byte_idx;
            break;
        }
        pos16 += ch.len_utf16();
    }
    if byte_start > byte_end {
        ""
    } else {
        &text[byte_start..byte_end]
    }
}

fn strip_bracketed(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut paren = 0usize;
    let mut bracket = 0usize;
    for ch in s.chars() {
        match ch {
            '(' => paren += 1,
            ')' => paren = paren.saturating_sub(1),
            '[' => bracket += 1,
            ']' => bracket = bracket.saturating_sub(1),
            _ if paren == 0 && bracket == 0 => out.push(ch),
            _ => {}
        }
    }
    out
}

#[cfg(test)]
fn short_dict_gloss(raw: &str) -> Option<String> {
    short_dict_gloss_with_pos(raw, "")
}

fn short_dict_gloss_with_pos(raw: &str, pos: &str) -> Option<String> {
    let cleaned = raw.trim();
    if cleaned.is_empty() || crate::dict::is_meta_gloss(cleaned) {
        return None;
    }
    // Preserve compact intentional parenthetical markers like "(object) / you"
    let stripped_raw = if cleaned.starts_with("(object)") {
        cleaned.to_string()
    } else {
        strip_bracketed(cleaned)
    };
    let mut candidate = "";
    for part in stripped_raw.split([';', ':', ',', '—', '–']) {
        let p = part.trim().trim_end_matches(['.', ',', ';', ':', '!']).trim();
        if !p.is_empty() && !crate::dict::is_meta_gloss(p) {
            candidate = p;
            break;
        }
    }
    if candidate.is_empty() {
        return None;
    }
    // Keep the simplest primary translation instead of "small bench or seat" or "bench / seat".
    if !cleaned.starts_with("(object)") {
        for sep in [" or ", " / "] {
            if let Some((head, _)) = candidate.split_once(sep) {
                let h = head.trim();
                if !h.is_empty() && !crate::dict::is_meta_gloss(h) {
                    candidate = h;
                    break;
                }
            }
        }
    }
    let normalized = normalize_ws(candidate);
    let lower = normalized.to_ascii_lowercase();
    // Drop verbose Wiktionary leading indefinite articles ("A height" -> "height", "A trail" -> "trail")
    // while keeping natural idioms ("a little", "a bit", "a lot", "a few").
    let without_article = if matches!(lower.as_str(), "a little" | "a bit" | "a lot" | "a few") {
        lower
    } else if let Some(rest) = normalized.strip_prefix("A ").or_else(|| normalized.strip_prefix("a ")) {
        rest.trim().to_string()
    } else if let Some(rest) = normalized.strip_prefix("An ").or_else(|| normalized.strip_prefix("an ")) {
        rest.trim().to_string()
    } else {
        normalized
    };
    // Trim dangling prepositions left by Wiktionary definitions like "to innovate in".
    let without_article = if without_article.split_whitespace().count() >= 3 {
        let words: Vec<&str> = without_article.split_whitespace().collect();
        if matches!(words.last().copied(), Some("in" | "of" | "with" | "for" | "at" | "by" | "to"))
            && words[0].eq_ignore_ascii_case("to")
        {
            words[..words.len() - 1].join(" ")
        } else {
            without_article
        }
    } else {
        without_article
    };
    if without_article.is_empty() || crate::dict::is_meta_gloss(&without_article) {
        return None;
    }
    // Lowercase sentence-cased Wiktionary glosses ("To run" -> "to run", "Walking" -> "walking",
    // "Despite" -> "despite") while preserving proper nouns and "I ...".
    let pos_lower = pos.to_ascii_lowercase();
    let should_lowercase_first = pos_lower != "proper noun"
        && (without_article.starts_with("To ")
            || matches!(
                pos_lower.as_str(),
                "verb" | "adverb" | "conjunction" | "preposition" | "particle" | "determiner" | "pronoun" | "interjection"
            )
            || cleaned.ends_with('.')
            || cleaned.contains(';')
            || cleaned.contains(',')
            || cleaned.contains(':'));
    let final_str = if should_lowercase_first
        && !without_article.starts_with("I ")
        && without_article != "I"
        && !without_article.starts_with("I'")
    {
        let mut chars = without_article.chars();
        match (chars.next(), chars.clone().next()) {
            (Some(c), Some(next)) if c.is_ascii_uppercase() && next.is_ascii_lowercase() => {
                let mut s = String::with_capacity(without_article.len());
                s.push(c.to_ascii_lowercase());
                s.push_str(chars.as_str());
                s
            }
            _ => without_article,
        }
    } else {
        without_article
    };
    let max_words = if final_str.starts_with("to ")
        || final_str.starts_with("in ")
        || final_str.starts_with("on ")
        || final_str.starts_with("for ")
        || final_str.starts_with("from ")
        || final_str.starts_with("there ")
        || final_str.starts_with("we ")
    {
        3
    } else {
        2
    };
    if final_str.chars().count() <= 24 && final_str.split_whitespace().count() <= max_words && compact_word_gloss(&final_str) {
        return Some(final_str);
    }
    let short: String = final_str.split_whitespace().take(max_words).collect::<Vec<_>>().join(" ");
    let trimmed = short.trim_end_matches(['.', ',', ';', ':']).trim().to_string();
    if trimmed.chars().count() <= 24 && compact_word_gloss(&trimmed) {
        Some(trimmed)
    } else {
        None
    }
}

/// Resolve contextual AI glosses (preload > context > tutor) with offline dictionary fallback (`dict`).
/// Returns `(glosses_by_token_start, ai_gloss_count)` where `ai_gloss_count` excludes `dict` fallback
/// so Mac preloading always supersedes earlier dictionary fallbacks automatically.
fn resolve_lesson_glosses(
    tcache: &HashMap<String, String>,
    dicts: Option<&Dicts>,
    lang: &str,
    lesson_text: &str,
    tokens: &[Token],
    settings: &HashMap<String, String>,
) -> (HashMap<usize, ResolvedGloss>, usize) {
    let native = "en";
    let has_dict = dicts.map(|d| d.available(lang)).unwrap_or(false);
    if tcache.is_empty() && !has_dict {
        return (HashMap::new(), 0);
    }
    let mut dict_cache: HashMap<String, Option<(String, Option<String>)>> = HashMap::new();
    let mut ai_gloss_count = 0usize;
    let mut preload_models: Vec<String> = Vec::new();
    for cand in [
        settings.get("online_model_chatgpt_preload").map(String::as_str),
        settings.get("online_model_chatgpt").map(String::as_str),
        Some("gpt-6.2-sol"),
        Some("gpt-6.1-sol"),
    ] {
        if let Some(m) = cand.filter(|s| !s.is_empty()) {
            if !preload_models.iter().any(|x| x == m) {
                preload_models.push(m.to_string());
            }
        }
    }

    let mut brain_ids: Vec<String> = preload_models.iter().map(|m| format!("chatgpt:{m}")).collect();
    if let Some(m) = settings.get("online_model_chatgpt_explain").filter(|s| !s.is_empty()) {
        let id = format!("chatgpt:{m}");
        if !brain_ids.contains(&id) {
            brain_ids.push(id);
        }
    }
    if let Some(m) = settings.get("llm_model").filter(|s| !s.is_empty()) {
        if !brain_ids.contains(m) {
            brain_ids.push(m.clone());
        }
    }

    let mut levels: Vec<String> = Vec::new();
    for cand in [
        settings.get(&format!("level_{lang}")).map(String::as_str),
        Some("beginner to intermediate"),
        Some("A2"),
        Some("B1"),
        Some("B2"),
    ] {
        if let Some(l) = cand.filter(|s| !s.is_empty()) {
            if !levels.iter().any(|x| x == l) {
                levels.push(l.to_string());
            }
        }
    }

    let (word_version, batch_version) = crate::commands::word_cache_versions(lang, native);
    let batch_versions: Vec<&str> = if lang == "zh" { vec![batch_version, "word-preload-2"] } else { vec![batch_version] };
    let word_versions: Vec<&str> = if lang == "zh" {
        vec![word_version, if native == "en" { "w4en" } else { "w4" }]
    } else {
        vec![word_version]
    };
    let tutor_versions: Vec<&str> = if lang == "zh" {
        vec![crate::commands::tutor_unified_version(lang), "tutor-unified-v1"]
    } else {
        vec![crate::commands::tutor_unified_version(lang)]
    };
    let sentences = text::sentences(tokens);
    let mut out = HashMap::new();

    for (sent_start_idx, sent_end_idx) in sentences {
        let Some(first_tk) = tokens.get(sent_start_idx) else { continue };
        let Some(last_tk) = tokens.get(sent_end_idx.saturating_sub(1)) else { continue };
        let sent_start_16 = first_tk.s;
        let sent_end_16 = last_tk.e;
        let sentence = normalize_ws(utf16_slice(lesson_text, sent_start_16, sent_end_16));
        if sentence.is_empty() {
            continue;
        }

        for tk in &tokens[sent_start_idx..sent_end_idx] {
            if !tk.w {
                continue;
            }
            let word = tk.t.trim();
            if word.is_empty() {
                continue;
            }
            let prefix = normalize_ws(utf16_slice(lesson_text, sent_start_16, tk.s));
            // Match pagePreload.ts `selectionContext`: collapsed whitespace, trimStart before word
            let raw_prefix = utf16_slice(lesson_text, sent_start_16, tk.s);
            let mut offset_str = String::new();
            let mut in_ws = false;
            for ch in raw_prefix.chars() {
                if ch.is_whitespace() {
                    if !offset_str.is_empty() && !in_ws {
                        offset_str.push(' ');
                    }
                    in_ws = true;
                } else {
                    offset_str.push(ch);
                    in_ws = false;
                }
            }
            let offset = if offset_str.is_empty() && !prefix.is_empty() {
                prefix.encode_utf16().count()
            } else {
                offset_str.encode_utf16().count()
            };
            let offset_s = offset.to_string();

            let mut gloss = String::new();
            let mut src: Option<&'static str> = None;
            let mut reading: Option<String> = None;

            // 1. Preloaded 300-word batch cache
            'preload: for bv in &batch_versions {
                for model in &preload_models {
                    let k = cache_hash(&[bv, model, lang, native, word, &sentence, &offset_s]);
                    if let Some(v) = tcache.get(&k) {
                        if compact_word_gloss(v) {
                            gloss = v.trim().to_string();
                            src = Some("preload");
                            break 'preload;
                        }
                    }
                }
            }

            // 2. Single-word contextual cache
            if gloss.is_empty() {
                'ctx: for wv in &word_versions {
                    for brain_id in &brain_ids {
                        let k = cache_hash(&[wv, brain_id, lang, &tk.k, &sentence]);
                        if let Some(v) = tcache.get(&k) {
                            let first = v.split('\u{1f}').next().unwrap_or("");
                            if compact_word_gloss(first) {
                                gloss = first.trim().to_string();
                                src = Some("context");
                                break 'ctx;
                            }
                        }
                    }
                }
            }

            // 3. Mandarin contextual reading (pinyin) from unified Tutor cache
            if lang == "zh" {
                'tutor: for tv in &tutor_versions {
                    for brain_id in &brain_ids {
                        for level in &levels {
                            let base = cache_hash(&["tutor-v5", brain_id, lang, native, level, word, &sentence]);
                            let k = cache_hash(&[tv, &base, &offset_s]);
                            if let Some(raw) = tcache.get(&k) {
                                if let Ok(val) = serde_json::from_str::<Value>(raw) {
                                    if let Some(r) = val.get("reading").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
                                        reading = Some(r.to_string());
                                    }
                                    if gloss.is_empty() {
                                        if let Some(m) = val.get("meaning").and_then(Value::as_str).filter(|s| compact_word_gloss(s)) {
                                            gloss = m.trim().to_string();
                                            src = Some("tutor");
                                        }
                                    }
                                }
                                break 'tutor;
                            }
                        }
                    }
                }
            }

            if !gloss.is_empty() {
                ai_gloss_count += 1;
            } else if has_dict {
                // 4. Instant offline dictionary fallback (always overridden once Mac preloads GPT-6.2 Sol)
                let after = utf16_slice(lesson_text, tk.e, sent_end_16);
                let cache_key = if lang == "he" && tk.k.starts_with('ב') {
                    let next_w = text::word_keys(after, "he").into_iter().next().unwrap_or_default();
                    format!("{}:{next_w}", tk.k)
                } else {
                    tk.k.clone()
                };
                let dict_hit = dict_cache
                    .entry(cache_key)
                    .or_insert_with(|| {
                        let d = dicts?.lookup_ctx(native, lang, word, after).ok()?;
                        let g = d
                            .entries
                            .iter()
                            .find_map(|e| {
                                e.glosses
                                    .iter()
                                    .find_map(|raw| short_dict_gloss_with_pos(raw, &e.pos))
                            })?;
                        let py = d.pinyin.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
                        Some((g, py))
                    })
                    .clone();
                if let Some((g, py)) = dict_hit {
                    gloss = g;
                    src = Some("dict");
                    if reading.is_none() {
                        reading = py;
                    }
                }
            }

            if !gloss.is_empty() || reading.is_some() {
                out.insert(tk.s, ResolvedGloss { g: gloss, r: reading, src });
            }
        }
    }

    (out, ai_gloss_count)
}

/// Apply record-level deltas pulled from Cloudflare D1 into local SQLite inside one transaction.
fn apply_pull_to_db(conn: &mut Connection, pull: &PullResponse) -> Result<(Report, u64)> {
    let mut report = Report::default();
    let mut pins_merged = 0u64;

    let tx = conn.transaction()?;

    for l in &pull.lessons {
        let local: Option<(i64, i64)> = tx
            .query_row(
                "SELECT id, COALESCE(opened_at, 0) FROM lessons WHERE uid = ?1",
                [&l.uid],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((local_id, local_opened)) = local else { continue };
        let incoming_ts = l.progress_updated_at.max(l.opened_at);
        if incoming_ts <= local_opened {
            continue;
        }
        tx.execute(
            "UPDATE lessons SET page = ?1, anchor = ?2, completed = ?3, opened_at = ?4 WHERE id = ?5",
            params![l.page.max(0), l.anchor.max(0), if l.completed != 0 { 1 } else { 0 }, incoming_ts, local_id],
        )?;
        report.progress += 1;
    }

    for item in &pull.terms {
        let existing: Option<(i64, i64)> = tx
            .query_row(
                "SELECT status, updated_at FROM terms WHERE lang = ?1 AND term = ?2",
                params![&item.lang, &item.term],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let incoming_ts = item.updated_at.max(1);
        if let Some((_, existing_ts)) = existing {
            if incoming_ts < existing_ts {
                continue;
            }
        }
        let tomb_key = format!("{}:{}", item.lang, item.term);
        if item.deleted != 0 || item.status == 0 {
            if let Some((old_status, _)) = existing {
                tx.execute(
                    "DELETE FROM terms WHERE lang = ?1 AND term = ?2",
                    params![&item.lang, &item.term],
                )?;
                tx.execute(
                    "INSERT INTO tombstones(kind, key, at) VALUES ('term', ?1, ?2)
                     ON CONFLICT(kind, key) DO UPDATE SET at = MAX(tombstones.at, excluded.at)",
                    params![&tomb_key, incoming_ts],
                )?;
                report.removed += 1;
                if old_status == 4 {
                    report.known -= 1;
                }
            }
            continue;
        }

        let new_status = item.status.clamp(1, 5);
        tx.execute(
            "INSERT INTO terms(lang, term, status, translation, note, lemma, context, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
             ON CONFLICT(lang, term) DO UPDATE SET
               status = excluded.status,
               translation = CASE WHEN excluded.translation <> '' THEN excluded.translation ELSE terms.translation END,
               note = CASE WHEN excluded.note <> '' THEN excluded.note ELSE terms.note END,
               lemma = CASE WHEN excluded.lemma <> '' THEN excluded.lemma ELSE terms.lemma END,
               context = CASE WHEN excluded.context <> '' THEN excluded.context ELSE terms.context END,
               updated_at = excluded.updated_at",
            params![
                &item.lang,
                &item.term,
                new_status,
                &item.translation,
                &item.note,
                &item.lemma,
                &item.context,
                incoming_ts
            ],
        )?;
        tx.execute(
            "DELETE FROM tombstones WHERE kind = 'term' AND key = ?1",
            [&tomb_key],
        )?;

        let old_status = existing.map(|(s, _)| s).unwrap_or(0);
        if old_status != new_status || existing.is_none() {
            report.terms += 1;
            if old_status != 4 && new_status == 4 {
                report.known += 1;
            } else if old_status == 4 && new_status != 4 {
                report.known -= 1;
            }
        }
    }

    // Group inline translation pins by lesson_uid and merge into `settings`
    let mut pins_by_uid: HashMap<&str, Vec<&RemotePin>> = HashMap::new();
    for pin in &pull.inline_pins {
        pins_by_uid.entry(pin.lesson_uid.as_str()).or_default().push(pin);
    }

    for (uid, pins) in pins_by_uid {
        let local_id: Option<i64> = tx
            .query_row("SELECT id FROM lessons WHERE uid = ?1", [uid], |r| r.get(0))
            .optional()?;
        let Some(local_id) = local_id else { continue };
        let setting_key = format!("lesson_inline_translations_{local_id}");
        let raw: Option<String> = tx
            .query_row("SELECT value FROM settings WHERE key = ?1", [&setting_key], |r| r.get(0))
            .optional()?;
        let mut map: serde_json::Map<String, Value> = raw
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        let mut changed = false;
        for pin in pins {
            let key = pin.token_s.to_string();
            let existing_ts = map
                .get(&key)
                .and_then(|v| v.get("pinnedAt"))
                .and_then(Value::as_i64)
                .unwrap_or(0);
            if map.contains_key(&key) && pin.updated_at < existing_ts {
                continue;
            }
            if pin.deleted != 0 {
                if map.remove(&key).is_some() {
                    changed = true;
                    pins_merged += 1;
                }
            } else {
                map.insert(
                    key,
                    json!({
                        "word": pin.word,
                        "translation": pin.translation,
                        "pinnedAt": pin.updated_at,
                    }),
                );
                changed = true;
                pins_merged += 1;
            }
        }

        if changed {
            tx.execute(
                "INSERT INTO settings(key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![&setting_key, Value::Object(map).to_string()],
            )?;
        }
    }

    tx.commit()?;
    Ok((report, pins_merged))
}

struct PushSnapshot {
    lessons: Vec<(String, usize, String, PushLessonPayload)>,
    live_uids: HashSet<String>,
    deleted_lessons: Vec<String>,
    covers: Vec<PushCoverPayload>,
    progress: Vec<PushProgressPayload>,
    terms: Vec<RemoteTerm>,
    pins: Vec<RemotePin>,
    preloaded_lesson_ids: Vec<(i64, usize)>,
    max_term_ts: i64,
}

fn cover_key_for(lang: &str, collection: &str, uid: &str) -> String {
    let col = collection.trim();
    if col.is_empty() {
        format!("u:{uid}")
    } else {
        format!("c:{lang}:{col}")
    }
}

fn audio_meta_sig(timings: Option<&str>, has_audio: bool, duration: f64) -> String {
    let t = timings.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("");
    if t.is_empty() && !has_audio {
        return String::new();
    }
    cache_hash(&[t, if has_audio { "1" } else { "0" }, &format!("{:.1}", duration.max(0.0))])
}

fn collect_push_snapshot(
    conn: &Connection,
    dicts: Option<&Dicts>,
    cfg: &StoredConfig,
    pushed_terms: &HashSet<String>,
    max_new_lessons: usize,
) -> Result<PushSnapshot> {
    let mut settings = HashMap::new();
    {
        let mut st = conn.prepare("SELECT key, value FROM settings")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows.flatten() {
            settings.insert(row.0, row.1);
        }
    }
    let preloaded_setting_map: HashMap<i64, usize> = settings
        .get("preloaded_translation_lessons")
        .and_then(|raw| serde_json::from_str::<serde_json::Map<String, Value>>(raw).ok())
        .map(|map| {
            map.into_iter()
                .filter_map(|(k, v)| Some((k.parse::<i64>().ok()?, v.as_u64()? as usize)))
                .collect()
        })
        .unwrap_or_default();

    // Load tcache lazily only if a lesson actually needs gloss resolution (~0ms on steady-state polls)
    let mut tcache_loaded: Option<HashMap<String, String>> = None;
    let load_tcache = |slot: &mut Option<HashMap<String, String>>| -> Result<()> {
        if slot.is_none() {
            let mut map = HashMap::new();
            let mut st = conn.prepare("SELECT k, v FROM tcache")?;
            let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            for row in rows.flatten() {
                map.insert(row.0, row.1);
            }
            *slot = Some(map);
        }
        Ok(())
    };

    let mut lessons_out = Vec::new();
    let mut live_uids: HashSet<String> = HashSet::new();
    let mut covers_out = Vec::new();
    let mut seen_covers: HashSet<String> = cfg.pushed_covers.clone();
    let mut progress_out = Vec::new();
    let mut pins_out = Vec::new();
    let mut preloaded_lesson_ids = Vec::new();
    let mut lesson_words: HashMap<String, HashSet<String>> = HashMap::new();

    // Scan lessons ordered by most recently opened so active books sync to iPhone first
    let mut stmt = conn.prepare(
        "SELECT id, uid, lang, title, collection, kind, text, cover_path, word_count,
                page, anchor, completed, created_at, COALESCE(opened_at, 0),
                media_path, timings, COALESCE(duration, 0)
         FROM lessons
         WHERE uid IS NOT NULL AND uid <> ''
         ORDER BY COALESCE(opened_at, 0) DESC, created_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, String>(5)?,
            r.get::<_, String>(6)?,
            r.get::<_, Option<String>>(7)?,
            r.get::<_, i64>(8)?,
            r.get::<_, i64>(9)?,
            r.get::<_, i64>(10)?,
            r.get::<_, i64>(11)?,
            r.get::<_, i64>(12)?,
            r.get::<_, i64>(13)?,
            r.get::<_, Option<String>>(14)?,
            r.get::<_, Option<String>>(15)?,
            r.get::<_, f64>(16)?,
        ))
    })?;

    for row in rows.flatten() {
        let (id, uid, lang, title, collection, kind, text_body, cover_path, word_count, page, anchor, completed, created_at, opened_at, media_path, timings, duration) = row;
        live_uids.insert(uid.clone());
        let has_audio = media_path
            .as_deref()
            .is_some_and(|p| recording_type(Path::new(p)).is_some());
        let timings_clean = timings.filter(|s| !s.trim().is_empty());
        let audio_sig = audio_meta_sig(timings_clean.as_deref(), has_audio, duration);
        let already_pushed = cfg.pushed_lessons.get(&uid).copied();

        // Collect only new or updated inline pins (never re-write unchanged pins to D1)
        let mut collect_pins = |uid_ref: &str| {
            let key = format!("lesson_inline_translations_{id}");
            if let Some(raw) = settings.get(&key) {
                if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(raw) {
                    for (token_s_str, val) in map {
                        if let Ok(token_s) = token_s_str.parse::<i64>() {
                            let word = val.get("word").and_then(Value::as_str).unwrap_or("").to_string();
                            let tr = val.get("translation").and_then(Value::as_str).unwrap_or("").to_string();
                            if !word.is_empty() && !tr.is_empty() {
                                let ts = val.get("pinnedAt").and_then(Value::as_i64).unwrap_or(opened_at.max(created_at));
                                let pkey = format!("{uid_ref}:{token_s}");
                                if cfg.pushed_pins.get(&pkey).copied().unwrap_or(-1) >= ts {
                                    continue;
                                }
                                pins_out.push(RemotePin {
                                    lesson_uid: uid_ref.to_string(),
                                    token_s,
                                    word,
                                    translation: tr,
                                    updated_at: ts,
                                    deleted: 0,
                                });
                            }
                        }
                    }
                }
            }
        };

        if let Some(prev_glosses) = already_pushed {
            // Only push reading progress when (page, anchor, completed, opened_at) actually changed
            let prog_tuple = (page, anchor, completed != 0, opened_at);
            if (opened_at > 0 || page > 0 || anchor > 0 || completed != 0)
                && cfg.pushed_progress.get(&uid).copied() != Some(prog_tuple)
            {
                progress_out.push(PushProgressPayload {
                    lesson_uid: uid.clone(),
                    page,
                    anchor,
                    completed: completed != 0,
                    opened_at,
                    progress_updated_at: opened_at,
                });
            }
            collect_pins(&uid);

            // Check if recently opened or newly preloaded lesson received more GPT-6.2 Sol glosses,
            // if a recording/timings payload has not yet been synced, or if offline dictionary glosses upgraded.
            let needs_audio_meta = !audio_sig.is_empty() && cfg.pushed_timings.get(&uid) != Some(&audio_sig);
            let needs_dict_upgrade =
                prev_glosses < 5 && cfg.pushed_dict_v.get(&uid).copied().unwrap_or(0) < DICT_GLOSS_VERSION;
            let marked_preloaded = preloaded_setting_map.get(&id).copied().unwrap_or(0);
            let needs_gloss_check =
                opened_at > cfg.last_sync_at.saturating_sub(7200) || marked_preloaded > prev_glosses;
            if lessons_out.len() < max_new_lessons && (needs_audio_meta || needs_dict_upgrade || needs_gloss_check) {
                load_tcache(&mut tcache_loaded)?;
                let tokens = text::tokenize(&text_body, &lang);
                let (glosses, ai_count) = resolve_lesson_glosses(tcache_loaded.as_ref().unwrap(), dicts, &lang, &text_body, &tokens, &settings);
                if ai_count >= 5 {
                    preloaded_lesson_ids.push((id, ai_count));
                }
                if needs_audio_meta || needs_dict_upgrade || ai_count > prev_glosses {
                    let lens: Vec<usize> = tokens.iter().map(|tk| tk.e.saturating_sub(tk.s)).collect();
                    let tokens_json = json!({ "v": 2, "lens": lens }).to_string();
                    let glosses_json = serde_json::to_string(&glosses)?;
                    let ckey = cover_key_for(&lang, &collection, &uid);
                    let has_cover = if seen_covers.contains(&ckey) {
                        cover_path.as_deref().is_some_and(|p| !p.trim().is_empty())
                    } else if let Some(data) = encode_cover(cover_path.as_deref()) {
                        seen_covers.insert(ckey.clone());
                        covers_out.push(PushCoverPayload { key: ckey.clone(), data });
                        true
                    } else {
                        false
                    };
                    lessons_out.push((
                        uid.clone(),
                        ai_count.max(prev_glosses),
                        audio_sig,
                        PushLessonPayload {
                            uid,
                            lang,
                            title,
                            collection,
                            kind,
                            text: text_body,
                            tokens_json,
                            glosses_json,
                            timings: timings_clean,
                            duration: duration.max(0.0),
                            has_audio,
                            cover_data: None,
                            cover_key: has_cover.then_some(ckey),
                            preloaded_count: ai_count,
                            word_count,
                            page,
                            anchor,
                            completed: completed != 0,
                            opened_at,
                            progress_updated_at: opened_at,
                            content_updated_at: db::now(),
                        },
                    ));
                }
            }
            continue;
        }

        if lessons_out.len() >= max_new_lessons {
            continue;
        }

        load_tcache(&mut tcache_loaded)?;
        let tokens = text::tokenize(&text_body, &lang);
        let (glosses, ai_count) = resolve_lesson_glosses(tcache_loaded.as_ref().unwrap(), dicts, &lang, &text_body, &tokens, &settings);
        if ai_count >= 5 {
            preloaded_lesson_ids.push((id, ai_count));
        }
        let entry = lesson_words.entry(lang.clone()).or_default();
        for tk in &tokens {
            if tk.w && !tk.k.is_empty() {
                entry.insert(tk.k.clone());
            }
        }
        collect_pins(&uid);

        let lens: Vec<usize> = tokens.iter().map(|tk| tk.e.saturating_sub(tk.s)).collect();
        let tokens_json = json!({ "v": 2, "lens": lens }).to_string();
        let glosses_json = serde_json::to_string(&glosses)?;
        let ckey = cover_key_for(&lang, &collection, &uid);
        let has_cover = if seen_covers.contains(&ckey) {
            cover_path.as_deref().is_some_and(|p| !p.trim().is_empty())
        } else if let Some(data) = encode_cover(cover_path.as_deref()) {
            seen_covers.insert(ckey.clone());
            covers_out.push(PushCoverPayload { key: ckey.clone(), data });
            true
        } else {
            false
        };

        lessons_out.push((
            uid.clone(),
            ai_count,
            audio_sig,
            PushLessonPayload {
                uid,
                lang,
                title,
                collection,
                kind,
                text: text_body,
                tokens_json,
                glosses_json,
                timings: timings_clean,
                duration: duration.max(0.0),
                has_audio,
                cover_data: None,
                cover_key: has_cover.then_some(ckey),
                preloaded_count: ai_count,
                word_count,
                page,
                anchor,
                completed: completed != 0,
                opened_at,
                progress_updated_at: opened_at,
                content_updated_at: created_at.max(1),
            },
        ));
    }

    // Collect terms:
    // 1. All terms updated since last_term_push_at (plus tombstones)
    // 2. All existing terms referenced by newly pushed lessons
    let mut terms_map: HashMap<(String, String), RemoteTerm> = HashMap::new();
    let mut max_term_ts = cfg.last_term_push_at;

    if cfg.last_term_push_at > 0 {
        let mut tstmt = conn.prepare(
            "SELECT lang, term, status, translation, note, lemma, context, updated_at
             FROM terms
             WHERE updated_at > ?1
             ORDER BY updated_at ASC",
        )?;
        let rows = tstmt.query_map([cfg.last_term_push_at], |r| {
            Ok(RemoteTerm {
                lang: r.get(0)?,
                term: r.get(1)?,
                status: r.get(2)?,
                translation: r.get(3)?,
                note: r.get(4)?,
                lemma: r.get(5)?,
                context: r.get(6)?,
                updated_at: r.get(7)?,
                deleted: 0,
            })
        })?;
        for term in rows.flatten() {
            max_term_ts = max_term_ts.max(term.updated_at);
            terms_map.insert((term.lang.clone(), term.term.clone()), term);
        }

        let mut dstmt = conn.prepare(
            "SELECT key, at FROM tombstones WHERE kind = 'term' AND at > ?1",
        )?;
        let drows = dstmt.query_map([cfg.last_term_push_at], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
        for (key, at) in drows.flatten() {
            if let Some((lang, term)) = key.split_once(':') {
                max_term_ts = max_term_ts.max(at);
                terms_map
                    .entry((lang.to_string(), term.to_string()))
                    .or_insert(RemoteTerm {
                        lang: lang.to_string(),
                        term: term.to_string(),
                        status: 0,
                        translation: String::new(),
                        note: String::new(),
                        lemma: String::new(),
                        context: String::new(),
                        updated_at: at,
                        deleted: 1,
                    });
            }
        }
    }

    // Add ONLY unpushed terms referenced by newly pushed lessons (eliminates 95%+ duplicate D1 writes)
    let mut one_term = conn.prepare(
        "SELECT lang, term, status, translation, note, lemma, context, updated_at
         FROM terms WHERE lang = ?1 AND term = ?2",
    )?;
    for (lang, keys) in lesson_words {
        for k in keys {
            if terms_map.contains_key(&(lang.clone(), k.clone())) {
                continue;
            }
            if pushed_terms.contains(&format!("{lang}:{k}")) {
                continue;
            }
            if let Ok(Some(t)) = one_term
                .query_row(params![&lang, &k], |r| {
                    Ok(RemoteTerm {
                        lang: r.get(0)?,
                        term: r.get(1)?,
                        status: r.get(2)?,
                        translation: r.get(3)?,
                        note: r.get(4)?,
                        lemma: r.get(5)?,
                        context: r.get(6)?,
                        updated_at: r.get(7)?,
                        deleted: 0,
                    })
                })
                .optional()
            {
                max_term_ts = max_term_ts.max(t.updated_at);
                terms_map.insert((lang.clone(), k), t);
            }
        }
    }

    if max_term_ts == 0 {
        max_term_ts = db::now();
    }

    let mut deleted_lessons: Vec<String> = cfg
        .pushed_lessons
        .keys()
        .filter(|uid| !live_uids.contains(*uid))
        .cloned()
        .collect();
    deleted_lessons.sort();

    Ok(PushSnapshot {
        lessons: lessons_out,
        live_uids,
        deleted_lessons,
        covers: covers_out,
        progress: progress_out,
        terms: terms_map.into_values().collect(),
        pins: pins_out,
        preloaded_lesson_ids,
        max_term_ts,
    })
}

fn http_client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()?)
}

pub fn status(state: &AppState) -> MobileSyncStatus {
    let cfg = load_config(&state.data_dir);
    let (total_lessons, synced_lessons) = {
        let db = state.db.lock();
        let mut total = 0usize;
        let mut synced = 0usize;
        if let Ok(mut stmt) = db.prepare("SELECT uid FROM lessons WHERE uid IS NOT NULL AND uid <> ''") {
            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                for uid in rows.flatten() {
                    total += 1;
                    if cfg.pushed_lessons.contains_key(&uid) {
                        synced += 1;
                    }
                }
            }
        }
        (total, synced)
    };
    MobileSyncStatus {
        enabled: cfg.enabled,
        url: cfg.url,
        has_token: cfg.token.len() >= 16,
        syncing: state.mobile_sync.running.load(Ordering::SeqCst),
        since_rev: cfg.since_rev,
        last_sync_at: cfg.last_sync_at.max(state.mobile_sync.last_sync_at.load(Ordering::SeqCst)),
        last_error: state.mobile_sync.last_error.lock().clone(),
        pushed_lessons: synced_lessons,
        total_lessons,
    }
}

pub async fn configure(
    app: &tauri::AppHandle,
    url: String,
    token: Option<String>,
    enabled: bool,
) -> Result<MobileSyncStatus> {
    let state = app.state::<AppState>();
    let clean_url = normalize_url(&url)?;
    let mut cfg = load_config(&state.data_dir);
    if cfg.url != clean_url {
        cfg.pushed_audio.clear();
    }
    cfg.url = clean_url;
    if let Some(tok) = token {
        let t = tok.trim();
        if !t.is_empty() {
            if t.len() < 16 {
                bail!("Sync token must be at least 16 characters.");
            }
            cfg.token = t.to_string();
        }
    }
    cfg.enabled = enabled;

    if enabled {
        if cfg.url.is_empty() || cfg.token.len() < 16 {
            bail!("Enter both your Cloudflare Sync URL and private sync token.");
        }
        // Verify connectivity & auth before persisting enabled=true
        let client = http_client()?;
        let resp = client
            .get(format!("{}/api/health", cfg.url))
            .bearer_auth(&cfg.token)
            .send()
            .await
            .map_err(|e| anyhow!("Could not reach sync server: {e}"))?;
        if !resp.status().is_success() {
            bail!("Sync authentication failed (HTTP {}). Check your token.", resp.status().as_u16());
        }
    }

    save_config(&state.data_dir, &cfg)?;
    state.mobile_sync.last_error.lock().clear();
    let st = status(&state);
    let _ = app.emit("mobile-sync", &st);
    Ok(st)
}

pub fn pairing_link(state: &AppState) -> Result<String> {
    pairing_link_from_dir(&state.data_dir)
}

fn pairing_link_from_dir(dir: &Path) -> Result<String> {
    let cfg = load_config(dir);
    if cfg.url.is_empty() || cfg.token.len() < 16 {
        bail!("Save your Sync URL and private token first.");
    }
    let clean = cfg.url.trim_end_matches('/');
    let payload = json!({ "u": clean, "t": cfg.token }).to_string();
    let encoded = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(payload.as_bytes());
    Ok(format!("{clean}/#pair={encoded}"))
}

pub async fn sync_now(app: &tauri::AppHandle, max_new_lessons: usize) -> Result<MobileSyncRunReport> {
    let state = app.state::<AppState>();
    let _guard = state.mobile_sync.lock.lock().await;
    let mut cfg = load_config(&state.data_dir);
    if !cfg.enabled || cfg.url.is_empty() || cfg.token.len() < 16 {
        return Ok(MobileSyncRunReport::default());
    }

    state.mobile_sync.running.store(true, Ordering::SeqCst);
    let _ = app.emit("mobile-sync", status(&state));

    let res = sync_inner(app, &state, &mut cfg, max_new_lessons).await;
    state.mobile_sync.running.store(false, Ordering::SeqCst);

    match res {
        Ok(report) => {
            cfg.last_sync_at = db::now();
            state.mobile_sync.last_sync_at.store(cfg.last_sync_at, Ordering::SeqCst);
            state.mobile_sync.backoff_until.store(0, Ordering::SeqCst);
            state.mobile_sync.last_error.lock().clear();
            let _ = save_config(&state.data_dir, &cfg);
            let _ = app.emit("mobile-sync", status(&state));
            Ok(report)
        }
        Err(e) => {
            let msg = e.to_string();
            if msg.starts_with("D1_QUOTA:") {
                state.mobile_sync.backoff_until.store(db::now() + QUOTA_BACKOFF_SECS as i64, Ordering::SeqCst);
            }
            let display = msg.strip_prefix("D1_QUOTA: ").unwrap_or(&msg).to_string();
            *state.mobile_sync.last_error.lock() = display.clone();
            let _ = save_config(&state.data_dir, &cfg);
            let _ = app.emit("mobile-sync", status(&state));
            Err(anyhow!(display))
        }
    }
}

async fn sync_inner(
    app: &tauri::AppHandle,
    state: &AppState,
    cfg: &mut StoredConfig,
    max_new_lessons: usize,
) -> Result<MobileSyncRunReport> {
    let client = http_client()?;
    let mut run = MobileSyncRunReport {
        rev: cfg.since_rev,
        ..Default::default()
    };

    // 1. Pull deltas from Cloudflare D1 (D1 reads have 5M/day free quota — always works even if writes hit limit)
    let pull_url = format!("{}/api/sync/pull?since_rev={}", cfg.url, cfg.since_rev);
    let pull_resp = client
        .get(&pull_url)
        .bearer_auth(&cfg.token)
        .send()
        .await?;
    if !pull_resp.status().is_success() {
        return Err(response_error("Pull failed", pull_resp).await);
    }
    let pulled: PullResponse = pull_resp.json().await?;
    run.rev = run.rev.max(pulled.rev);

    let (report, pins_merged) = {
        let mut conn = state.db.lock();
        apply_pull_to_db(&mut conn, &pulled)?
    };
    cfg.since_rev = cfg.since_rev.max(pulled.rev);

    run.pulled_terms = report.terms + report.removed;
    run.pulled_progress = report.progress;
    run.pulled_pins = pins_merged;

    if !report.is_empty() || pins_merged > 0 {
        let _ = app.emit(
            "synced",
            &Synced {
                device_name: "iPhone".into(),
                report,
            },
        );
    }

    // 2. Collect ONLY deduplicated Mac changes under a brief DB lock, then push unlocked
    let mut pushed_terms = load_pushed_terms(&state.data_dir);
    let snap = {
        let conn = state.db.lock();
        let s = collect_push_snapshot(&conn, Some(&state.dicts), cfg, &pushed_terms, max_new_lessons)?;
        if !s.preloaded_lesson_ids.is_empty() {
            let raw: Option<String> = conn
                .query_row("SELECT value FROM settings WHERE key = 'preloaded_translation_lessons'", [], |r| r.get(0))
                .optional()
                .ok()
                .flatten();
            let mut map: serde_json::Map<String, Value> = raw
                .and_then(|v| serde_json::from_str(&v).ok())
                .unwrap_or_default();
            let mut changed = false;
            for (lid, cnt) in &s.preloaded_lesson_ids {
                let k = lid.to_string();
                let prev = map.get(&k).and_then(Value::as_u64).unwrap_or(0) as usize;
                if *cnt > prev {
                    map.insert(k, json!(*cnt));
                    changed = true;
                }
            }
            if changed {
                let _ = conn.execute(
                    "INSERT INTO settings(key, value) VALUES ('preloaded_translation_lessons', ?1)
                     ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    [Value::Object(map).to_string()],
                );
            }
        }
        s
    };

    let push_url = format!("{}/api/sync/push", cfg.url);

    // Periodically reconcile remote D1 UIDs so lessons deleted before this build (or via CLI) are pruned cleanly.
    let mut deleted_lessons: HashSet<String> = snap.deleted_lessons.into_iter().collect();
    let now_prune = db::now();
    if cfg.last_prune_at == 0 || now_prune.saturating_sub(cfg.last_prune_at) >= 300 {
        if let Ok(resp) = client
            .get(format!("{}/api/sync/lesson-uids", cfg.url))
            .bearer_auth(&cfg.token)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(body) = resp.json::<Value>().await {
                    if let Some(arr) = body.get("uids").and_then(Value::as_array) {
                        for u in arr.iter().filter_map(Value::as_str) {
                            if !snap.live_uids.contains(u) {
                                deleted_lessons.insert(u.to_string());
                            }
                        }
                        cfg.last_prune_at = now_prune;
                    }
                }
            }
        }
    }
    if !deleted_lessons.is_empty() {
        let mut del_vec: Vec<String> = deleted_lessons.into_iter().collect();
        del_vec.sort();
        for chunk in del_vec.chunks(80) {
            let resp = client
                .post(&push_url)
                .bearer_auth(&cfg.token)
                .json(&json!({ "deleted_lessons": chunk }))
                .send()
                .await
                .map_err(|e| anyhow!("Delete lessons failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(response_error("Delete lessons failed", resp).await);
            }
            let body: Value = resp.json().await.unwrap_or_default();
            if let Some(r) = body.get("rev").and_then(Value::as_i64) {
                run.rev = run.rev.max(r);
                cfg.since_rev = cfg.since_rev.max(r);
            }
            for uid in chunk {
                cfg.pushed_lessons.remove(uid);
                cfg.pushed_progress.remove(uid);
                cfg.pushed_timings.remove(uid);
                cfg.pushed_dict_v.remove(uid);
                cfg.pushed_audio.remove(uid);
            }
            let _ = save_config(&state.data_dir, cfg);
        }
    }

    // Push deduplicated covers once per book before pushing lessons
    for cover in snap.covers {
        let key = cover.key.clone();
        let resp = client
            .post(&push_url)
            .bearer_auth(&cfg.token)
            .json(&json!({ "covers": [cover] }))
            .send()
            .await
            .map_err(|e| anyhow!("Push cover failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(response_error("Push cover failed", resp).await);
        }
        let body: Value = resp.json().await.unwrap_or_default();
        if let Some(r) = body.get("rev").and_then(Value::as_i64) {
            run.rev = run.rev.max(r);
            cfg.since_rev = cfg.since_rev.max(r);
        }
        cfg.pushed_covers.insert(key);
        let _ = save_config(&state.data_dir, cfg);
    }

    // Push lessons one by one and persist progress incrementally so UI counter updates live
    for (uid, gloss_count, audio_sig, payload) in snap.lessons {
        let prog_tuple = (payload.page, payload.anchor, payload.completed, payload.opened_at);
        let resp = client
            .post(&push_url)
            .bearer_auth(&cfg.token)
            .json(&json!({ "lessons": [payload] }))
            .send()
            .await
            .map_err(|e| anyhow!("Push lesson failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(response_error("Push lesson failed", resp).await);
        }
        let body: Value = resp.json().await.unwrap_or_default();
        if let Some(r) = body.get("rev").and_then(Value::as_i64) {
            run.rev = run.rev.max(r);
            cfg.since_rev = cfg.since_rev.max(r);
        }
        cfg.pushed_lessons.insert(uid.clone(), gloss_count);
        cfg.pushed_dict_v.insert(uid.clone(), DICT_GLOSS_VERSION);
        if !audio_sig.is_empty() {
            cfg.pushed_timings.insert(uid.clone(), audio_sig);
        }
        cfg.pushed_progress.insert(uid, prog_tuple);
        run.pushed_lessons += 1;
        let _ = save_config(&state.data_dir, cfg);
        let _ = app.emit("mobile-sync", status(state));
    }

    if !snap.progress.is_empty() {
        for chunk in snap.progress.chunks(100) {
            let resp = client
                .post(&push_url)
                .bearer_auth(&cfg.token)
                .json(&json!({ "progress": chunk }))
                .send()
                .await
                .map_err(|e| anyhow!("Push progress failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(response_error("Push progress failed", resp).await);
            }
            let body: Value = resp.json().await.unwrap_or_default();
            if let Some(r) = body.get("rev").and_then(Value::as_i64) {
                run.rev = run.rev.max(r);
                cfg.since_rev = cfg.since_rev.max(r);
            }
            for item in chunk {
                cfg.pushed_progress.insert(
                    item.lesson_uid.clone(),
                    (item.page, item.anchor, item.completed, item.opened_at),
                );
            }
            run.pushed_progress += chunk.len();
        }
    }

    for chunk in snap.terms.chunks(160) {
        let resp = client
            .post(&push_url)
            .bearer_auth(&cfg.token)
            .json(&json!({ "terms": chunk }))
            .send()
            .await
            .map_err(|e| anyhow!("Push terms failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(response_error("Push terms failed", resp).await);
        }
        let body: Value = resp.json().await.unwrap_or_default();
        if let Some(r) = body.get("rev").and_then(Value::as_i64) {
            run.rev = run.rev.max(r);
            cfg.since_rev = cfg.since_rev.max(r);
        }
        let mut newly_pushed_keys = Vec::new();
        for item in chunk {
            let k = format!("{}:{}", item.lang, item.term);
            if pushed_terms.insert(k.clone()) {
                newly_pushed_keys.push(k);
            }
        }
        append_pushed_terms(&state.data_dir, &newly_pushed_keys);
        run.pushed_terms += chunk.len();
    }

    for chunk in snap.pins.chunks(160) {
        let resp = client
            .post(&push_url)
            .bearer_auth(&cfg.token)
            .json(&json!({ "inline_pins": chunk }))
            .send()
            .await
            .map_err(|e| anyhow!("Push pins failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(response_error("Push pins failed", resp).await);
        }
        let body: Value = resp.json().await.unwrap_or_default();
        if let Some(r) = body.get("rev").and_then(Value::as_i64) {
            run.rev = run.rev.max(r);
            cfg.since_rev = cfg.since_rev.max(r);
        }
        for item in chunk {
            cfg.pushed_pins.insert(format!("{}:{}", item.lesson_uid, item.token_s), item.updated_at);
        }
        run.pushed_pins += chunk.len();
    }

    cfg.last_term_push_at = cfg.last_term_push_at.max(snap.max_term_ts);
    if pulled.audio_enabled {
        let candidates = {
            let conn = state.db.lock();
            let mut stmt = conn.prepare(
                "SELECT uid, media_path FROM lessons WHERE media_path IS NOT NULL AND uid IS NOT NULL
                 ORDER BY COALESCE(opened_at, 0) DESC, created_at DESC",
            )?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        push_recording(&client, cfg, &crate::media::media_dir(&state.data_dir), candidates).await?;
    }
    Ok(run)
}

fn recording_type(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "m4a" => Some("audio/mp4"),
        "mp3" => Some("audio/mpeg"),
        "wav" => Some("audio/wav"),
        "aac" => Some("audio/aac"),
        "flac" => Some("audio/flac"),
        _ => None,
    }
}

// One recording per poll, after text. Keep a conservative local budget for R2 Standard.
async fn push_recording(
    client: &reqwest::Client, cfg: &mut StoredConfig, media: &Path, candidates: Vec<(String, String)>,
) -> Result<()> {
    let Ok(root) = media.canonicalize() else { return Ok(()) };
    let used: u64 = cfg.pushed_audio.values().map(|(_, size)| size).sum();
    for (uid, raw) in candidates {
        if !cfg.pushed_lessons.contains_key(&uid) { continue; }
        let Ok(path) = Path::new(&raw).canonicalize() else { continue };
        if !path.starts_with(&root) { continue; }
        let Some(mime) = recording_type(&path) else { continue };
        let Ok(meta) = path.metadata() else { continue };
        let size = meta.len();
        if !meta.is_file() || size == 0 || size > 100_000_000 { continue; }
        let stamp = cache_hash(&[&raw, &format!("{:?}", meta.modified()?), &size.to_string()]);
        let old = cfg.pushed_audio.get(&uid);
        if old.is_some_and(|(prev, _)| prev == &stamp)
            || used - old.map_or(0, |(_, n)| *n) + size > 9_000_000_000 { continue; }
        let mut url = reqwest::Url::parse(&format!("{}/api/sync/audio", cfg.url))?;
        url.path_segments_mut().map_err(|_| anyhow!("Invalid audio URL"))?.push(&uid);
        let file = tokio::fs::File::open(path).await?;
        let resp = client.put(url).bearer_auth(&cfg.token)
            .header("content-type", mime).header("content-length", size)
            .timeout(Duration::from_secs(180)).body(file).send().await?;
        if resp.status() != reqwest::StatusCode::NO_CONTENT {
            return Err(response_error("Push recording failed", resp).await);
        }
        cfg.pushed_audio.insert(uid, (stamp, size));
        break;
    }
    Ok(())
}

/// Background synchronization loop spawned at app startup.
pub async fn auto_loop(app: tauri::AppHandle) {
    tokio::time::sleep(Duration::from_secs(INITIAL_DELAY_SECS)).await;
    loop {
        let backoff = app.state::<AppState>().mobile_sync.backoff_until.load(Ordering::SeqCst);
        let pushed_any = if backoff > db::now() {
            false
        } else {
            match sync_now(&app, 10).await {
                Ok(r) => r.pushed_lessons > 0,
                Err(_) => false,
            }
        };
        let wait = if pushed_any { 4 } else { AUTO_POLL_SECS };
        tokio::time::sleep(Duration::from_secs(wait)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mobile_sync_pairing_link_uses_saved_credentials_in_fragment_only() {
        let dir = std::env::temp_dir().join(format!("milah-pair-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        assert!(pairing_link_from_dir(&dir).is_err());
        let mut cfg = StoredConfig {
            url: "https://sync.example.test/".into(),
            token: "short".into(),
            ..Default::default()
        };
        save_config(&dir, &cfg).unwrap();
        assert!(pairing_link_from_dir(&dir).is_err());
        cfg.token = "synthetic-0123456789".into();
        save_config(&dir, &cfg).unwrap();
        let link = pairing_link_from_dir(&dir).unwrap();
        fs::remove_dir_all(&dir).unwrap();
        let encoded = link.strip_prefix("https://sync.example.test/#pair=").unwrap();
        let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(encoded).unwrap();
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&bytes).unwrap(),
                   json!({"u": "https://sync.example.test", "t": cfg.token}));
    }

    #[tokio::test]
    async fn recording_upload_is_scoped_and_deduplicated() {
        use std::io::{Read, Write};
        let root = std::env::temp_dir().join(format!("milah-audio-{}", std::process::id()));
        let media = root.join("media");
        fs::create_dir_all(&media).unwrap();
        let path = media.join("sample.m4a");
        let outside = root.join("private.mp3");
        fs::write(&outside, b"private").unwrap();
        fs::write(&path, b"sample").unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let mut cfg = StoredConfig {
            url: format!("http://{}", listener.local_addr().unwrap()),
            token: "synthetic-token".into(),
            ..Default::default()
        };
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut req = Vec::new();
            let mut buf = [0; 1024];
            while !req.ends_with(b"sample") {
                let n = stream.read(&mut buf).unwrap();
                assert_ne!(n, 0);
                req.extend_from_slice(&buf[..n]);
                if req.ends_with(b"private") { panic!("outside media directory"); }
            }
            let text = String::from_utf8(req).unwrap();
            assert!(text.starts_with("PUT /api/sync/audio/lesson "));
            assert!(text.contains("authorization: Bearer synthetic-token"));
            stream.write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n").unwrap();
        });
        let client = http_client().unwrap();
        let rows = vec![
            ("outside".into(), outside.display().to_string()),
            ("lesson".into(), path.display().to_string()),
        ];
        cfg.pushed_lessons.insert("lesson".into(), 0);
        cfg.pushed_lessons.insert("outside".into(), 0);
        push_recording(&client, &mut cfg, &media, rows.clone()).await.unwrap();
        server.join().unwrap();
        assert_eq!(cfg.pushed_audio.len(), 1);
        push_recording(&client, &mut cfg, &media, rows).await.unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    fn test_conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            r#"
            CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE lessons(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              uid TEXT,
              lang TEXT NOT NULL,
              title TEXT NOT NULL,
              collection TEXT NOT NULL DEFAULT '',
              kind TEXT NOT NULL DEFAULT 'text',
              text TEXT NOT NULL,
              media_path TEXT,
              timings TEXT,
              duration REAL NOT NULL DEFAULT 0,
              cover_path TEXT,
              word_count INTEGER NOT NULL DEFAULT 0,
              page INTEGER NOT NULL DEFAULT 0,
              anchor INTEGER NOT NULL DEFAULT 0,
              completed INTEGER NOT NULL DEFAULT 0,
              created_at INTEGER NOT NULL,
              opened_at INTEGER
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
            "#,
        )
        .unwrap();
        c
    }

    #[test]
    fn mobile_sync_pull_merges_progress_terms_tombstones_and_pins_with_conflict_guards() {
        let mut c = test_conn();
        c.execute(
            "INSERT INTO lessons(id, uid, lang, title, text, word_count, page, anchor, completed, created_at, opened_at)
             VALUES (1, 'uid-it-1', 'it', 'Storia', 'Una premiazione sarcastica.', 3, 0, 0, 0, 100, 200)",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO terms(lang, term, status, translation, note, lemma, context, created_at, updated_at)
             VALUES ('it', 'sarcastica', 1, 'sarcastic', '', 'sarcastico', '', 100, 300)",
            [],
        )
        .unwrap();

        let pull = PullResponse {
            audio_enabled: false,
            rev: 5,
            lessons: vec![RemoteLessonProgress {
                uid: "uid-it-1".into(),
                page: 2,
                anchor: 12,
                completed: 0,
                opened_at: 400,
                progress_updated_at: 400,
            }],
            terms: vec![
                // Newer tap on iPhone: premiazione -> Learning
                RemoteTerm {
                    lang: "it".into(),
                    term: "premiazione".into(),
                    status: 1,
                    translation: "awards ceremony".into(),
                    note: String::new(),
                    lemma: String::new(),
                    context: "Una premiazione sarcastica.".into(),
                    updated_at: 410,
                    deleted: 0,
                },
                // Stale edit (250 < 300) must be ignored
                RemoteTerm {
                    lang: "it".into(),
                    term: "sarcastica".into(),
                    status: 4,
                    translation: "wrong".into(),
                    note: String::new(),
                    lemma: String::new(),
                    context: String::new(),
                    updated_at: 250,
                    deleted: 0,
                },
            ],
            inline_pins: vec![RemotePin {
                lesson_uid: "uid-it-1".into(),
                token_s: 4,
                word: "premiazione".into(),
                translation: "awards ceremony".into(),
                updated_at: 410,
                deleted: 0,
            }],
        };

        let (report, pins) = apply_pull_to_db(&mut c, &pull).unwrap();
        assert_eq!(report.progress, 1);
        assert_eq!(report.terms, 1);
        assert_eq!(pins, 1);

        let (page, anchor, opened): (i64, i64, i64) = c
            .query_row("SELECT page, anchor, opened_at FROM lessons WHERE id = 1", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap();
        assert_eq!((page, anchor, opened), (2, 12, 400));

        let prem: (i64, String) = c
            .query_row("SELECT status, translation FROM terms WHERE lang = 'it' AND term = 'premiazione'", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!(prem, (1, "awards ceremony".to_string()));

        // Stale update did NOT overwrite sarcastica
        let sarc: (i64, String) = c
            .query_row("SELECT status, translation FROM terms WHERE lang = 'it' AND term = 'sarcastica'", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!(sarc, (1, "sarcastic".to_string()));

        // Inline pin merged into settings
        let pin_json: String = c
            .query_row("SELECT value FROM settings WHERE key = 'lesson_inline_translations_1'", [], |r| r.get(0))
            .unwrap();
        let parsed: Value = serde_json::from_str(&pin_json).unwrap();
        assert_eq!(parsed["4"]["translation"], "awards ceremony");
    }

    #[test]
    fn mobile_sync_snapshot_resolves_preloaded_glosses_and_mandarin_pinyin() {
        let c = test_conn();
        c.execute("INSERT INTO settings(key, value) VALUES ('ui_lang', 'en')", []).unwrap();
        c.execute("INSERT INTO settings(key, value) VALUES ('online_model_chatgpt_preload', 'gpt-6.2-sol')", []).unwrap();
        c.execute("INSERT INTO settings(key, value) VALUES ('level_zh', 'B1')", []).unwrap();

        let text = "我坐火车。";
        c.execute(
            "INSERT INTO lessons(id, uid, lang, title, text, word_count, created_at, opened_at)
             VALUES (2, 'uid-zh-1', 'zh', '第一课', ?1, 3, 100, 200)",
            [text],
        )
        .unwrap();

        let tokens = text::tokenize(text, "zh");
        let train = tokens.iter().find(|tk| tk.t.contains("火车")).expect("jieba segments 火车");
        let base = cache_hash(&["tutor-v5", "chatgpt:gpt-6.2-sol", "zh", "en", "B1", &train.t, text]);
        let k = cache_hash(&["tutor-unified-v1", &base, &train.s.to_string()]);
        c.execute(
            "INSERT INTO tcache(k, v, created_at) VALUES (?1, ?2, 150)",
            params![&k, r#"{"reading":"huǒchē","meaning":"train"}"#],
        )
        .unwrap();

        // Also verify word-preload-1 gloss resolution on Italian text
        let it_text = "Una premiazione sarcastica.";
        c.execute(
            "INSERT INTO lessons(id, uid, lang, title, text, word_count, created_at, opened_at)
             VALUES (3, 'uid-it-2', 'it', 'Storia 2', ?1, 3, 100, 250)",
            [it_text],
        )
        .unwrap();
        let pk = cache_hash(&["word-preload-1", "gpt-6.2-sol", "it", "en", "premiazione", it_text, "4"]);
        c.execute("INSERT INTO tcache(k, v, created_at) VALUES (?1, 'awards ceremony', 150)", [&pk]).unwrap();

        let snap = collect_push_snapshot(&c, None, &StoredConfig::default(), &HashSet::new(), 5).unwrap();
        assert_eq!(snap.lessons.len(), 2);
        let it_lesson = snap.lessons.iter().find(|(uid, _, _, _)| uid == "uid-it-2").unwrap();
        let it_glosses: Value = serde_json::from_str(&it_lesson.3.glosses_json).unwrap();
        assert_eq!(it_glosses["4"]["g"], "awards ceremony");
        assert_eq!(it_glosses["4"]["src"], "preload");

        let zh_lesson = snap.lessons.iter().find(|(uid, _, _, _)| uid == "uid-zh-1").unwrap();
        let glosses: Value = serde_json::from_str(&zh_lesson.3.glosses_json).unwrap();
        let entry = &glosses[train.s.to_string()];
        assert_eq!(entry["g"], "train");
        assert_eq!(entry["r"], "huǒchē");
    }

    #[test]
    fn mobile_sync_pushes_timings_and_has_audio_for_existing_podcast_lessons() {
        let c = test_conn();
        let timings = r#"[[0,4,0.1,0.5],[5,10,0.6,1.1]]"#;
        c.execute(
            "INSERT INTO lessons(id, uid, lang, title, kind, text, media_path, timings, duration, word_count, created_at, opened_at)
             VALUES (1, 'uid-pod-1', 'es', 'Episodio 1', 'podcast', 'Hola mundo.', '/tmp/ep1.m4a', ?1, 12.5, 2, 100, 150)",
            [timings],
        )
        .unwrap();

        let mut cfg = StoredConfig::default();
        cfg.pushed_lessons.insert("uid-pod-1".into(), 0);
        cfg.last_sync_at = 99_999;

        let snap = collect_push_snapshot(&c, None, &cfg, &HashSet::new(), 5).unwrap();
        assert_eq!(snap.lessons.len(), 1);
        let (uid, _, sig, payload) = &snap.lessons[0];
        assert_eq!(uid, "uid-pod-1");
        assert!(!sig.is_empty());
        assert_eq!(payload.timings.as_deref(), Some(timings));
        assert_eq!(payload.duration, 12.5);
        assert!(payload.has_audio);

        // Once recorded in pushed_timings + pushed_dict_v, steady-state polls skip re-pushing unchanged lessons.
        cfg.pushed_timings.insert(uid.clone(), sig.clone());
        cfg.pushed_dict_v.insert(uid.clone(), DICT_GLOSS_VERSION);
        let snap2 = collect_push_snapshot(&c, None, &cfg, &HashSet::new(), 5).unwrap();
        assert_eq!(snap2.lessons.len(), 0);

        // Preloading an unopened lesson updates `preloaded_translation_lessons` and triggers re-push.
        c.execute(
            "INSERT INTO settings(key, value) VALUES ('preloaded_translation_lessons', '{\"1\":10}')",
            [],
        )
        .unwrap();
        let pk = cache_hash(&["word-preload-1", "gpt-6.2-sol", "es", "en", "Hola", "Hola mundo.", "0"]);
        c.execute("INSERT INTO tcache(k, v, created_at) VALUES (?1, 'hello', 160)", [&pk]).unwrap();
        let snap3 = collect_push_snapshot(&c, None, &cfg, &HashSet::new(), 5).unwrap();
        assert_eq!(snap3.lessons.len(), 1);
        assert_eq!(snap3.lessons[0].1, 1);
    }

    #[test]
    fn short_dict_gloss_filters_wiktionary_meta_descriptions() {
        assert_eq!(short_dict_gloss("compound of the infinitive colpire with la"), None);
        assert_eq!(short_dict_gloss("inflection of sputare: first-person singular"), None);
        assert_eq!(short_dict_gloss("plural of amico"), None);
        assert_eq!(short_dict_gloss("to-infinitive of רץ (rats)."), None);
        assert_eq!(short_dict_gloss("bare infinitive (infinitive absolute) of הלך"), None);
        assert_eq!(short_dict_gloss("(transitive) to hit, strike"), Some("to hit".into()));
        assert_eq!(short_dict_gloss("to spit; to spew"), Some("to spit".into()));
        assert_eq!(
            short_dict_gloss("dog (the species Canis familiaris (sometimes designated Canis lupus familiaris))"),
            Some("dog".into())
        );
        assert_eq!(
            short_dict_gloss("A height, an altitude: the distance from the base of something to the top."),
            Some("height".into())
        );
        assert_eq!(
            short_dict_gloss("To ascend, rise, go up; to move from a point to a higher point."),
            Some("to ascend".into())
        );
        assert_eq!(short_dict_gloss("Walking, the act of walking."), Some("walking".into()));
        assert_eq!(short_dict_gloss("A little, a bit, a little bit."), Some("a little".into()));
        assert_eq!(
            short_dict_gloss("Because of, due to [with noun phrase]."),
            Some("because of".into())
        );
        assert_eq!(
            short_dict_gloss("small bench or seat (in a garden or park)"),
            Some("small bench".into())
        );
        assert_eq!(
            short_dict_gloss("to innovate in, to reform, to change"),
            Some("to innovate".into())
        );
    }
}

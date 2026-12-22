use super::*;
use crate::{db, state::AppState, text, tools};
use serde_json::json;
use tauri::State;

fn valid(id: &str) -> bool {
    id.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn watch(id: &str) -> Result<String, String> {
    if !valid(id) || id.len() != 11 {
        return Err("Invalid video".into());
    }
    Ok(format!("https://www.youtube.com/watch?v={id}"))
}
fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
pub async fn show_cache(
    state: State<'_, AppState>,
    lang: String,
) -> Result<HashMap<String, Value>, String> {
    let c = state.discover.conn.lock();
    let mut q = c
        .prepare("SELECT id,payload FROM shows WHERE lang=?")
        .map_err(error)?;
    let rows = q
        .query_map([lang], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(error)?;
    Ok(rows
        .flatten()
        .filter_map(|(id, p)| Some((id, serde_json::from_str(&p).ok()?)))
        .collect())
}
fn save(state: &AppState, lang: &str, id: &str, v: Value) -> Result<Value, String> {
    state
        .discover
        .conn
        .lock()
        .execute(
            "INSERT OR REPLACE INTO shows VALUES(?,?,?)",
            params![lang, id, v.to_string()],
        )
        .map_err(error)?;
    Ok(v)
}

fn listing(d: &Value) -> Result<Value, String> {
    let mut seen = HashSet::new();
    let mut episodes = Vec::new();
    for entry in d["entries"].as_array().ok_or("Missing entries")? {
        let (Some(id), Some(title), Some(duration)) = (
            entry["id"].as_str(),
            entry["title"].as_str(),
            entry["duration"].as_f64(),
        ) else {
            continue;
        };
        let lower = title.to_lowercase();
        if watch(id).is_err()
            || duration < 180.0
            || ["trailer", "teaser", "#shorts", " clip ", "promo:"]
                .iter()
                .any(|s| lower.contains(s))
            || matches!(
                entry["availability"].as_str(),
                Some("private" | "premium_only" | "subscriber_only")
            )
            || !seen.insert(id)
        {
            continue;
        }
        episodes.push(json!({"id":id,"title":title,"duration":duration as i64,"views":entry["view_count"].as_u64(),"at":entry["timestamp"].as_i64().unwrap_or(0)}));
    }
    if episodes.is_empty() {
        return Err("No episodes".into());
    }
    let art = d["thumbnails"]
        .as_array()
        .and_then(|a| {
            a.iter()
                .find(|t| t["width"].is_number() && t["width"] == t["height"])
        })
        .and_then(|t| t["url"].as_str())
        .unwrap_or("");
    Ok(
        json!({"name":d["title"],"channel":d["channel_id"],"art":art,"description":d["description"].as_str().unwrap_or("").chars().take(320).collect::<String>(),"episodes":episodes,"updated":now()}),
    )
}

async fn cached_art(url: &str) -> Option<String> {
    use base64::Engine;
    let url = Url::parse(url).ok()?;
    if url.scheme() != "https"
        || !matches!(
            url.host_str()?,
            "yt3.googleusercontent.com" | "i.ytimg.com" | "yt3.ggpht.com"
        )
    {
        return None;
    }
    let response = link::client()
        .ok()?
        .get(url)
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    if response.content_length()? > 200_000 {
        return None;
    }
    let bytes = response.bytes().await.ok()?;
    let mime = if bytes.starts_with(&[255, 216, 255]) {
        "jpeg"
    } else if bytes.starts_with(b"RIFF") {
        "webp"
    } else if bytes.starts_with(b"\x89PNG") {
        "png"
    } else {
        return None;
    };
    Some(format!(
        "data:image/{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

// A feed request carries a catalog key. Accept only URLs from the shipped catalog.
fn feed_url(lang: &str, id: &str) -> Option<&'static str> {
    static SOURCES: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    let catalog = SOURCES.get_or_init(|| {
        serde_json::from_str(include_str!("../../../src/catalog/podcasts.json"))
            .expect("validated catalog")
    });
    catalog
        .as_array()?
        .iter()
        .find(|row| row["lang"] == lang && row["id"] == id)?["rss"]
        .as_str()
}

fn audio_listing(xml: &str, url: &str, id: &str) -> Result<Value, String> {
    let info = link::feed_info(xml, url).ok_or("No audio enclosures")?;
    let mut seen = HashSet::new();
    let mut episodes:Vec<_>=info.media.into_iter().filter(|e| !e.video && e.url.starts_with("https://") && seen.insert(e.url.clone())).map(|e|{
        let at=parse_date(&format!("{}T00:00:00Z",e.date));
        json!({"id":item_id(id,&e.url),"title":e.title,"audio":e.url,"image":e.image,"duration":e.duration as i64,"at":at})
    }).collect();
    if episodes.is_empty() {
        return Err("No supported episodes".into());
    }
    episodes.sort_by_key(|e| std::cmp::Reverse(e["at"].as_i64()));
    Ok(json!({"name":info.title,"episodes":episodes,"updated":now()}))
}

#[tauri::command]
pub async fn show_feed(
    state: State<'_, AppState>,
    lang: String,
    id: String,
    history: Option<bool>,
) -> Result<Value, String> {
    if let Some(key) = id.strip_prefix("rss:") {
        let url = feed_url(&lang, key).ok_or("Unknown feed")?;
        let client = link::client().map_err(error)?;
        let xml = link::get_text(&client, url).await.map_err(error)?;
        let listing = audio_listing(&xml, url, key)?;
        return save(&state, &lang, &id, listing);
    }
    if !valid(&id) || !(12..=64).contains(&id.len()) {
        return Err("Invalid source".into());
    }
    let url = if id.starts_with("UC") {
        format!("https://www.youtube.com/channel/{id}/videos")
    } else if id.starts_with("PL") {
        format!("https://www.youtube.com/playlist?list={id}")
    } else {
        return Err("Unsupported source".into());
    };
    let _permit = youtube_gate().acquire().await.map_err(error)?;
    let dir = &state.data_dir;
    let tool = tools::ensure_youtube_tools(dir, |_| {})
        .await
        .map_err(error)?;
    let count = if history.unwrap_or(false) { 194 } else { 24 };
    let d = channel(dir, &tool, &url, count, None)
        .await
        .map_err(error)?;
    if d["id"] != id {
        return Err("Source changed".into());
    }
    let mut show = listing(&d)?;
    // Preserve previously browsed history across a short refresh.
    let previous: Option<String> = state
        .discover
        .conn
        .lock()
        .query_row(
            "SELECT payload FROM shows WHERE lang=? AND id=?",
            params![lang, id],
            |row| row.get(0),
        )
        .optional()
        .map_err(error)?;
    if let Some(old) = previous.and_then(|s| serde_json::from_str::<Value>(&s).ok()) {
        if let (Some(new), Some(older)) =
            (show["episodes"].as_array_mut(), old["episodes"].as_array())
        {
            let mut ids: HashSet<_> = new.iter().map(|e| e["id"].to_string()).collect();
            new.extend(
                older
                    .iter()
                    .filter(|e| ids.insert(e["id"].to_string()))
                    .cloned(),
            );
            new.truncate(200);
        }
    }
    // Keep a small artwork copy with the listing even if YouTube rotates the URL.
    if let Some(art) = show["art"].as_str() {
        if let Some(data) = cached_art(art).await {
            show["art"] = Value::String(data);
        }
    }
    save(&state, &lang, &id, show)
}

#[tauri::command]
pub async fn show_origin(
    state: State<'_, AppState>,
    lang: String,
    id: String,
) -> Result<Value, String> {
    let url = watch(&id)?;
    let _permit = youtube_gate().acquire().await.map_err(error)?;
    let dir = &state.data_dir;
    let tool = tools::ensure_youtube_tools(dir, |_| {})
        .await
        .map_err(error)?;
    let d = media::yt_info(dir, &tool, &url, None)
        .await
        .map_err(error)?;
    let source = d["channel_id"].as_str().ok_or("Unknown channel")?;
    save(
        &state,
        &lang,
        &format!("origin-{id}"),
        json!({"id":source,"name":d["channel"]}),
    )
}

fn coverage(keys: Vec<String>, status: &HashMap<String, i64>, track: &str) -> Value {
    let mut unknown = HashSet::new();
    let (mut total, mut known) = (0, 0);
    for key in keys {
        match status.get(&key) {
            Some(5) => continue,
            Some(4) => known += 1,
            _ => {
                unknown.insert(key);
            }
        }
        total += 1;
    }
    json!({"track":track,"total":total,"known":known,"unfamiliar":unknown.len(),"updated":now()})
}
#[tauri::command]
pub async fn show_analysis(
    state: State<'_, AppState>,
    lang: String,
    id: String,
) -> Result<Value, String> {
    let url = watch(&id)?;
    if !text::LANGS.contains(&lang.as_str()) {
        return Err("Invalid language".into());
    }
    let _permit = youtube_gate().acquire().await.map_err(error)?;
    let dir = &state.data_dir;
    let tool = tools::ensure_youtube_tools(dir, |_| {})
        .await
        .map_err(error)?;
    let browser = db::setting(&state.db.lock(), "youtube_browser").filter(|s| !s.is_empty());
    let ((body, _), track) = media::caption_track(
        dir,
        &tool,
        &url,
        &format!("preview-{id}-{}", media::new_stem()),
        &lang,
        browser.as_deref(),
    )
    .await
    .map_err(error)?;
    let keys = text::word_keys(&body, &lang);
    let status = db::status_map(&state.db.lock(), &lang).map_err(error)?;
    save(
        &state,
        &lang,
        &format!("analysis-{id}"),
        coverage(keys, &status, track),
    )
}

#[test]
fn catalog_audio_metadata() {
    let xml = r#"<rss><channel><title>History</title><item><title>Episode 1</title><itunes:duration>1:23</itunes:duration><pubDate>Sat, 19 Dec 2026 10:00:00 +0000</pubDate><enclosure url="https://example.test/one.mp3" type="audio/mpeg"/></item><item><title>Duplicate</title><enclosure url="https://example.test/one.mp3"/></item></channel></rss>"#;
    let feed = audio_listing(xml, "https://example.test/rss", "test").unwrap();
    let rows = feed["episodes"].as_array().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["duration"], 83);
    assert!(rows[0]["at"].as_i64().unwrap() > 0);
    assert!(feed_url("de", "https://example.test").is_none());
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filters_and_deduplicates() {
        let e = json!({"id":"abcdefghijk","title":"Full","duration":380,"view_count":456});
        let d = json!({"entries":[e,e,{"id":"12345678901","title":"Trailer","duration":320},{"id":"12345678902","title":"Short","duration":12}]});
        assert_eq!(
            listing(&d).unwrap()["episodes"].as_array().unwrap().len(),
            1
        );
        assert_eq!(listing(&d).unwrap()["episodes"][0]["views"], 456);
        assert!(watch("abcd&x=1234").is_err());
    }
    #[test]
    fn hebrew_coverage() {
        let v = coverage(
            text::word_keys("שָׁלוֹם שלום בית בית כן", "he"),
            &HashMap::from([("שלום".into(), 4), ("כן".into(), 5)]),
            "automatic",
        );
        assert_eq!(v["known"], 2);
        assert_eq!(v["total"], 4);
        assert_eq!(v["unfamiliar"], 1);
    }
}

#[tokio::test]
#[ignore = "Downloads one public Stories episode into an isolated temporary library"]
async fn stories_live() -> Result<()> {
    let dir = std::env::temp_dir().join(format!("milah-stories-{}", media::new_stem()));
    std::fs::create_dir(&dir)?;
    let result = async {
        let tool = Path::new("yt-dlp");
        let url = "https://www.youtube.com/playlist?list=PLlcZfiOunO5GBDVQGuXtphiKpOT1PEvep";
        let feed =
            listing(&channel(&dir, tool, url, 5, None).await?).map_err(anyhow::Error::msg)?;
        let e = &feed["episodes"][0];
        let page = watch(e["id"].as_str().unwrap()).unwrap();
        let ((body, timings), kind) =
            media::caption_track(&dir, tool, &page, "story", "it", None).await?;
        let words = text::word_keys(&body, "it");
        assert!(words.len() > 100 && matches!(kind, "creator" | "automatic"));
        let (audio, _) =
            media::yt_audio(&dir, tool, &page, "story", None, true, &mut |_| {}).await?;
        assert!(audio.metadata()?.len() > 1024);
        let c = db::open(&dir.join("test.db"))?;
        let lesson = db::NewLesson {
            lang: "it".into(),
            title: e["title"].as_str().unwrap().into(),
            collection: "Stories by Cecilia Sala".into(),
            kind: "audio".into(),
            source: page.clone(),
            text: body,
            media_path: Some(audio.display().to_string()),
            timings: Some(timings.clone()),
            video_path: None,
        };
        let id = db::lesson_create(&c, &lesson)?;
        db::lesson_set_timings(&c, id, &timings, db::TIMING_LINES)?;
        assert_eq!(db::lesson_links(&c, "it")?[0].source, page);
        let next =
            listing(&channel(&dir, tool, url, 8, None).await?).map_err(anyhow::Error::msg)?;
        assert!(next["episodes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|other| other["id"] != e["id"]));
        println!("{page} {kind} {} words", words.len());
        Ok(())
    }
    .await;
    let _ = std::fs::remove_dir_all(dir);
    result
}

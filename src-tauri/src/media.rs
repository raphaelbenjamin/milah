//! Import audio et vidéo : copie dans la bibliothèque, transcription locale
//! par le processus `milah-whisper`, construction du texte et des horodatages.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::text;

#[derive(Deserialize, Debug)]
pub struct WWord {
    pub w: String,
    pub t0: f64,
    pub t1: f64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ImportEvent {
    Stage { stage: String },
    Progress { value: f64 },
}

pub fn media_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("media")
}

pub fn sidecar_path() -> Result<PathBuf> {
    let exe = std::env::current_exe()?;
    let dir = exe.parent().ok_or_else(|| anyhow!(crate::i18n::t("dossier de l'application introuvable", "application folder not found")))?;
    let name = if cfg!(windows) { "milah-whisper.exe" } else { "milah-whisper" };
    let p = dir.join(name);
    if p.exists() {
        return Ok(p);
    }
    Err(anyhow!(crate::i18n::t("le composant de transcription est absent de l'application", "the transcription component is missing from the app")))
}

/// Durée d'un son ou d'une vidéo, lue dans le fichier ; à défaut (Windows : MP3,
/// WebM), la fin du dernier mot minuté, un peu courte mais juste à la minute.
pub fn duration_of(path: &Path, last_word_end: Option<f64>) -> Option<f64> {
    crate::compress::duration(path).or(last_word_end).filter(|d| d.is_finite() && *d > 0.0).map(|d| (d * 10.0).round() / 10.0)
}

/// Copie le fichier dans la bibliothèque de Milah et renvoie son nouveau chemin.
pub fn store_media(data_dir: &Path, src: &Path) -> Result<PathBuf> {
    let dir = media_dir(data_dir);
    std::fs::create_dir_all(&dir)?;
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("bin").to_lowercase();
    let name = format!("{}.{}", import_file_id()?, ext);
    let dst = dir.join(name);
    if let Err(error) = std::fs::copy(src, &dst) {
        let _ = std::fs::remove_file(&dst);
        return Err(error.into());
    }
    Ok(dst)
}

fn import_file_id() -> Result<String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|error| anyhow!("{error}"))?;
    Ok(hex::encode(bytes))
}

/// Normalize containers that the system webview may be unable to play.
pub async fn prepare_subtitled_media(
    data_dir: &Path,
    src: &Path,
    on_stage: impl Fn(&str),
) -> Result<PathBuf> {
    let ext = src.extension().and_then(|ext| ext.to_str()).unwrap_or_default();
    if !cfg!(target_os = "macos") || !["webm", "mkv"].iter().any(|kind| ext.eq_ignore_ascii_case(kind)) {
        on_stage("copy");
        let (dir, src) = (data_dir.to_owned(), src.to_owned());
        return tokio::task::spawn_blocking(move || store_media(&dir, &src)).await?;
    }

    on_stage("video");
    let ffmpeg = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"]
        .into_iter()
        .find(|path| Path::new(path).is_file())
        .unwrap_or("ffmpeg");
    let dir = media_dir(data_dir);
    tokio::fs::create_dir_all(&dir).await?;
    let id = import_file_id()?;
    let draft = dir.join(format!("{id}.light-tmp.mp4"));
    let dest = dir.join(format!("{id}.mp4"));
    let result = async {
        let encode = |codec: &[&str]| {
            let mut cmd = crate::proc::tokio_command(ffmpeg);
            cmd.args(["-nostdin", "-y", "-hide_banner", "-loglevel", "error", "-xerror", "-threads", "2", "-i"])
                .arg(src)
                .args(["-map", "0:V:0", "-map", "0:a:0?", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2"])
                .args(codec)
                .args(["-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"])
                .arg(&draft)
                .kill_on_drop(true);
            cmd
        };
        let hardware = encode(&["-c:v", "h264_videotoolbox", "-q:v", "65"])
            .output().await.map_err(|error| {
                if error.kind() == std::io::ErrorKind::NotFound {
                    anyhow!(crate::i18n::t("Installez FFmpeg pour importer les vidéos WebM ou MKV, ou utilisez un fichier MP4.", "Install FFmpeg to import WebM or MKV videos, or use an MP4 file."))
                } else {
                    error.into()
                }
            })?;
        if !hardware.status.success() {
            let software = encode(&["-c:v", "libx264", "-threads:v", "2", "-preset", "veryfast", "-crf", "21"]).output().await?;
            if !software.status.success() {
                let detail = String::from_utf8_lossy(&software.stderr);
                return Err(anyhow!("{}: {}", crate::i18n::t("Impossible de préparer la vidéo", "Couldn’t prepare the video"), detail.trim()));
            }
        }
        tokio::fs::rename(&draft, &dest).await?;
        Ok(dest)
    }.await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(&draft).await;
    }
    result
}

/// Transcrit avec Whisper (processus `milah-whisper`). `pcm_out` : y enregistre
/// aussi le son décodé (mono, 16 kHz, f32), pour Qwen3-ASR.
pub async fn transcribe(
    model: &Path,
    media: &Path,
    lang: &str,
    pcm_out: Option<&Path>,
    on_event: impl FnMut(ImportEvent),
) -> Result<Vec<WWord>> {
    // iPhone et iPad : Whisper dans l'app (whisper.rs), le son décodé par AVFoundation
    #[cfg(target_os = "ios")]
    return transcribe_inapp(model, media, lang, pcm_out, on_event).await;
    #[cfg(not(target_os = "ios"))]
    return transcribe_sidecar(model, media, lang, pcm_out, None, on_event).await;
}

/// Whisper par le programme à part `milah-whisper` (Mac et Windows).
#[cfg(not(target_os = "ios"))]
async fn transcribe_sidecar(model: &Path, media: &Path, lang: &str, pcm_out: Option<&Path>, clip: Option<(f64, f64)>, mut on_event: impl FnMut(ImportEvent)) -> Result<Vec<WWord>> {
    let bin = sidecar_path()?;
    crate::ai::cpu_check()?;
    let mut cmd = crate::proc::tokio_command(bin);
    cmd.arg(model).arg(media).arg(lang);
    if let Some(p) = pcm_out {
        cmd.arg("--pcm").arg(p);
    }
    if let Some((start, end)) = clip {
        cmd.arg("--clip").arg(start.to_string()).arg(end.to_string());
    }
    // Windows : le processeur seul, si l'apprenant l'a choisi (Réglages › IA)
    if !crate::ai::gpu_wanted() {
        cmd.arg("--cpu");
    }
    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()?;
    let stdout = child.stdout.take().ok_or_else(|| anyhow!(crate::i18n::t("sortie indisponible", "output unavailable")))?;
    let mut lines = BufReader::new(stdout).lines();
    let mut result: Option<Vec<WWord>> = None;
    let mut error: Option<String> = None;
    while let Some(line) = lines.next_line().await? {
        let v: serde_json::Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(_) => continue,
        };
        match v["type"].as_str() {
            Some("stage") => on_event(ImportEvent::Stage { stage: v["stage"].as_str().unwrap_or("").to_string() }),
            Some("progress") => on_event(ImportEvent::Progress { value: v["value"].as_f64().unwrap_or(0.0) }),
            Some("done") => {
                result = Some(serde_json::from_value(v["words"].clone()).unwrap_or_default());
            }
            Some("error") => error = Some(v["message"].as_str().unwrap_or(crate::i18n::t("erreur inconnue", "unknown error")).to_string()),
            _ => {}
        }
    }
    let _ = child.wait().await;
    if let Some(e) = error {
        return Err(anyhow!(e));
    }
    result.ok_or_else(|| anyhow!(crate::i18n::t("la transcription s'est arrêtée sans résultat", "the transcription stopped without a result")))
}

/// Whisper dans l'app (iPhone et iPad) : mêmes étapes et même résultat que `milah-whisper`.
#[cfg(target_os = "ios")]
async fn transcribe_inapp(model: &Path, media: &Path, lang: &str, pcm_out: Option<&Path>, mut on_event: impl FnMut(ImportEvent)) -> Result<Vec<WWord>> {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    on_event(ImportEvent::Stage { stage: "decode".into() });
    let src = media.to_path_buf();
    let audio = tokio::task::spawn_blocking(move || crate::compress::pcm_mono(&src, 16_000.0)).await??;
    if audio.is_empty() {
        return Err(anyhow!(crate::i18n::t("le fichier ne contient pas de son exploitable", "the file contains no usable sound")));
    }
    if let Some(out) = pcm_out {
        let bytes: Vec<u8> = audio.iter().flat_map(|x| x.to_le_bytes()).collect();
        tokio::fs::write(out, bytes).await?;
    }
    on_event(ImportEvent::Stage { stage: "model".into() });
    on_event(ImportEvent::Stage { stage: "transcribe".into() });
    // le travail s'arrête si l'import est abandonné (la tâche qui attend disparaît)
    struct Stop(Arc<AtomicBool>);
    impl Drop for Stop {
        fn drop(&mut self) {
            self.0.store(true, Ordering::Relaxed);
        }
    }
    let cancel = Arc::new(AtomicBool::new(false));
    let _stop = Stop(cancel.clone());
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<f64>();
    let (model, lang) = (model.to_path_buf(), lang.to_string());
    let mut job = tokio::task::spawn_blocking(move || crate::whisper::transcribe(&model, &audio, &lang, crate::ai::gpu_wanted(), &cancel, |p| {
        let _ = tx.send(p);
    }));
    let words = loop {
        tokio::select! {
            Some(p) = rx.recv() => on_event(ImportEvent::Progress { value: p }),
            r = &mut job => break r??,
        }
    };
    Ok(words.into_iter().map(|w| WWord { w: w.w, t0: w.t0, t1: w.t1 }).collect())
}

/// Assemble le texte et les horodatages par mot : [[début, fin, t0, t1], …]
/// (positions en unités UTF-16 dans le texte final).
pub fn build_transcript(words: &[WWord]) -> (String, String) {
    let mut text = String::new();
    let mut len16 = 0usize;
    let mut timings: Vec<[f64; 4]> = Vec::new();
    let mut prev_end = 0.0f64;
    for (i, w) in words.iter().enumerate() {
        let raw = w.w.replace('\n', " ");
        let word = raw.trim();
        if word.is_empty() {
            continue;
        }
        let glue_left = raw.starts_with(' ') || i == 0;
        let ends_sentence = text.trim_end().ends_with(['.', '!', '?', '…', '。', '！', '？']);
        if !text.is_empty() {
            if w.t0 - prev_end > 1.6 && ends_sentence {
                text.push_str("\n\n");
                len16 += 2;
            } else if glue_left {
                text.push(' ');
                len16 += 1;
            }
        }
        let s = len16;
        text.push_str(word);
        len16 += word.encode_utf16().count();
        timings.push([s as f64, len16 as f64, (w.t0 * 100.0).round() / 100.0, (w.t1 * 100.0).round() / 100.0]);
        prev_end = w.t1;
    }
    (text, serde_json::to_string(&timings).unwrap_or_else(|_| "[]".into()))
}

/// Qui écrit le texte d'une transcription, plus juste que Whisper (qui garde
/// le minutage des mots).
pub enum Writer {
    /// Qwen3-ASR par llama.cpp : modèle et partie audio
    Qwen { model: PathBuf, mmproj: PathBuf },
    /// Parakeet par le moteur sherpa-onnx : dossier du modèle
    Parakeet { data_dir: PathBuf, model: PathBuf },
}

impl Writer {
    fn name(&self) -> &'static str {
        match self {
            Writer::Qwen { .. } => "Qwen3-ASR",
            Writer::Parakeet { .. } => "Parakeet",
        }
    }
}

/// Texte et horodatages d'une leçon à partir d'un son. Whisper repère chaque
/// mot dans le temps (et décode le son) ; si un `writer` est fourni (Qwen3-ASR
/// ou Parakeet), il écrit le texte, plus juste, sur lequel le minutage de
/// Whisper est recalé. Le texte est ensuite aéré comme sur LingQ.
/// `reference` : un texte déjà écrit (article, transcription officielle d'une
/// page), gardé tel quel si le son le suit ; sinon, transcription comme d'habitude.
pub async fn lesson_transcript(
    engine: &crate::ai::Engine,
    whisper: &Path,
    writer: Option<Writer>,
    media: &Path,
    lang: &str,
    reference: Option<&str>,
    mut on_event: impl FnMut(ImportEvent),
) -> Result<(String, String)> {
    let pcm = writer.as_ref().map(|_| std::env::temp_dir().join(format!("milah-{}.pcm", new_stem())));
    let heard = transcribe(whisper, media, lang, pcm.as_deref(), |e| {
        // avec Qwen3-ASR ou Parakeet, Whisper ne fait plus que repérer les mots dans le temps
        let e = match e {
            ImportEvent::Stage { stage } if stage == "transcribe" && writer.is_some() => ImportEvent::Stage { stage: "timing".into() },
            e => e,
        };
        on_event(e);
    })
    .await;
    let words = match heard {
        Ok(w) => collapse_word_loops(w, lang),
        Err(e) => {
            if let Some(p) = &pcm {
                let _ = std::fs::remove_file(p);
            }
            return Err(e);
        }
    };
    if let Some(r) = reference {
        let (r_timings, found) = align_timings(r, lang, &words);
        // même garde-fou que pour Qwen3-ASR : la moitié des mots au moins doit s'entendre
        if found >= 0.5 {
            if let Some(p) = &pcm {
                let _ = std::fs::remove_file(p);
            }
            return Ok((r.to_string(), r_timings));
        }
        eprintln!("texte de la page écarté : {:.0} % des mots retrouvés", found * 100.0);
    }
    let (mut text, mut timings) = build_transcript(&words);
    if lang == "zh" {
        text = full_width(&text);
    }
    if text::unspaced(lang) {
        // les fragments de Whisper ne sont pas des mots : un instant par mot de la leçon
        let (t, found) = align_timings(&text, lang, &words);
        if found > 0.0 {
            timings = t;
        }
    }
    if let (Some(writer), Some(pcm)) = (writer, pcm) {
        on_event(ImportEvent::Stage { stage: "text".into() });
        let stop = std::sync::atomic::AtomicBool::new(false);
        let written = match read_pcm(&pcm) {
            Err(e) => Err(e),
            Ok(samples) => match &writer {
                Writer::Qwen { model, mmproj } => tokio::task::block_in_place(|| {
                    crate::asr::transcribe(engine, model, mmproj, &samples, lang, &stop, |p| {
                        on_event(ImportEvent::Progress { value: p });
                    })
                }),
                Writer::Parakeet { data_dir, model } => {
                    crate::parakeet::transcribe(data_dir, model, &samples, &stop, |p| {
                        on_event(ImportEvent::Progress { value: p });
                    })
                    .await
                }
            },
        };
        let _ = std::fs::remove_file(&pcm);
        match written {
            Ok(t) if !t.trim().is_empty() => {
                // Qwen3-ASR oublie parfois de ponctuer la parole spontanée : Whisper comble
                let t = borrow_punctuation(&collapse_loops(&t, lang), lang, &words);
                let (t_timings, found) = align_timings(&t, lang, &words);
                // garde-fou : un texte qui ne ressemble pas à ce qu'a entendu Whisper est écarté
                if found >= 0.5 {
                    text = t;
                    timings = t_timings;
                } else {
                    eprintln!("{} écarté : {:.0} % des mots retrouvés", writer.name(), found * 100.0);
                }
            }
            Ok(_) => {}
            // Whisper seul plutôt qu'un échec : la leçon se crée quand même
            Err(e) => eprintln!("{} indisponible : {e}", writer.name()),
        }
    }
    Ok(airy(&text, lang, &timings))
}

/// Chinois : Whisper ponctue à l'occidentale (« , » « ? ») ; après un idéogramme, la
/// ponctuation pleine chasse (« ， » « ？ »), de même longueur en UTF-16 : les positions
/// des mots ne bougent pas.
fn full_width(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 16);
    let mut prev = ' ';
    for c in text.chars() {
        let w = match c {
            ',' if text::is_han(prev) => '，',
            '?' if text::is_han(prev) => '？',
            '!' if text::is_han(prev) => '！',
            ':' if text::is_han(prev) => '：',
            ';' if text::is_han(prev) => '；',
            _ => c,
        };
        out.push(w);
        prev = c;
    }
    out
}

/// Son décodé par `milah-whisper --pcm` (mono, 16 kHz, f32 petit-boutiste).
pub fn read_pcm(path: &Path) -> Result<Vec<f32>> {
    let bytes = std::fs::read(path)?;
    Ok(bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect())
}

// ---------- paragraphes compacts et naturels pour les transcriptions ----------

/// Taille cible d'un paragraphe (plusieurs phrases regroupées, lecture dense).
const PARA_TARGET_WORDS: usize = 65;
/// Taille maximale d'un paragraphe (ou d'un passage peu ponctué avant coupure).
const PARA_MAX_WORDS: usize = 95;
/// Nombre minimal de mots avant qu'une pause parlée n'ouvre un nouveau paragraphe.
const PARA_PAUSE_MIN_WORDS: usize = 28;
/// Pause parlée (secondes) marquant naturellement un changement de paragraphe.
const PARA_PAUSE_SECS: f64 = 1.4;
/// Évite de laisser une dernière phrase isolée trop courte.
const PARA_ORPHAN_WORDS: usize = 18;
/// Taille minimale d'un morceau lorsqu'une phrase sans ponctuation est coupée.
const PARA_MIN_PART: usize = 8;

/// Regroupe les phrases d'une transcription en paragraphes compacts et naturels
/// (~65–95 mots, ou coupure sur une pause parlée >= 1,4 s après >= 28 mots).
/// Les passages sans ponctuation dépassant `PARA_MAX_WORDS` sont coupés à leur
/// plus longue pause (à défaut après une virgule). Les horodatages
/// [[début, fin, t0, t1], …] suivent le texte (positions UTF-16).
pub fn airy(text: &str, lang: &str, timings: &str) -> (String, String) {
    let times: Vec<[f64; 4]> = serde_json::from_str(timings).unwrap_or_default();
    let words: Vec<text::Token> = text::tokenize(text, lang).into_iter().filter(|t| t.w).collect();
    let n = words.len();
    if n < 2 {
        return (text.trim().to_string(), timings.to_string());
    }
    let byte_at = byte_positions(text);
    let byte = |p: usize| byte_at[p.min(byte_at.len() - 1)];
    let when: HashMap<usize, (f64, f64)> = times.iter().map(|t| (t[0] as usize, (t[2], t[3]))).collect();
    let wt: Vec<Option<(f64, f64)>> = words.iter().map(|w| when.get(&w.s).copied()).collect();
    // ce qui sépare le mot k du suivant : espaces et ponctuation
    let gap = |k: usize| &text[byte(words[k].e)..byte(words[k + 1].s)];
    let ends_sentence = |g: &str| g.contains(['.', '!', '?', '…', '。', '！', '？']);

    // 1. découpe initiale en phrases (un saut de paragraphe existant compte aussi)
    let mut sentences: Vec<(usize, usize)> = Vec::new();
    let mut a = 0;
    for k in 0..n - 1 {
        let g = gap(k);
        if ends_sentence(g) || g.contains('\n') {
            sentences.push((a, k));
            a = k + 1;
        }
    }
    sentences.push((a, n - 1));

    // 2. les passages trop longs sans ponctuation sont coupés à leur meilleure pause/virgule
    let score = |k: usize| {
        let pause = match (wt[k], wt[k + 1]) {
            (Some(x), Some(y)) => (y.0 - x.1).max(0.0),
            _ => 0.0,
        };
        let comma = if gap(k).contains([',', ';', ':', '–', '—', '，', '、', '；', '：']) { 0.25 } else { 0.0 };
        pause + comma
    };
    let mut units: Vec<(usize, usize)> = Vec::new();
    let mut todo: Vec<(usize, usize)> = sentences.into_iter().rev().collect();
    while let Some((a, b)) = todo.pop() {
        if b + 1 - a <= PARA_MAX_WORDS {
            units.push((a, b));
            continue;
        }
        // la meilleure coupure ; à égalité, la plus proche du milieu
        let mid = (a + b) as f64 / 2.0;
        let k = (a + PARA_MIN_PART - 1..=b - PARA_MIN_PART)
            .max_by(|&x, &y| (score(x), -(x as f64 - mid).abs()).partial_cmp(&(score(y), -(y as f64 - mid).abs())).unwrap_or(std::cmp::Ordering::Equal))
            .unwrap_or((a + b) / 2);
        todo.push((k + 1, b));
        todo.push((a, k));
    }

    // 3. regroupe les phrases consécutives en paragraphes compacts (~65–95 mots)
    let mut paras: Vec<(usize, usize)> = Vec::new();
    for (ua, ub) in units {
        match paras.last_mut() {
            None => paras.push((ua, ub)),
            Some(cur) => {
                let cur_len = cur.1 + 1 - cur.0;
                let next_len = ub + 1 - ua;
                let pause = match (wt[cur.1], wt[ua]) {
                    (Some(x), Some(y)) => (y.0 - x.1).max(0.0),
                    _ => 0.0,
                };
                let should_break = cur_len >= PARA_TARGET_WORDS
                    || (pause >= PARA_PAUSE_SECS && cur_len >= PARA_PAUSE_MIN_WORDS)
                    || (cur_len >= 12 && cur_len + next_len > PARA_MAX_WORDS);
                if should_break {
                    paras.push((ua, ub));
                } else {
                    cur.1 = ub;
                }
            }
        }
    }
    if paras.len() >= 2 {
        let last = *paras.last().unwrap();
        let prev = paras[paras.len() - 2];
        let last_len = last.1 + 1 - last.0;
        let prev_len = prev.1 + 1 - prev.0;
        if last_len < PARA_ORPHAN_WORDS && prev_len + last_len <= PARA_MAX_WORDS + 20 {
            paras.pop();
            paras.last_mut().unwrap().1 = last.1;
        }
    }
    let breaks: std::collections::HashSet<usize> = paras.iter().map(|p| p.1).filter(|&b| b + 1 < n).collect();

    // 4. le texte, recomposé, et la nouvelle place de chaque mot
    let mut out = Utf16Text::default();
    out.push(text[..byte(words[0].s)].trim_start());
    let mut place: HashMap<usize, (usize, usize)> = HashMap::new();
    for k in 0..n {
        let start = out.len16;
        out.push(&text[byte(words[k].s)..byte(words[k].e)]);
        place.insert(words[k].s, (start, out.len16));
        if k + 1 == n {
            break;
        }
        let g = gap(k);
        if breaks.contains(&k) {
            // ponctuation collée au mot, saut de paragraphe, puis ce qui ouvre la phrase suivante
            match g.find(char::is_whitespace) {
                Some(i) => {
                    out.push(&g[..i]);
                    out.push("\n\n");
                    out.push(g[i..].trim_start());
                }
                None => {
                    out.push(g);
                    out.push("\n\n");
                }
            }
        } else if g.contains('\n') {
            // ancien saut de paragraphe, devenu inutile : une simple espace (aucune en
            // japonais et en chinois)
            let sep = if text::unspaced(lang) { "" } else { " " };
            let joined = g.split_whitespace().collect::<Vec<_>>().join(sep);
            out.push(&joined);
            if g.ends_with(char::is_whitespace) {
                out.push(sep);
            }
        } else {
            out.push(g);
        }
    }
    out.push(text[byte(words[n - 1].e)..].trim_end());
    let moved: Vec<[f64; 4]> = times
        .iter()
        .filter_map(|t| place.get(&(t[0] as usize)).map(|&(s, e)| [s as f64, e as f64, t[2], t[3]]))
        .collect();
    (out.text, serde_json::to_string(&moved).unwrap_or_else(|_| "[]".into()))
}

/// Texte en construction, avec sa longueur en unités UTF-16 (celles de l'interface).
#[derive(Default)]
struct Utf16Text {
    text: String,
    len16: usize,
}

impl Utf16Text {
    fn push(&mut self, s: &str) {
        self.text.push_str(s);
        self.len16 += s.encode_utf16().count();
    }
}

/// Position en octets de chaque unité UTF-16 du texte (et de sa fin).
fn byte_positions(text: &str) -> Vec<usize> {
    let mut byte_at: Vec<usize> = Vec::with_capacity(text.len() + 1);
    for (i, c) in text.char_indices() {
        byte_at.extend(std::iter::repeat_n(i, c.len_utf16()));
    }
    byte_at.push(text.len());
    byte_at
}

// ---------- boucles ----------

/// Répétitions en boucle d'une transcription (« oh oh oh… » des centaines de
/// fois sur une musique de fin) : une suite de 1 à 8 mots redite au moins 5 fois
/// de suite (8 pour un seul mot). Renvoie les intervalles [début, fin) à
/// retirer : tout sauf la première occurrence.
fn loops(keys: &[String]) -> Vec<(usize, usize)> {
    let n = keys.len();
    let mut out = Vec::new();
    let mut i = 0;
    'scan: while i < n {
        for k in 1..=8 {
            let need = if k == 1 { 8 } else { 5 };
            if i + k * need > n {
                continue;
            }
            let mut r = 1;
            while i + (r + 1) * k <= n && keys[i + r * k..i + (r + 1) * k] == keys[i..i + k] {
                r += 1;
            }
            if r >= need {
                out.push((i + k, i + r * k));
                i += r * k;
                continue 'scan;
            }
        }
        i += 1;
    }
    out
}

/// Le texte sans ses boucles (voir `loops`) : de la fin de la première
/// occurrence à la fin de la dernière, tout disparaît.
pub fn collapse_loops(text: &str, lang: &str) -> String {
    let toks: Vec<text::Token> = text::tokenize(text, lang).into_iter().filter(|t| t.w).collect();
    let cut = loops(&toks.iter().map(|t| t.k.clone()).collect::<Vec<_>>());
    if cut.is_empty() {
        return text.to_string();
    }
    let byte_at = byte_positions(text);
    let byte = |p: usize| byte_at[p.min(byte_at.len() - 1)];
    let mut out = String::with_capacity(text.len());
    let mut from = 0;
    for (a, b) in cut {
        out.push_str(&text[from..byte(toks[a - 1].e)]);
        from = byte(toks[b - 1].e);
    }
    out.push_str(&text[from..]);
    out
}

/// Les mots entendus par Whisper, sans leurs boucles.
pub fn collapse_word_loops(words: Vec<WWord>, lang: &str) -> Vec<WWord> {
    let keys: Vec<String> = words.iter().map(|w| text::word_keys(w.w.trim(), lang).join(" ")).collect();
    let cut = loops(&keys);
    if cut.is_empty() {
        return words;
    }
    words.into_iter().enumerate().filter(|(i, _)| !cut.iter().any(|&(a, b)| (a..b).contains(i))).map(|(_, w)| w).collect()
}

// ---------- ponctuation oubliée ----------

/// Au-delà, une suite de mots sans fin de phrase est une ponctuation oubliée :
/// Qwen3-ASR écrit parfois la parole spontanée sans un point pendant des
/// minutes (509 mots d'affilée sur une conversation d'Easy Italian), là où
/// Whisper ponctue (38 mots au plus pour la même vidéo).
pub const RUN_ON_WORDS: usize = 40;

/// Ponctuation que Whisper prête à la transcription.
const PUNCT: &[char] = &['.', ',', ';', ':', '!', '?', '…', '。', '，', '、', '！', '？', '।', '؟', '،'];

/// Ponctuation de fin de phrase (sans le retour à la ligne de `text::ends_sentence`).
fn closes_sentence(g: &str) -> bool {
    g.contains(['.', '!', '?', '…', ';', '。', '！', '？', '।', '؟'])
}

/// Saut de paragraphe : la mise en page aérée en met au milieu des phrases trop longues.
fn paragraph_break(g: &str) -> bool {
    g.matches('\n').count() >= 2
}

/// Ce qui sépare deux mots termine-t-il une suite ? Une fin de phrase, ou un
/// simple retour à la ligne (vers d'une chanson, titre) ; un saut de paragraphe, non.
fn ends_run(g: &str) -> bool {
    closes_sentence(g) || g.matches('\n').count() == 1
}

/// Plus longue suite de mots sans fin de phrase (miroir de `longestRun` dans tokenize.ts).
pub fn longest_run(text: &str, lang: &str) -> usize {
    let (mut best, mut run, mut gap) = (0, 0, String::new());
    for t in text::tokenize(text, lang) {
        if t.w {
            if run > 0 && ends_run(&gap) {
                best = best.max(run);
                run = 0;
            }
            run += 1;
            gap.clear();
        } else {
            gap.push_str(&t.t);
        }
    }
    best.max(run)
}

/// Ponctuation qui termine un mot de Whisper (« facile. » → « . »).
fn trailing_punct(w: &str) -> &str {
    let w = w.trim_end();
    &w[w.trim_end_matches(PUNCT).len()..]
}

/// Le mot avec sa majuscule, si sa clé reste la même (le vocabulaire n'en voit
/// rien) ; en turc, « i » se garde de devenir un « I » sans point.
fn capitalized(w: &str, lang: &str) -> String {
    let mut cs = w.chars();
    let Some(c) = cs.next() else { return String::new() };
    if !c.is_lowercase() || (lang == "tr" && c == 'i') {
        return w.to_string();
    }
    let up: String = c.to_uppercase().chain(cs).collect();
    if text::normalize_for(&up, lang) == text::normalize_for(w, lang) {
        up
    } else {
        w.to_string()
    }
}

/// Reprend la ponctuation de Whisper dans les longs passages qu'une
/// transcription a laissés sans fin de phrase : aux mêmes mots (alignement de
/// `align_keys`), ses points, virgules et points d'interrogation, et la
/// majuscule de la phrase qui suit. Les mots et leurs clés ne changent pas ;
/// ailleurs, le texte reste tel quel. Dans ces passages, un saut de paragraphe
/// (mise en page aérée d'une phrase sans fin) redevient une espace.
pub fn borrow_punctuation(text: &str, lang: &str, words: &[WWord]) -> String {
    let toks: Vec<text::Token> = text::tokenize(text, lang).into_iter().filter(|t| t.w).collect();
    let n = toks.len();
    if n < 2 {
        return text.to_string();
    }
    let byte_at = byte_positions(text);
    let byte = |p: usize| byte_at[p.min(byte_at.len() - 1)];
    // ce qui suit le mot k : jusqu'au mot suivant, ou la fin du texte
    let gap = |k: usize| if k + 1 < n { &text[byte(toks[k].e)..byte(toks[k + 1].s)] } else { &text[byte(toks[k].e)..] };
    let mut long = vec![false; n];
    let mut a = 0;
    for k in 0..n {
        if k + 1 == n || ends_run(gap(k)) {
            if k + 1 - a > RUN_ON_WORDS {
                long[a..=k].fill(true);
            }
            a = k + 1;
        }
    }
    if !long.contains(&true) {
        return text.to_string();
    }
    let heard = heard_keys(words, lang);
    let ka: Vec<String> = toks.iter().map(|t| t.k.clone()).collect();
    let kb: Vec<String> = heard.iter().map(|h| h.k.clone()).collect();
    let mut punct: Vec<&str> = vec![""; n];
    for (i, j) in align_keys(&ka, &kb) {
        if long[i] {
            punct[i] = &heard[j].punct;
        }
    }
    // saut de paragraphe au milieu d'une phrase : une simple espace
    let spaced = |g: &str| {
        if !paragraph_break(g) || closes_sentence(g) {
            return g.to_string();
        }
        let mut s = String::new();
        for c in g.chars() {
            if !c.is_whitespace() {
                s.push(c);
            } else if !s.ends_with(' ') {
                s.push(' ');
            }
        }
        s
    };
    let mut out = String::with_capacity(text.len() + n * 2);
    out.push_str(&text[..byte(toks[0].s)]);
    let mut capital = false;
    for k in 0..n {
        // une phrase commence : après la ponctuation reprise, ou en tête d'un passage
        // (Qwen3-ASR met parfois un point sans majuscule entre deux morceaux)
        capital |= long[k] && (k == 0 || closes_sentence(gap(k - 1)));
        let w = &text[byte(toks[k].s)..byte(toks[k].e)];
        out.push_str(&if capital { capitalized(w, lang) } else { w.to_string() });
        capital = false;
        let (g, p) = (gap(k), punct[k]);
        if !long[k] {
            out.push_str(g);
        } else if !p.is_empty() && g.trim().is_empty() {
            out.push_str(p);
            out.push_str(&spaced(g));
            capital = closes_sentence(p);
        } else if closes_sentence(p) && matches!(g.trim(), "," | "，" | "،") {
            // une virgule là où Whisper entend la fin d'une phrase
            out.push_str(p);
            out.push_str(&spaced(g.trim_start_matches([',', '，', '،'])));
            capital = true;
        } else {
            out.push_str(&spaced(g));
        }
    }
    out
}

// ---------- recalage sur un texte existant ----------

fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

/// Mot entendu, redécoupé comme le texte de Milah.
struct Heard {
    k: String,
    t0: f64,
    t1: f64,
    /// ponctuation qui suit le mot de Whisper (portée par sa dernière partie)
    punct: String,
}

/// Mots entendus, redécoupés comme le texte de Milah (élisions comprises),
/// la durée d'un mot coupé étant répartie au prorata de la longueur.
fn heard_keys(words: &[WWord], lang: &str) -> Vec<Heard> {
    if text::unspaced(lang) {
        return heard_unspaced(words, lang);
    }
    let mut out = Vec::new();
    for w in words {
        let parts: Vec<text::Token> = text::tokenize(w.w.trim(), lang).into_iter().filter(|t| t.w).collect();
        let total: usize = parts.iter().map(|p| p.e - p.s).sum();
        let mut at = w.t0;
        for (i, p) in parts.iter().enumerate() {
            let d = if total > 0 { (w.t1 - w.t0).max(0.0) * (p.e - p.s) as f64 / total as f64 } else { 0.0 };
            let punct = if i + 1 == parts.len() { trailing_punct(&w.w).to_string() } else { String::new() };
            out.push(Heard { k: p.k.clone(), t0: at, t1: at + d, punct });
            at += d;
        }
    }
    out
}

/// Japonais, chinois : rien ne sépare les mots dans ce qu'entend Whisper (un fragment
/// peut finir au milieu d'un mot). Tout est mis bout à bout, puis redécoupé d'un seul
/// tenant comme le texte de la leçon (jieba voit la phrase entière) ; chaque caractère
/// garde l'instant de son fragment, réparti au prorata.
fn heard_unspaced(words: &[WWord], lang: &str) -> Vec<Heard> {
    let mut all = String::new();
    // instants de chaque unité UTF-16 de `all`
    let mut at: Vec<(f64, f64)> = Vec::new();
    for w in words {
        // la ponctuation ne prend pas de temps
        let n = w.w.chars().filter(|c| c.is_alphanumeric()).count().max(1);
        let d = (w.t1 - w.t0).max(0.0) / n as f64;
        let mut k = 0usize;
        for c in w.w.chars() {
            let span = (w.t0 + d * k as f64, w.t0 + d * (k + 1) as f64);
            if c.is_alphanumeric() {
                k += 1;
            }
            all.push(c);
            at.extend(std::iter::repeat_n(span, c.len_utf16()));
        }
    }
    let toks = text::tokenize(&all, lang);
    let byte_at = byte_positions(&all);
    let mut out = Vec::new();
    for (i, t) in toks.iter().enumerate() {
        if !t.w {
            continue;
        }
        // ponctuation qui suit, jusqu'au mot suivant
        let next = toks[i + 1..].iter().find(|x| x.w).map_or(all.len(), |x| byte_at[x.s]);
        let gap = &all[byte_at[t.e]..next];
        out.push(Heard { k: t.k.clone(), t0: at[t.s].0, t1: at[t.e - 1].1, punct: trailing_punct(gap).to_string() });
    }
    out
}

/// Plus longue sous-suite croissante (en j) d'ancres triées par i.
fn longest_increasing(v: &[(usize, usize)]) -> Vec<(usize, usize)> {
    let mut tails: Vec<usize> = Vec::new();
    let mut prev = vec![usize::MAX; v.len()];
    for (k, &(_, j)) in v.iter().enumerate() {
        let pos = tails.partition_point(|&t| v[t].1 < j);
        if pos > 0 {
            prev[k] = tails[pos - 1];
        }
        if pos == tails.len() {
            tails.push(k);
        } else {
            tails[pos] = k;
        }
    }
    let mut out = Vec::new();
    let mut k = tails.last().copied();
    while let Some(x) = k {
        out.push(v[x]);
        k = (prev[x] != usize::MAX).then_some(prev[x]);
    }
    out.reverse();
    out
}

/// Plus longue sous-suite commune entre a[a0..a1] et b[b0..b1].
fn common_into(a: &[String], b: &[String], (a0, a1): (usize, usize), (b0, b1): (usize, usize), out: &mut Vec<(usize, usize)>) {
    let (n, m) = (a1.saturating_sub(a0), b1.saturating_sub(b0));
    // trop long sans ancre : ces mots seront interpolés
    if n == 0 || m == 0 || n * m > 4_000_000 {
        return;
    }
    let at = |i: usize, j: usize| i * (m + 1) + j;
    let mut dp = vec![0u16; (n + 1) * (m + 1)];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            dp[at(i, j)] = if a[a0 + i] == b[b0 + j] { dp[at(i + 1, j + 1)] + 1 } else { dp[at(i + 1, j)].max(dp[at(i, j + 1)]) };
        }
    }
    let (mut i, mut j) = (0, 0);
    while i < n && j < m {
        if a[a0 + i] == b[b0 + j] {
            out.push((a0 + i, b0 + j));
            i += 1;
            j += 1;
        } else if dp[at(i + 1, j)] >= dp[at(i, j + 1)] {
            i += 1;
        } else {
            j += 1;
        }
    }
}

/// Couples (i, j) croissants de mots identiques entre le texte (a) et ce qui
/// est entendu (b) : des ancres sûres d'abord (suites de trois mots présentes
/// une seule fois de chaque côté), puis l'alignement fin entre deux ancres.
pub fn align_keys(a: &[String], b: &[String]) -> Vec<(usize, usize)> {
    use std::collections::HashMap;
    fn grams(v: &[String]) -> HashMap<(&str, &str, &str), (u32, usize)> {
        let mut m = HashMap::new();
        for i in 0..v.len().saturating_sub(2) {
            let e = m.entry((v[i].as_str(), v[i + 1].as_str(), v[i + 2].as_str())).or_insert((0, i));
            e.0 += 1;
        }
        m
    }
    let (ga, gb) = (grams(a), grams(b));
    let mut anchors: Vec<(usize, usize)> = ga
        .iter()
        .filter_map(|(k, &(n, i))| {
            let &(nb, j) = gb.get(k)?;
            (n == 1 && nb == 1).then_some((i, j))
        })
        .collect();
    anchors.sort_unstable();
    let mut out = Vec::new();
    let (mut pa, mut pb) = (0, 0);
    for (i, j) in longest_increasing(&anchors) {
        if i < pa || j < pb {
            continue; // chevauche l'ancre précédente
        }
        common_into(a, b, (pa, i), (pb, j), &mut out);
        out.extend((0..3).map(|k| (i + k, j + k)));
        pa = i + 3;
        pb = j + 3;
    }
    common_into(a, b, (pa, a.len()), (pb, b.len()), &mut out);
    out
}

/// Recale les horodatages d'un texte existant sur les mots entendus : le
/// texte ne change pas, seuls les instants sont recalculés. Renvoie
/// [[début, fin, t0, t1], …] (positions UTF-16) et la part de mots retrouvés.
pub fn align_timings(text_in: &str, lang: &str, words: &[WWord]) -> (String, f64) {
    let toks: Vec<text::Token> = text::tokenize(text_in, lang).into_iter().filter(|t| t.w).collect();
    if lang == "zh" {
        return align_chinese(&toks, words);
    }
    let heard = heard_keys(words, lang);
    let a: Vec<String> = toks.iter().map(|t| t.k.clone()).collect();
    let b: Vec<String> = heard.iter().map(|h| h.k.clone()).collect();
    let pairs = align_keys(&a, &b);
    let mut times: Vec<Option<(f64, f64)>> = vec![None; toks.len()];
    for &(i, j) in &pairs {
        times[i] = Some((heard[j].t0, heard[j].t1));
    }
    // mots non retrouvés entre deux mots retrouvés : temps réparti au prorata de la longueur
    let mut i = 0;
    while i < toks.len() {
        if times[i].is_some() {
            i += 1;
            continue;
        }
        let start = i;
        while i < toks.len() && times[i].is_none() {
            i += 1;
        }
        let (Some(Some(before)), Some(Some(after))) = (start.checked_sub(1).map(|k| times[k]), times.get(i).copied()) else {
            continue; // début ou fin sans repère : pas de lanterne
        };
        let from = before.1.max(before.0);
        let to = after.0.max(from);
        let total: usize = toks[start..i].iter().map(|t| t.e - t.s + 1).sum();
        let mut at = from;
        for k in start..i {
            let d = (to - from) * (toks[k].e - toks[k].s + 1) as f64 / total as f64;
            times[k] = Some((at, at + d));
            at += d;
        }
    }
    let mut out: Vec<[f64; 4]> = Vec::new();
    let mut last = 0.0f64;
    for (t, tm) in toks.iter().zip(&times) {
        if let Some((t0, t1)) = tm {
            let t0 = t0.max(last);
            last = t0;
            out.push([t.s as f64, t.e as f64, round2(t0), round2(t1.max(t0))]);
        }
    }
    let found = if toks.is_empty() { 0.0 } else { pairs.len() as f64 / toks.len() as f64 };
    (serde_json::to_string(&out).unwrap_or_else(|_| "[]".into()), found)
}

/// Match the spoken characters before regrouping into the reader's words.
/// This keeps timing anchors when Jieba segments the subtitle and Whisper's
/// transcript differently, or Whisper misses one character of a longer word.
fn align_chinese(tokens: &[text::Token], words: &[WWord]) -> (String, f64) {
    let mut source = Vec::new();
    let mut owners = Vec::new();
    for (index, token) in tokens.iter().enumerate() {
        for c in token.k.chars().filter(|c| c.is_alphanumeric()) {
            source.push(c.to_string());
            owners.push(index);
        }
    }
    let mut heard = Vec::new();
    let mut spans = Vec::new();
    for word in words {
        if !word.t0.is_finite() || !word.t1.is_finite() || word.t1 <= word.t0 { continue; }
        let normalized = text::normalize_for(&word.w, "zh");
        let chars: Vec<_> = normalized.chars().filter(|c| c.is_alphanumeric()).collect();
        let step = (word.t1 - word.t0) / chars.len().max(1) as f64;
        for (i, c) in chars.into_iter().enumerate() {
            heard.push(c.to_string());
            spans.push((word.t0 + i as f64 * step, word.t0 + (i + 1) as f64 * step));
        }
    }
    let pairs = align_keys(&source, &heard);
    let mut chars = vec![None; source.len()];
    for &(i, j) in &pairs {
        chars[i] = Some(spans[j]);
    }
    for window in pairs.windows(2) {
        let [(left, a), (right, b)] = [window[0], window[1]];
        let missing = right - left - 1;
        let gap = spans[b].0 - spans[a].1;
        // Interpolate across missed characters inside an aligned sentence span so
        // fast Mandarin phrases don't freeze the lantern mid-sentence.
        if missing == 0 || missing > 16 || gap < -0.05 || gap > 4.0 || b - a > 20 { continue; }
        let span = gap.max(0.0);
        let step = span / missing as f64;
        for i in 0..missing {
            chars[left + 1 + i] = Some((spans[a].1 + i as f64 * step, spans[a].1 + (i + 1) as f64 * step));
        }
    }
    let mut times: Vec<Option<(f64, f64)>> = vec![None; tokens.len()];
    for (owner, timing) in owners.into_iter().zip(chars) {
        if let Some((start, end)) = timing {
            let entry = times[owner].get_or_insert((start, end));
            entry.1 = entry.1.max(end);
        }
    }
    let mut last = 0.0f64;
    let rows: Vec<_> = tokens.iter().zip(times).filter_map(|(token, timing)| {
        let (start, end) = timing?;
        let start = start.max(last);
        last = start;
        Some([token.s as f64, token.e as f64, round2(start), round2(end.max(start))])
    }).collect();
    let found = pairs.len() as f64 / source.len().max(1) as f64;
    (serde_json::to_string(&rows).unwrap_or_else(|_| "[]".into()), found)
}

/// Lance yt-dlp et renvoie les lignes de sortie utiles. La progression
/// (« MILAH 42.0% ») est transmise au fur et à mesure.
async fn run_ytdlp(
    data_dir: &Path,
    ytdlp: &Path,
    args: &[String],
    cookies_browser: Option<&str>,
    on_progress: &mut (dyn FnMut(f64) + Send),
) -> Result<Vec<String>> {
    // iPhone et iPad : pas d'autre programme ; Milah parle lui-même à YouTube (ytnative.rs)
    if crate::ytnative::is_on() {
        let _ = (data_dir, ytdlp, cookies_browser);
        return crate::ytnative::run(args, on_progress).await;
    }
    let mut cmd = crate::proc::tokio_command(ytdlp);
    cmd.args(["--no-playlist", "--newline", "--progress", "--no-colors"]);
    cmd.args(["--progress-template", "download:MILAH %(progress._percent_str)s"]);
    if let Some(js) = crate::tools::js_runtime_arg(data_dir) {
        cmd.args(["--js-runtimes", &js]);
    }
    if let Some(b) = cookies_browser {
        cmd.args(["--cookies-from-browser", b]);
    }
    cmd.args(args);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    let mut child = cmd.spawn()?;
    let stdout = child.stdout.take().ok_or_else(|| anyhow!(crate::i18n::t("sortie indisponible", "output unavailable")))?;
    let stderr = child.stderr.take().ok_or_else(|| anyhow!(crate::i18n::t("sortie indisponible", "output unavailable")))?;
    let err_task = tokio::spawn(async move {
        let mut lines = BufReader::new(stderr).lines();
        let mut last = Vec::new();
        while let Ok(Some(l)) = lines.next_line().await {
            last.push(l);
            if last.len() > 30 {
                last.remove(0);
            }
        }
        last
    });
    let mut out = Vec::new();
    let mut lines = BufReader::new(stdout).lines();
    while let Some(line) = lines.next_line().await? {
        if let Some(rest) = line.trim().strip_prefix("MILAH") {
            if let Ok(v) = rest.trim().trim_end_matches('%').trim().parse::<f64>() {
                on_progress(v);
            }
        } else if !line.trim().is_empty() {
            out.push(line.trim().to_string());
        }
    }
    let status = child.wait().await?;
    let errs = err_task.await.unwrap_or_default();
    if !status.success() && !(args.iter().any(|arg| arg == "--ignore-errors") && !out.is_empty()) {
        let msg = errs.iter().rev().find(|l| l.contains("ERROR")).cloned().unwrap_or_else(|| errs.last().cloned().unwrap_or_default());
        return Err(anyhow!("{}", msg.trim_start_matches("ERROR: ").trim()));
    }
    Ok(out)
}

fn needs_cookies(e: &anyhow::Error) -> bool {
    let m = e.to_string().to_lowercase();
    ["sign in", "logged-in", "cookies", "not a bot", "age-restricted", "age restricted", "confirm your age", "private video"]
        .into_iter().any(|hint| m.contains(hint))
}

async fn run_with_fallback(
    data_dir: &Path,
    ytdlp: &Path,
    args: &[String],
    browser: Option<&str>,
    on_progress: &mut (dyn FnMut(f64) + Send),
) -> Result<Vec<String>> {
    match run_ytdlp(data_dir, ytdlp, args, None, on_progress).await {
        Ok(v) => Ok(v),
        Err(e) if needs_cookies(&e) => match browser {
            Some(b) => run_ytdlp(data_dir, ytdlp, args, Some(b), on_progress).await,
            None if e.to_string().to_lowercase().contains("private video") => Err(anyhow!(crate::i18n::t(
                "Cette vidéo est privée. Si le propriétaire vous a donné accès, choisissez votre navigateur dans Réglages › Vidéos en ligne.",
                "This video is private. If the owner gave you access, select your browser in Settings › Online videos."
            ))),
            None => Err(anyhow!(crate::tr!(
                "Le site demande de se connecter pour cette vidéo. Choisissez votre navigateur dans Réglages › Vidéos en ligne pour que Milah utilise votre session. ({e})",
                "The site asks you to sign in for this video. Choose your browser in Settings › Online videos so that Milah can use your session. ({e})"
            ))),
        },
        Err(e) => Err(e),
    }
}

/// Ce que yt-dlp sait d'une adresse, sans rien télécharger. Une liste
/// (playlist, chaîne, podcast) n'est pas dépliée : ses éléments sont seulement nommés,
/// 2 000 au plus (`link::MAX_YTDLP` ; une chaîne de 2 000 vidéos se lit en 20 s).
pub async fn yt_info(data_dir: &Path, ytdlp: &Path, url: &str, browser: Option<&str>) -> Result<serde_json::Value> {
    let args: Vec<String> = vec!["-J".into(), "--flat-playlist".into(), "--playlist-items".into(), "1:2000".into(), url.into()];
    let mut quiet = |_p: f64| {};
    let out = run_with_fallback(data_dir, ytdlp, &args, browser, &mut quiet).await?;
    let json = out
        .iter()
        .find(|l| l.starts_with('{'))
        .ok_or_else(|| anyhow!(crate::i18n::t("rien à télécharger à cette adresse", "nothing to download at this address")))?;
    Ok(serde_json::from_str(json)?)
}

pub async fn yt_dates(data_dir: &Path, ytdlp: &Path, ids: &[String], browser: Option<&str>) -> Result<HashMap<String, String>> {
    anyhow::ensure!(ids.len() <= 10 && ids.iter().all(|id| id.len() == 11
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))), "Invalid YouTube video IDs");
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let mut args = ["--skip-download", "--ignore-errors", "--ignore-no-formats-error", "--socket-timeout", "8",
        "--retries", "0", "--extractor-retries", "0", "--print", "%(id)s\t%(release_date)s\t%(upload_date)s", "--"]
        .map(str::to_owned).to_vec();
    args.extend(ids.iter().map(|id| format!("https://www.youtube.com/watch?v={id}")));
    let lines = tokio::time::timeout(std::time::Duration::from_secs(60),
        run_with_fallback(data_dir, ytdlp, &args, browser, &mut |_| {})).await??;
    Ok(lines.iter().filter_map(|line| {
        let mut fields = line.split('\t');
        let id = fields.next()?;
        let date = crate::link::youtube_date(fields.next()?, fields.next()?);
        (!date.is_empty() && ids.iter().any(|requested| requested == id)).then(|| (id.to_owned(), date))
    }).collect())
}

/// Langue de l'interface de YouTube (`youtube:lang`) : le chinois s'y dit « zh-CN »
/// (yt-dlp refuse « zh »).
fn yt_hl(lang: &str) -> &str {
    if lang == "zh" {
        "zh-CN"
    } else {
        lang
    }
}

/// Les `max` dernières vidéos d'une chaîne (son onglet « Vidéos » : ni Shorts
/// ni directs), sans rien télécharger. `lang` : titres dans cette langue (ceux de
/// la chaîne, que YouTube traduirait sinon en anglais) ; sans elle, dates
/// approximatives (« 3 days ago », que yt-dlp ne lit qu'en anglais).
pub async fn yt_latest(data_dir: &Path, ytdlp: &Path, url: &str, max: usize, lang: Option<&str>) -> Result<serde_json::Value> {
    let mut args: Vec<String> = vec!["-J".into(), "--flat-playlist".into(), "--playlist-items".into(), format!("1:{max}")];
    match lang {
        Some(l) => args.extend(["--extractor-args".into(), format!("youtube:lang={}", yt_hl(l))]),
        None => args.extend(["--extractor-args".into(), "youtubetab:approximate_date".into()]),
    }
    args.push(url.into());
    let mut quiet = |_p: f64| {};
    let out = run_ytdlp(data_dir, ytdlp, &args, None, &mut quiet).await?;
    let json = out
        .iter()
        .find(|l| l.starts_with('{'))
        .ok_or_else(|| anyhow!(crate::i18n::t("chaîne vide", "empty channel")))?;
    Ok(serde_json::from_str(json)?)
}

/// Les éléments `from` à `to` d'une liste (résultats de recherche, playlist),
/// sans rien télécharger. `lang` : titres dans cette langue plutôt que traduits.
pub async fn yt_flat(data_dir: &Path, ytdlp: &Path, url: &str, from: usize, to: usize, lang: Option<&str>) -> Result<serde_json::Value> {
    let mut args: Vec<String> = vec!["-J".into(), "--flat-playlist".into(), "--playlist-items".into(), format!("{from}:{to}")];
    if let Some(l) = lang {
        args.extend(["--extractor-args".into(), format!("youtube:lang={}", yt_hl(l))]);
    }
    args.push(url.into());
    let mut quiet = |_p: f64| {};
    let out = run_ytdlp(data_dir, ytdlp, &args, None, &mut quiet).await?;
    let json = out.iter().find(|l| l.starts_with('{')).ok_or_else(|| anyhow!(crate::i18n::t("aucun résultat", "no results")))?;
    Ok(serde_json::from_str(json)?)
}

/// Adresses de lecture directe d'une vidéo (ou du seul son), pour la regarder
/// avant d'en faire une leçon : image H.264 et son AAC séparés (que la WebView lit
/// telles quelles), sinon un flux qui porte les deux (HLS compris).
/// L'image de YouTube se prend en HLS : WebKit ne lit pas ses fichiers DASH
/// d'image seule (la vidéo restait figée, le son seul jouait). Le son, lui, se
/// lit très bien en DASH.
pub async fn yt_stream(data_dir: &Path, ytdlp: &Path, url: &str, audio_only: bool, browser: Option<&str>) -> Result<serde_json::Value> {
    let format = if audio_only {
        "ba[ext=m4a][protocol=https]/ba[protocol=https]/ba/b"
    } else if cfg!(windows) {
        // le moteur de Windows (WebView2) lit l'image DASH de YouTube, pas toujours le HLS
        "bv*[vcodec^=avc1][height<=720][protocol=https]+ba[ext=m4a][protocol=https]/b[vcodec^=avc1][acodec!=none][protocol=https]/bv*[vcodec^=avc1][height<=720][protocol^=m3u8]+ba[ext=m4a][protocol=https]/b[protocol=https]/b[protocol^=m3u8]/b"
    } else {
        "bv*[vcodec^=avc1][height<=720][protocol^=m3u8]+ba[ext=m4a][protocol=https]/bv*[vcodec^=avc1][height<=720][protocol=https]+ba[ext=m4a][protocol=https]/b[vcodec^=avc1][acodec!=none][protocol=https]/b[protocol^=m3u8]/b[protocol=https]/b"
    };
    let args: Vec<String> = vec!["-J".into(), "-f".into(), format.into(), url.into()];
    let mut quiet = |_p: f64| {};
    let out = run_with_fallback(data_dir, ytdlp, &args, browser, &mut quiet).await?;
    let json = out.iter().find(|l| l.starts_with('{')).ok_or_else(|| anyhow!(crate::i18n::t("vidéo illisible", "unreadable video")))?;
    Ok(serde_json::from_str(json)?)
}

/// Télécharge les sous-titres YouTube et construit le texte et son minutage.
pub async fn yt_captions(
    data_dir: &Path, ytdlp: &Path, url: &str, stem: &str, lang: &str, browser: Option<&str>,
) -> Result<(String, String)> {
    caption_track(data_dir,ytdlp,url,stem,lang,browser).await.map(|(lesson,_)| lesson)
}

pub async fn caption_track(
    data_dir: &Path, ytdlp: &Path, url: &str, stem: &str, lang: &str, browser: Option<&str>,
) -> Result<((String,String), &'static str)> {
    let dir = data_dir.join(format!("{stem}.captions"));
    tokio::fs::create_dir(&dir).await?;
    let template = dir.join("captions.%(ext)s");
    let mut codes = vec![lang.to_owned(), format!("{lang}-orig")];
    if lang == "he" { codes.extend(["iw-orig".into(), "iw".into()]); }
    let languages = codes.join(",");
    let tracks = dir.join("tracks.json");
    let args = [
        "--no-simulate", "--print-to-file", "%(requested_subtitles)j", &tracks.to_string_lossy(),
        "--skip-download", "--write-subs", "--write-auto-subs",
        "--sleep-subtitles", "1", "--sub-langs", &languages, "--sub-format", "json3", "-o",
        &template.to_string_lossy(), url,
    ].map(str::to_owned);
    let downloaded = run_with_fallback(data_dir, ytdlp, &args, browser, &mut |_| {}).await;
    let mut lesson = None;
    let mut invalid = None;
    // yt-dlp can exit with an error on an alternate track after saving a usable one.
    let requested = tokio::fs::read(&tracks).await.ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
    let provenance = |code: &str| {
        let url = requested.as_ref().and_then(|m| m[code]["url"].as_str()).and_then(|s| reqwest::Url::parse(s).ok());
        match url {
            Some(u) if u.query_pairs().any(|(k,v)| k == "kind" && v == "asr") => "automatic",
            Some(u) if u.path().ends_with("/timedtext") => "creator",
            _ => "unknown",
        }
    };
    codes.sort_by_key(|code| provenance(code) != "creator");
    for code in codes {
        let path = dir.join(format!("captions.{code}.json3"));
        match tokio::fs::read_to_string(path).await {
            Ok(raw) => match crate::captions::lesson(&raw, lang) {
                Ok(parsed) => {
                    lesson = Some((parsed, provenance(&code)));
                    break;
                }
                Err(e) => invalid = Some(e),
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => invalid = Some(e.into()),
        }
    }
    let _ = tokio::fs::remove_dir_all(&dir).await;
    if let Some(lesson) = lesson {
        return Ok(lesson);
    }
    if let Err(e) = downloaded {
        if e.to_string().contains("HTTP Error 429") {
            return Err(anyhow!(crate::i18n::t(
                "YouTube limite temporairement les téléchargements de sous-titres (HTTP 429). Réessayez dans quelques minutes.",
                "YouTube is temporarily limiting caption downloads (HTTP 429). Try again in a few minutes."
            )));
        }
        return Err(e);
    }
    if let Some(e) = invalid {
        return Err(anyhow!("{} ({e})", crate::i18n::t(
            "La piste téléchargée ne contient pas de sous-titres lisibles et minutés.",
            "The downloaded track has no readable, timed captions."
        )));
    }
    Err(anyhow!(crate::i18n::t(
        "YouTube n’a fourni aucune piste de sous-titres dans la langue sélectionnée.",
        "YouTube returned no caption track in the selected language."
    )))
}

pub(crate) fn is_nonempty_media_file(path: &Path) -> bool {
    std::fs::metadata(path).is_ok_and(|meta| meta.is_file() && meta.len() > 0)
}

pub async fn yt_audio(
    data_dir: &Path,
    ytdlp: &Path,
    url: &str,
    stem: &str,
    browser: Option<&str>,
    strict_audio: bool,
    on_progress: &mut (dyn FnMut(f64) + Send),
) -> Result<(PathBuf, String)> {
    let dir = media_dir(data_dir);
    std::fs::create_dir_all(&dir)?;
    let template = dir.join(format!("{stem}.audio.%(ext)s"));
    let args: Vec<String> = vec![
        "-f".into(),
        if strict_audio { "ba[ext=m4a]/ba[acodec^=mp4a]/ba[ext=mp3]/ba" }
        else { "ba[ext=m4a]/ba[acodec^=mp4a]/ba[ext=mp3]/b[ext=mp4]" }.into(),
        "--no-simulate".into(),
        "--print".into(),
        "TITLE:%(title)s".into(),
        "--print".into(),
        "after_move:FILE:%(filepath)s".into(),
        "-o".into(),
        template.display().to_string(),
        url.into(),
    ];
    let out = run_with_fallback(data_dir, ytdlp, &args, browser, on_progress).await?;
    let title = out.iter().find_map(|l| l.strip_prefix("TITLE:")).unwrap_or(crate::i18n::t("Vidéo", "Video")).to_string();
    let file = out.iter().find_map(|l| l.strip_prefix("FILE:")).ok_or_else(|| anyhow!(crate::i18n::t("fichier audio introuvable", "audio file not found")))?;
    let file = PathBuf::from(file);
    if !is_nonempty_media_file(&file) {
        return Err(anyhow!(crate::i18n::t(
            "Le fichier audio téléchargé est manquant ou vide.",
            "The downloaded audio file is missing or empty."
        )));
    }
    Ok((file, title))
}

/// Choix de l'image à télécharger (`-f` puis `-S` de yt-dlp) : la plus légère
/// de celles que le moteur de la fenêtre lit (`codecs` : « av1 », « vp9 » ; le
/// H.264 toujours), à la meilleure définition jusqu'à `max_side` (côté court :
/// une vidéo en hauteur compte par sa largeur), 30 images/s de préférence, sans
/// HDR. Mesuré sur des vidéos d'apprenants : en 1080p, le VP9 de YouTube pèse
/// 53 à 68 % du H.264 et l'AV1 43 à 70 %, sans rien perdre (même original).
pub fn video_format(codecs: &[String], max_side: u32) -> (String, String) {
    let mut accepted = vec!["avc1"];
    if codecs.iter().any(|c| c == "vp9") {
        accepted.push("vp0?9");
    }
    if codecs.iter().any(|c| c == "av1") {
        accepted.push("av01");
    }
    let re = accepted.join("|");
    let format = format!("bv*[vcodec~='^({re})'][dynamic_range=SDR]/bv*[vcodec~='^({re})']/bv*[vcodec^=avc1]/bv*[ext=mp4]/b[ext=mp4]/bv*/b");
    // à définition égale, le fichier le plus petit ; en https plutôt qu'en HLS (plus lent)
    let sort = format!("res:{max_side},fps:30,proto,+size,+br");
    (format, sort)
}

/// L'image que `yt_video` choisirait, sans rien télécharger : son codec et son
/// poids annoncé (0 s'il est inconnu).
pub async fn yt_video_choice(
    data_dir: &Path,
    ytdlp: &Path,
    url: &str,
    browser: Option<&str>,
    codecs: &[String],
    max_side: u32,
) -> Result<(String, u64)> {
    let (format, sort) = video_format(codecs, max_side);
    let args: Vec<String> = vec!["-J".into(), "-f".into(), format, "-S".into(), sort, url.into()];
    let mut quiet = |_p: f64| {};
    let out = run_with_fallback(data_dir, ytdlp, &args, browser, &mut quiet).await?;
    let json = out.iter().find(|l| l.starts_with('{')).ok_or_else(|| anyhow!(crate::i18n::t("vidéo illisible", "unreadable video")))?;
    let v: serde_json::Value = serde_json::from_str(json)?;
    let codec = v["vcodec"].as_str().unwrap_or("").to_string();
    let size = v["filesize"].as_u64().or_else(|| v["filesize_approx"].as_u64()).unwrap_or(0);
    Ok((codec, size))
}

/// Télécharge l'image de la vidéo (sans le son), synchronisée avec la piste
/// audio : voir `video_format` (`codecs`, `max_side`).
pub async fn yt_video(
    data_dir: &Path,
    ytdlp: &Path,
    url: &str,
    stem: &str,
    browser: Option<&str>,
    codecs: &[String],
    max_side: u32,
    on_progress: &mut (dyn FnMut(f64) + Send),
) -> Result<PathBuf> {
    let dir = media_dir(data_dir);
    std::fs::create_dir_all(&dir)?;
    let template = dir.join(format!("{stem}.video.%(ext)s"));
    let (format, sort) = video_format(codecs, max_side);
    let args: Vec<String> = vec![
        "-f".into(),
        format,
        "-S".into(),
        sort,
        "--no-simulate".into(),
        "--print".into(),
        "after_move:FILE:%(filepath)s".into(),
        "-o".into(),
        template.display().to_string(),
        url.into(),
    ];
    let out = run_with_fallback(data_dir, ytdlp, &args, browser, on_progress).await?;
    let file = out.iter().find_map(|l| l.strip_prefix("FILE:")).ok_or_else(|| anyhow!(crate::i18n::t("fichier vidéo introuvable", "video file not found")))?;
    Ok(PathBuf::from(file))
}

pub fn new_stem() -> String {
    chrono::Utc::now().format("%Y%m%d-%H%M%S%3f").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn youtube_access_errors_distinguish_private_videos_from_network_failures() {
        assert!(needs_cookies(&anyhow!("Private video")));
        assert!(needs_cookies(&anyhow!("Sign in to confirm your age")));
        assert!(!needs_cookies(&anyhow!("Unable to download webpage: request timed out")));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn youtube_captions_keep_a_valid_track_when_another_download_fails() {
        use std::os::unix::fs::PermissionsExt;

        let dir = std::env::temp_dir().join(format!("milah-captions-{}-{}", std::process::id(), new_stem()));
        std::fs::create_dir(&dir).unwrap();
        let downloader = dir.join("yt-dlp");
        std::fs::write(&downloader, r#"#!/bin/sh
while [ "$1" != "-o" ]; do shift; done
case "$3" in
  */partial)
    printf '%s' '{"events":[{"tStartMs":0,"dDurationMs":1000,"segs":[{"utf8":"Buongiorno"}]}]}' > "${2%.%(ext)s}.it-orig.json3"
    ;;
esac
echo "ERROR: Unable to download video subtitles: HTTP Error 429: Too Many Requests" >&2
exit 1
"#).unwrap();
        std::fs::set_permissions(&downloader, std::fs::Permissions::from_mode(0o700)).unwrap();

        let partial = yt_captions(&dir, &downloader, "https://example.test/partial", "partial", "it", None).await;
        let limited = yt_captions(&dir, &downloader, "https://example.test/limited", "limited", "it", None).await;
        let removed_tracks = !dir.join("partial.captions").exists() && !dir.join("limited.captions").exists();
        std::fs::remove_dir_all(&dir).unwrap();

        assert_eq!(partial.unwrap().0, "Buongiorno");
        assert!(limited.unwrap_err().to_string().contains("HTTP 429"));
        assert!(removed_tracks);
    }

    fn ww(w: &str, t0: f64, t1: f64) -> WWord {
        WWord { w: w.into(), t0, t1 }
    }

    #[test]
    fn chinese_heard_as_words() {
        // les fragments de Whisper coupent les mots ailleurs que jieba : tout est retrouvé
        let text = "我们是学生。我们很好。";
        let heard = [ww("我", 0.0, 0.2), ww("们是", 0.2, 0.6), ww("学", 0.6, 0.8), ww("生。", 0.8, 1.0), ww("我们", 1.5, 1.9), ww("很好。", 1.9, 2.5)];
        let (timings, found) = align_timings(text, "zh", &heard);
        assert_eq!(found, 1.0);
        let t: Vec<[f64; 4]> = serde_json::from_str(&timings).unwrap();
        // 我们 · 是 · 学生 · 我们 · 很 · 好 : un instant par mot de la leçon
        assert_eq!(t.len(), 6);
        assert_eq!(t[0], [0.0, 2.0, 0.0, 0.4]);
        assert_eq!(t[2], [3.0, 5.0, 0.6, 1.0]);
        // Whisper seul : le texte assemblé, sans espaces ; sa ponctuation en pleine chasse
        let (built, _) = build_transcript(&heard);
        assert_eq!(built, text);
        assert_eq!(full_width("是谁写的呢? 3,5 ok, 好!"), "是谁写的呢？ 3,5 ok, 好！");
    }

    #[test]
    fn realign_keeps_text_and_fills_gaps() {
        // titre absent de l'audio, mot mal entendu (« vacanze »), élision italienne
        let text = "Giustino in vacanza\n\nGiustino vuole andare in vacanza. Prende dell'acqua e parte.";
        let words = vec![
            ww(" Giustino", 2.0, 2.6), ww(" vuole", 2.6, 2.9), ww(" andare", 2.9, 3.3), ww(" in", 3.3, 3.4),
            ww(" vacanze.", 3.4, 4.0), ww(" Prende", 5.0, 5.4), ww(" dell'acqua", 5.4, 6.0), ww(" e", 6.0, 6.1), ww(" parte.", 6.1, 6.6),
        ];
        let (json, found) = align_timings(text, "it", &words);
        let t: Vec<[f64; 4]> = serde_json::from_str(&json).unwrap();
        let at = |w: &str| {
            let s = text.rfind(w).unwrap() as f64;
            t.iter().find(|x| x[0] == s).map(|x| x[2])
        };
        assert!(found > 0.6); // 9 mots sur 13, titre compris
        // le titre n'a pas d'horodatage, le second « Giustino » oui
        assert_eq!(t[0][0], text.rfind("Giustino").unwrap() as f64);
        assert_eq!(at("vuole"), Some(2.6));
        // « vacanza » non retrouvé : placé entre « in » et « Prende »
        let v = at("vacanza.").unwrap();
        assert!(v >= 3.4 && v <= 5.0);
        // « dell'acqua » entendu en un mot, coupé en deux comme dans le texte
        assert_eq!(at("dell'"), Some(5.4));
        assert!(at("acqua").unwrap() > 5.4);
        // ordre croissant
        assert!(t.windows(2).all(|p| p[1][2] >= p[0][2]));
    }

    #[test]
    fn anchors_survive_long_insertions() {
        let a: Vec<String> = (0..300).map(|i| format!("w{i}")).collect();
        // l'audio saute 40 mots et en ajoute 25 qui ne sont pas dans le texte
        let mut b: Vec<String> = a[..100].to_vec();
        b.extend((0..25).map(|i| format!("x{i}")));
        b.extend(a[140..].iter().cloned());
        let p = align_keys(&a, &b);
        assert_eq!(p.len(), 260);
        assert!(p.windows(2).all(|w| w[1].0 > w[0].0 && w[1].1 > w[0].1));
    }

    /// Essai réel (ignoré par défaut) : MILAH_TEST_TEXT=texte.txt MILAH_TEST_WORDS=mots.json
    /// MILAH_TEST_LANG=it cargo test --lib realign_live -- --ignored --nocapture
    #[test]
    #[ignore]
    fn realign_live() {
        let (Ok(t), Ok(w)) = (std::env::var("MILAH_TEST_TEXT"), std::env::var("MILAH_TEST_WORDS")) else { return };
        let lang = std::env::var("MILAH_TEST_LANG").unwrap_or_else(|_| "en".into());
        let text = std::fs::read_to_string(t).unwrap();
        let words: Vec<WWord> = serde_json::from_str(&std::fs::read_to_string(w).unwrap()).unwrap();
        let (json, found) = align_timings(&text, &lang, &words);
        let t: Vec<[f64; 4]> = serde_json::from_str(&json).unwrap();
        let u16: Vec<u16> = text.encode_utf16().collect();
        println!("{:.0} % des mots retrouvés, {} mots minutés", found * 100.0, t.len());
        for x in t.iter().take(24) {
            println!("{:>7.2} s  {}", x[2], String::from_utf16_lossy(&u16[x[0] as usize..x[1] as usize]));
        }
    }

    /// Chaque horodatage retombe sur le même mot après la mise en page.
    fn same_words(before: &str, bt: &str, after: &str, at: &str) {
        let (b, a): (Vec<[f64; 4]>, Vec<[f64; 4]>) = (serde_json::from_str(bt).unwrap(), serde_json::from_str(at).unwrap());
        assert_eq!(b.len(), a.len());
        let (b16, a16): (Vec<u16>, Vec<u16>) = (before.encode_utf16().collect(), after.encode_utf16().collect());
        for (x, y) in b.iter().zip(&a) {
            assert_eq!(String::from_utf16_lossy(&b16[x[0] as usize..x[1] as usize]), String::from_utf16_lossy(&a16[y[0] as usize..y[1] as usize]));
            assert_eq!((x[2], x[3]), (y[2], y[3]));
        }
    }

    /// Horodatages d'un texte : un mot toutes les 0,3 s, plus les pauses données (après le mot k).
    fn timed(text: &str, lang: &str, pauses: &[(usize, f64)]) -> String {
        let mut t = 0.0;
        let out: Vec<[f64; 4]> = text::tokenize(text, lang)
            .into_iter()
            .filter(|w| w.w)
            .enumerate()
            .map(|(k, w)| {
                let x = [w.s as f64, w.e as f64, t, t + 0.25];
                t += 0.3 + pauses.iter().find(|p| p.0 == k).map(|p| p.1).unwrap_or(0.0);
                x
            })
            .collect();
        serde_json::to_string(&out).unwrap()
    }

    #[test]
    fn airy_groups_compact_paragraphs_and_breaks_at_pauses() {
        // Short consecutive sentences merge into one compact multi-sentence paragraph
        let text = "Andrea ha una nuova fidanzata.\n\nLa sua fidanzata si chiama «Sara»! Sì. Andrea vuole prepararle la cena, poi va al negozio.\n\nFine.";
        let tm = timed(text, "it", &[]);
        let (out, ot) = airy(text, "it", &tm);
        assert_eq!(out, "Andrea ha una nuova fidanzata. La sua fidanzata si chiama «Sara»! Sì. Andrea vuole prepararle la cena, poi va al negozio. Fine.");
        same_words(text, &tm, &out, &ot);
        // idempotent
        let (again, _) = airy(&out, "it", &ot);
        assert_eq!(again, out);

        // Multi-sentence transcript breaks cleanly around ~65–95 words or on a spoken pause >= 1.4 s after >= 28 words
        let s1 = "Questa prima parte racconta con calma tutto il contesto politico della riunione internazionale che si tiene questa settimana a Miami con molti capi di stato e osservatori europei.";
        let s2 = "Nella seconda frase aggiungiamo qualche dettaglio in più per superare tranquillamente la soglia minima prima della pausa parlata del conduttore.";
        let s3 = "Dopo una lunga pausa il discorso passa a un altro argomento importante riguardante i paesi invitati e le reazioni ufficiali della stampa internazionale e degli analisti economici.";
        let s4 = "Infine il commento chiude la sezione con un breve riepilogo delle conseguenze principali attese nei prossimi mesi.";
        let full = format!("{s1}\n\n{s2}\n\n{s3}\n\n{s4}");
        let w_before_pause = text::tokenize(&format!("{s1} {s2}"), "it").into_iter().filter(|t| t.w).count() - 1;
        let tm2 = timed(&full, "it", &[(w_before_pause, 1.8)]);
        let (out2, ot2) = airy(&full, "it", &tm2);
        let paras: Vec<&str> = out2.split("\n\n").collect();
        assert_eq!(paras.len(), 2, "Expected 2 compact paragraphs split at the 1.8s pause: {paras:?}");
        assert!(paras[0].starts_with("Questa prima parte") && paras[0].contains("Nella seconda frase"));
        assert!(paras[1].starts_with("Dopo una lunga pausa") && paras[1].contains("Infine il commento"));
        same_words(&full, &tm2, &out2, &ot2);
        assert_eq!(airy(&out2, "it", &ot2).0, out2);
    }

    #[test]
    fn airy_cuts_long_spoken_runs_at_pauses() {
        // 130 mots sans ponctuation, une vraie pause après le 64e
        let text = (0..130).map(|i| format!("parola{i}")).collect::<Vec<_>>().join(" ");
        let tm = timed(&text, "it", &[(64, 0.9)]);
        let (out, ot) = airy(&text, "it", &tm);
        let paras: Vec<&str> = out.split("\n\n").collect();
        assert!(paras.len() >= 2, "{paras:?}");
        assert!(paras.iter().all(|p| p.split_whitespace().count() <= PARA_MAX_WORDS), "{paras:?}");
        assert!(paras.iter().all(|p| p.split_whitespace().count() >= PARA_MIN_PART));
        assert!(paras.iter().any(|p| p.ends_with("parola64")), "{paras:?}");
        same_words(&text, &tm, &out, &ot);
    }

    #[test]
    fn airy_without_spaces_and_untimed_words() {
        let text = "猫が好きです。\n\n犬も好きです。\n\n鳥はとても好きです。";
        let tm = timed(text, "ja", &[]);
        let (out, ot) = airy(text, "ja", &tm);
        assert_eq!(out, "猫が好きです。犬も好きです。鳥はとても好きです。");
        same_words(text, &tm, &out, &ot);
        // horodatages incomplets (début et fin non retrouvés) : la mise en page se fait quand même
        let text = "Prima frase qui.\n\nSeconda frase qui.\n\nTerza frase qui.";
        let all: Vec<[f64; 4]> = serde_json::from_str(&timed(text, "it", &[])).unwrap();
        let some = serde_json::to_string(&all[2..7]).unwrap();
        let (out, ot) = airy(text, "it", &some);
        assert_eq!(out, "Prima frase qui. Seconda frase qui. Terza frase qui.");
        same_words(text, &some, &out, &ot);
    }

    #[test]
    fn whisper_punctuates_run_on_transcripts() {
        // Qwen3-ASR : 48 mots sans un point, mieux entendus (« due tre ») ; Whisper ponctue
        let base = "ne fumavo due tre o quattro al massimo ed è stato più facile per chi fuma un pacchetto capisco che possa diventare difficile due nazioni possono avere vizi diversi penso di sì poi l'uomo è uomo in ogni caso uomini e donne però il luogo influenza il vizio che si può sviluppare";
        let heard = "Ne fumavo tre o quattro al massimo, ed è stato più facile. Per chi fuma un pacchetto capisco che possa diventare difficile. Due nazioni possono avere vizi diversi? Penso di sì, poi l'uomo è uomo in ogni caso, uomini e donne, però il luogo influenza il vizio che si può sviluppare.";
        let words: Vec<WWord> = heard.split(' ').enumerate().map(|(i, w)| ww(&format!(" {w}"), i as f64 * 0.3, i as f64 * 0.3 + 0.25)).collect();
        assert!(longest_run(base, "it") > RUN_ON_WORDS);
        let out = borrow_punctuation(base, "it", &words);
        assert_eq!(
            out,
            "Ne fumavo due tre o quattro al massimo, ed è stato più facile. Per chi fuma un pacchetto capisco che possa diventare difficile. Due nazioni possono avere vizi diversi? Penso di sì, poi l'uomo è uomo in ogni caso, uomini e donne, però il luogo influenza il vizio che si può sviluppare."
        );
        // mêmes mots, mêmes clés : le vocabulaire n'y voit rien
        assert_eq!(text::word_keys(&out, "it"), text::word_keys(base, "it"));
        assert_eq!(longest_run(&out, "it"), 24);
        // texte déjà ponctué, ou suite courte : rien ne change
        assert_eq!(borrow_punctuation(heard, "it", &words), heard);
        let short = "penso di sì poi l'uomo è uomo";
        assert_eq!(borrow_punctuation(short, "it", &words), short);
    }

    #[test]
    fn run_on_lessons_are_repaired_and_songs_left_alone() {
        // leçon déjà aérée : sauts de paragraphe au milieu des phrases, une virgule à la place d'un point
        let text = (0..30).map(|i| format!("parola{i}")).collect::<Vec<_>>().join(" ")
            + ",\n\n"
            + &(30..60).map(|i| format!("parola{i}")).collect::<Vec<_>>().join(" ");
        let heard: Vec<WWord> = (0..60).map(|i| ww(&format!(" parola{i}{}", if i == 29 { "." } else if i == 59 { "!" } else { "" }), i as f64, i as f64 + 0.5)).collect();
        assert_eq!(longest_run(&text, "it"), 60);
        let out = borrow_punctuation(&text, "it", &heard);
        assert!(out.starts_with("Parola0 ") && out.contains("parola29. Parola30") && out.ends_with("parola59!"), "{out}");
        // un point sans majuscule (entre deux morceaux de Qwen3-ASR), une apostrophe avant un saut de paragraphe
        let text = format!("Fine. {}\n\n{}", (0..30).map(|i| format!("parola{i}")).collect::<Vec<_>>().join(" "), (30..60).map(|i| format!("parola{i}")).collect::<Vec<_>>().join(" ").replacen("parola40", "po'\n\nparola40", 1));
        let out = borrow_punctuation(&text, "it", &[]);
        assert!(out.starts_with("Fine. Parola0 parola1") && out.contains("po' parola40") && !out.contains('\n'), "{out}");
        // une chanson : un vers par ligne, sans ponctuation ; chaque retour à la ligne termine une suite
        let song = (0..12).map(|v| (0..6).map(|i| format!("mot{v}x{i}")).collect::<Vec<_>>().join(" ")).collect::<Vec<_>>().join("\n");
        assert_eq!(longest_run(&song, "it"), 6);
        // japonais, sans espaces
        let ja = "今日はとても暑いですね".repeat(6);
        let jw: Vec<WWord> = (0..6).map(|i| ww(&format!("今日はとても暑いですね{}", if i == 2 { "。" } else { "" }), i as f64, i as f64 + 0.9)).collect();
        let out = borrow_punctuation(&ja, "ja", &jw);
        assert_eq!(out.matches('。').count(), 1);
        assert_eq!(text::word_keys(&out, "ja"), text::word_keys(&ja, "ja"));
    }

    #[test]
    fn transcription_loops_are_collapsed() {
        let text = format!("Scrivicelo nei commenti. Ciao!{} Oh oh", " oh".repeat(300));
        assert_eq!(collapse_loops(&text, "it"), "Scrivicelo nei commenti. Ciao! oh");
        let text = "Ciao a tutti. E poi e poi e poi e poi e poi e poi, basta.";
        assert_eq!(collapse_loops(text, "it"), "Ciao a tutti. E poi, basta.");
        // la parole ordinaire ne bouge pas : « sì » redit, refrain redit trois fois
        let speech = "Sì, sì, sì, sì. Vieni qui, vieni qui, vieni qui!";
        assert_eq!(collapse_loops(speech, "it"), speech);
        let words: Vec<WWord> = (0..20).map(|i| ww(if i < 2 { " Grazie." } else { " oh" }, i as f64, i as f64 + 0.5)).collect();
        let kept = collapse_word_loops(words, "it");
        assert_eq!(kept.iter().map(|w| w.w.as_str()).collect::<String>(), " Grazie. Grazie. oh");
    }

    /// Ponctuation reprise sur une vraie transcription : MILAH_TEST_TEXT=texte.txt
    /// MILAH_TEST_WORDS=mots.json (sortie `done` de milah-whisper) MILAH_TEST_LANG=it
    /// cargo test --lib punctuation_live -- --ignored --nocapture
    #[test]
    #[ignore]
    fn punctuation_live() {
        let (Ok(t), Ok(w)) = (std::env::var("MILAH_TEST_TEXT"), std::env::var("MILAH_TEST_WORDS")) else { return };
        let lang = std::env::var("MILAH_TEST_LANG").unwrap_or_else(|_| "en".into());
        let text = std::fs::read_to_string(t).unwrap();
        let words: Vec<WWord> = serde_json::from_str(&std::fs::read_to_string(w).unwrap()).unwrap();
        // comme « Recaler la lanterne » sur une leçon déjà importée
        let words = collapse_word_loops(words, &lang);
        let unlooped = collapse_loops(&text, &lang);
        let fixed = borrow_punctuation(&unlooped, &lang, &words);
        assert_eq!(text::word_keys(&fixed, &lang), text::word_keys(&unlooped, &lang));
        println!("{} mots, {} sans les boucles", text::word_count(&text, &lang), text::word_count(&unlooped, &lang));
        let (tm, found) = align_timings(&fixed, &lang, &words);
        let (out, _) = airy(&fixed, &lang, &tm);
        let sizes: Vec<usize> = out.split("\n\n").map(|p| p.split_whitespace().count()).collect();
        println!(
            "{:.0} % retrouvés · plus longue suite sans point : {} → {} mots · {} paragraphes, {:.1} mots en moyenne",
            found * 100.0,
            longest_run(&text, &lang),
            longest_run(&out, &lang),
            sizes.len(),
            sizes.iter().sum::<usize>() as f64 / sizes.len() as f64
        );
        println!("{}", out.split("\n\n").take(30).collect::<Vec<_>>().join("\n\n"));
        if let Ok(path) = std::env::var("MILAH_AIRY_OUT") {
            std::fs::write(path, &out).unwrap();
        }
    }

    /// Mise en page réelle : MILAH_TEST_TEXT=texte.txt MILAH_TEST_WORDS=mots.json MILAH_TEST_LANG=it
    /// cargo test --lib airy_live -- --ignored --nocapture
    #[test]
    #[ignore]
    fn airy_live() {
        let (Ok(t), Ok(w)) = (std::env::var("MILAH_TEST_TEXT"), std::env::var("MILAH_TEST_WORDS")) else { return };
        let lang = std::env::var("MILAH_TEST_LANG").unwrap_or_else(|_| "en".into());
        let text = std::fs::read_to_string(t).unwrap();
        let words: Vec<WWord> = serde_json::from_str(&std::fs::read_to_string(w).unwrap()).unwrap();
        let (tm, found) = align_timings(&text, &lang, &words);
        let (out, ot) = airy(&text, &lang, &tm);
        same_words(&text, &tm, &out, &ot);
        let sizes: Vec<usize> = out.split("\n\n").map(|p| p.split_whitespace().count()).collect();
        println!("{:.0} % retrouvés · {} paragraphes · {} à {} mots, {:.1} en moyenne", found * 100.0, sizes.len(), sizes.iter().min().unwrap(), sizes.iter().max().unwrap(), sizes.iter().sum::<usize>() as f64 / sizes.len() as f64);
        println!("{}", out.split("\n\n").take(40).collect::<Vec<_>>().join("\n\n"));
        if let Ok(path) = std::env::var("MILAH_AIRY_OUT") {
            std::fs::write(path, &out).unwrap();
        }
    }

    /// Texte d'une page gardé si le son le suit, transcription sinon (Whisper seul) :
    /// MILAH_ASR_MODEL=ggml-….bin MILAH_TEST_AUDIO=son.mp3 MILAH_TEST_LANG=fr cargo test --lib reference_live -- --ignored --nocapture
    /// (copier d'abord binaries/milah-whisper-aarch64-apple-darwin en target/debug/deps/milah-whisper)
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn reference_live() {
        let (Ok(whisper), Ok(audio)) = (std::env::var("MILAH_ASR_MODEL"), std::env::var("MILAH_TEST_AUDIO")) else { return };
        let lang = std::env::var("MILAH_TEST_LANG").unwrap_or_else(|_| "fr".into());
        let engine = crate::ai::Engine::new();
        // un texte sans rapport avec le son : Milah transcrit
        let other = "Ogni mattina, Marta saliva le scale strette del vecchio faro. Dall'alto, il mare sembrava infinito e calmo.";
        let (heard, _) = lesson_transcript(&engine, Path::new(&whisper), None, Path::new(&audio), &lang, Some(other), |_| {}).await.unwrap();
        assert_ne!(heard, other);
        // le texte de la page : un titre en plus, un mot sur dix différent, autres paragraphes
        let words: Vec<&str> = heard.split_whitespace().collect();
        let body: Vec<String> = words.iter().enumerate().map(|(i, w)| if i % 10 == 5 { "autrement".to_string() } else { w.to_string() }).collect();
        let page = format!("Le journal du jour\n\n{}\n\n{}", body[..body.len() / 2].join(" "), body[body.len() / 2..].join(" "));
        let (text, timings) = lesson_transcript(&engine, Path::new(&whisper), None, Path::new(&audio), &lang, Some(&page), |_| {}).await.unwrap();
        let tm: Vec<[f64; 4]> = serde_json::from_str(&timings).unwrap();
        println!("transcription : {} mots ; texte de la page gardé : {} ; {} mots minutés, du {:.1} s au {:.1} s", words.len(), text == page, tm.len(), tm[0][2], tm.last().unwrap()[2]);
        assert_eq!(text, page);
        assert!(tm.len() > words.len() * 8 / 10);
    }

    /// Import réel de bout en bout (Whisper puis Qwen3-ASR ou Parakeet, recalage, mise en page) :
    /// MILAH_ASR_MODEL=ggml-….bin MILAH_ASR_DIR=dossier de Qwen3-ASR (ou MILAH_PARAKEET_DIR=dossier
    /// de Parakeet) MILAH_TEST_AUDIO=son.mp3 MILAH_TEST_LANG=it [MILAH_AIRY_OUT=texte.txt]
    /// cargo test --release --lib transcript_live -- --ignored --nocapture
    /// (copier d'abord binaries/milah-whisper-aarch64-apple-darwin en target/release/deps/milah-whisper)
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn transcript_live() {
        let (Ok(whisper), Ok(audio)) = (std::env::var("MILAH_ASR_MODEL"), std::env::var("MILAH_TEST_AUDIO")) else { return };
        let lang = std::env::var("MILAH_TEST_LANG").unwrap_or_else(|_| "it".into());
        let fine = if let Ok(model) = std::env::var("MILAH_PARAKEET_DIR") {
            // le moteur dans un dossier jetable
            let data = std::env::temp_dir().join("milah-parakeet-live");
            std::fs::create_dir_all(&data).unwrap();
            crate::sherpa::ensure(&data, crate::sherpa::Tool::Asr, Default::default(), |_, _| {}).await.unwrap();
            Some(Writer::Parakeet { data_dir: data, model: PathBuf::from(model) })
        } else {
            std::env::var("MILAH_ASR_DIR").ok().map(|d| {
                let files: Vec<PathBuf> = std::fs::read_dir(d).unwrap().filter_map(|e| e.ok()).map(|e| e.path()).collect();
                let pick = |mm: bool| files.iter().find(|p| {
                    let n = p.file_name().unwrap().to_string_lossy();
                    n.ends_with(".gguf") && n.starts_with("mmproj") == mm
                }).unwrap().clone();
                Writer::Qwen { model: pick(false), mmproj: pick(true) }
            })
        };
        let engine = crate::ai::Engine::new();
        let t = std::time::Instant::now();
        let mut stages = Vec::new();
        let (text, timings) = lesson_transcript(&engine, Path::new(&whisper), fine, Path::new(&audio), &lang, None, |e| {
            if let ImportEvent::Stage { stage } = e {
                stages.push(stage);
            }
        })
        .await
        .unwrap();
        let tm: Vec<[f64; 4]> = serde_json::from_str(&timings).unwrap();
        let paras = text.split("\n\n").count();
        println!("{:.0} s · étapes {stages:?} · {} mots minutés · {paras} paragraphes\n{}", t.elapsed().as_secs_f64(), tm.len(), text.split("\n\n").take(12).collect::<Vec<_>>().join("\n\n"));
        if let Ok(out) = std::env::var("MILAH_AIRY_OUT") {
            std::fs::write(out, &text).unwrap();
        }
        assert!(paras > 3 && !tm.is_empty());
    }

    #[test]
    fn hebrew_timings_align_with_pointed_text() {
        let words = vec![ww(" שלום", 0.1, 0.5), ww(" עולם", 0.5, 1.0)];
        let text = "📖 שָׁלוֹם־עוֹלָם";
        let (timings, coverage) = align_timings(text, "he", &words);
        let ranges: Vec<[f64; 4]> = serde_json::from_str(&timings).unwrap();
        assert_eq!(coverage, 1.0);
        assert_eq!(ranges, vec![[3.0, 10.0, 0.1, 0.5], [11.0, 17.0, 0.5, 1.0]]);
    }

    #[test]
    fn transcript_offsets() {
        let words = vec![
            WWord { w: " Hello".into(), t0: 0.0, t1: 0.4 },
            WWord { w: " world.".into(), t0: 0.4, t1: 0.9 },
            WWord { w: " Next".into(), t0: 3.0, t1: 3.4 },
        ];
        let (text, timings) = build_transcript(&words);
        assert_eq!(text, "Hello world.\n\nNext");
        let t: Vec<[f64; 4]> = serde_json::from_str(&timings).unwrap();
        assert_eq!(t[2][0] as usize, 14);
    }
}

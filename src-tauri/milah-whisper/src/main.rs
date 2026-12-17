//! milah-whisper : transcription locale avec horodatage par mot.
//!
//! Lancé par Milah comme processus séparé (whisper.cpp et llama.cpp embarquent
//! chacun leur propre copie de ggml, qu'on ne peut pas lier dans le même binaire).
//!
//! Usage : milah-whisper <modèle.bin> <fichier audio/vidéo> <code langue> [--pcm <sortie.f32>] [--cpu]
//! `--pcm` : enregistre aussi le son décodé (mono, 16 kHz, f32 petit-boutiste),
//! que Milah confie ensuite à Qwen3-ASR sans avoir à décoder le fichier.
//! `--cpu` : le processeur seul (choisi dans Milah, sous Windows) ; sinon la carte
//! graphique (Metal sur Mac, Vulkan sous Windows) si elle est là et a la place.
//! Sortie (stdout, une ligne JSON par événement) :
//!   {"type":"stage","stage":"decode"}
//!   {"type":"progress","value":42}
//!   {"type":"done","duration":123.4,"words":[{"w":" Hello","t0":0.12,"t1":0.48}, ...]}
//!   {"type":"error","message":"..."}
//!
//! Minutage des mots : alignement DTW de whisper.cpp, puis calage sur l'attaque
//! réelle de la voix (écart moyen mesuré : 30 à 45 ms, contre 0,4 s avant).

use std::fs::File;
use std::io::{BufRead, Write};
use std::path::Path;

use anyhow::{anyhow, Context, Result};
use serde::Deserialize;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymError;
use symphonia::core::formats::{FormatOptions, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::TimeBase;
use whisper_rs::{
    DtwMode, DtwModelPreset, DtwParameters, FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters,
};

mod timing;
use timing::{assemble, dtw_name, initial_prompt, refine, resample, Envelope, Tok, TARGET_RATE};

// Windows : Vulkan chargé seulement s'il est là (le même fichier que l'app)
#[cfg(windows)]
#[path = "../../src/vulkan.rs"]
mod vulkan;

fn emit(v: serde_json::Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{}", v);
    let _ = out.flush();
}

/// Décode n'importe quel fichier audio ou vidéo (MP3, AAC/M4A, MP4, WAV, FLAC, OGG…)
/// en échantillons mono f32, avec l'instant réel du premier échantillon conservé.
fn decode(path: &Path, clip: Option<(f64, f64)>) -> Result<(Vec<f32>, u32, Option<f64>)> {
    let file = File::open(path).with_context(|| format!("impossible d'ouvrir {}", path.display()))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|e| anyhow!("format non reconnu : {e}"))?;
    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL && t.codec_params.sample_rate.is_some())
        .ok_or_else(|| anyhow!("aucune piste audio trouvée"))?;
    let track_id = track.id;
    let rate = track.codec_params.sample_rate.unwrap_or(44_100);
    let start_ts = track.codec_params.start_ts;
    let timebase = track.codec_params.time_base.unwrap_or_else(|| TimeBase::new(1, rate));
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|e| anyhow!("codec non pris en charge : {e}"))?;
    if let Some((start, _)) = clip {
        // Preroll lets codecs with inter-frame dependencies settle. An
        // accurate MP3 seek may scan earlier packet headers without decoding them.
        if start > 0.25 {
            let ts = start_ts + timebase.calc_timestamp((start - 0.25).into());
            format.seek(SeekMode::Accurate, SeekTo::TimeStamp { ts, track_id })
                .map_err(|e| anyhow!("Couldn’t seek to the selected audio: {e}"))?;
            decoder.reset();
        }
    }

    let mut mono: Vec<f32> = Vec::new();
    let mut actual_start: Option<f64> = None;
    let mut buf: Option<SampleBuffer<f32>> = None;
    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(SymError::ResetRequired) => break,
            Err(e) => return Err(anyhow!("lecture interrompue : {e}")),
        };
        if packet.track_id() != track_id {
            continue;
        }
        let at = if let Some((_, end)) = clip {
            let time = timebase.calc_time(packet.ts().saturating_sub(start_ts));
            let at = time.seconds as f64 + time.frac;
            if at >= end { break; }
            at
        } else {
            0.0
        };
        match decoder.decode(&packet) {
            Ok(decoded) => {
                let spec = *decoded.spec();
                let ch = spec.channels.count().max(1);
                let needed = decoded.capacity() as u64;
                if buf.as_ref().map(|b| b.capacity() < decoded.capacity()).unwrap_or(true) {
                    buf = Some(SampleBuffer::<f32>::new(needed, spec));
                }
                let b = buf.as_mut().unwrap();
                b.copy_interleaved_ref(decoded);
                let samples = b.samples();
                let (start_frame, end_frame) = if let Some((from, to)) = clip {
                    let frames = samples.len() / ch;
                    let frame_at = |time: f64| (((time - at) * spec.rate as f64).round().max(0.0) as usize).min(frames);
                    (frame_at(from), frame_at(to))
                } else {
                    (0, samples.len() / ch)
                };
                if end_frame > start_frame && actual_start.is_none() && clip.is_some() {
                    actual_start = Some(at + start_frame as f64 / spec.rate as f64);
                }
                for frame in samples[start_frame * ch..end_frame * ch].chunks_exact(ch) {
                    mono.push(frame.iter().sum::<f32>() / ch as f32);
                }
            }
            Err(SymError::DecodeError(_)) => continue,
            Err(e) => return Err(anyhow!("décodage impossible : {e}")),
        }
    }
    Ok((mono, rate, actual_start))
}

/// Fils de calcul (8 au plus). Sous Windows, un par cœur physique :
/// l'hyperthreading ralentit ce qui se calcule sur le processeur.
fn threads() -> i32 {
    let n = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    #[cfg(windows)]
    let n = physical_cores().unwrap_or(n);
    n.min(8) as i32
}

#[cfg(windows)]
fn physical_cores() -> Option<usize> {
    use windows_sys::Win32::System::SystemInformation::{GetLogicalProcessorInformation, RelationProcessorCore, SYSTEM_LOGICAL_PROCESSOR_INFORMATION};
    let size = std::mem::size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION>();
    let mut len = 0u32;
    unsafe {
        GetLogicalProcessorInformation(std::ptr::null_mut(), &mut len);
        if (len as usize) < size {
            return None;
        }
        let mut buf: Vec<SYSTEM_LOGICAL_PROCESSOR_INFORMATION> = vec![std::mem::zeroed(); len as usize / size + 1];
        if GetLogicalProcessorInformation(buf.as_mut_ptr(), &mut len) == 0 {
            return None;
        }
        let n = (len as usize / size).min(buf.len());
        let cores = buf[..n].iter().filter(|i| i.Relationship == RelationProcessorCore).count();
        (cores > 0).then_some(cores)
    }
}

/// Windows : la carte graphique dédiée plutôt que celle intégrée au processeur.
/// whisper.cpp prend la première que Vulkan présente, souvent l'intégrée sur un
/// portable qui a les deux. Rang parmi les cartes graphiques.
#[cfg(windows)]
fn gpu_device() -> i32 {
    use whisper_rs_sys::{
        ggml_backend_dev_count, ggml_backend_dev_get, ggml_backend_dev_type, ggml_backend_dev_type_GGML_BACKEND_DEVICE_TYPE_GPU as GPU,
        ggml_backend_dev_type_GGML_BACKEND_DEVICE_TYPE_IGPU as IGPU,
    };
    let kinds: Vec<_> = unsafe { (0..ggml_backend_dev_count()).map(|i| ggml_backend_dev_type(ggml_backend_dev_get(i))).collect() };
    kinds.into_iter().filter(|k| *k == GPU || *k == IGPU).position(|k| k == GPU).unwrap_or(0) as i32
}

/// Têtes d'attention de référence pour l'alignement, selon le modèle (`timing::dtw_name`).
fn dtw_preset(model: &str) -> Option<DtwModelPreset> {
    Some(match dtw_name(model)? {
        "large-v3-turbo" => DtwModelPreset::LargeV3Turbo,
        "large-v3" => DtwModelPreset::LargeV3,
        "large-v2" => DtwModelPreset::LargeV2,
        "large-v1" => DtwModelPreset::LargeV1,
        "medium.en" => DtwModelPreset::MediumEn,
        "medium" => DtwModelPreset::Medium,
        "small.en" => DtwModelPreset::SmallEn,
        "small" => DtwModelPreset::Small,
        "base.en" => DtwModelPreset::BaseEn,
        "base" => DtwModelPreset::Base,
        "tiny.en" => DtwModelPreset::TinyEn,
        _ => DtwModelPreset::Tiny,
    })
}

/// Le modèle et son état de travail, sur la carte graphique ou sur le processeur.
fn load(model: &str, gpu: bool) -> Result<(WhisperContext, whisper_rs::WhisperState)> {
    let mut cparams = WhisperContextParameters::default();
    cparams.use_gpu(gpu);
    #[cfg(windows)]
    if gpu {
        cparams.gpu_device(gpu_device());
    }
    if std::env::var("MILAH_W_FA").is_ok() { cparams.flash_attn(true); } else // ESSAI
    if let Some(model_preset) = dtw_preset(model) {
        // l'alignement DTW exige l'attention classique
        cparams.flash_attn(false);
        cparams.dtw_parameters(DtwParameters { mode: DtwMode::ModelPreset { model_preset }, ..Default::default() });
    }
    let ctx = WhisperContext::new_with_params(model, cparams).map_err(|e| anyhow!("modèle Whisper illisible : {e:?}"))?;
    let state = ctx.create_state().map_err(|e| anyhow!("{e:?}"))?;
    Ok((ctx, state))
}

/// Truncate an alignment prompt hint safely on a UTF-8 char boundary so Whisper
/// locks onto the known chunk text without overflowing its prompt context.
fn build_prompt(lang: &str, hint: Option<&str>) -> Option<String> {
    let cleaned = hint
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default();
    let max_bytes = 180usize;
    let snippet = if cleaned.len() <= max_bytes {
        cleaned.as_str()
    } else {
        let mut end = max_bytes;
        while end > 0 && !cleaned.is_char_boundary(end) {
            end -= 1;
        }
        &cleaned[..end]
    };
    match (initial_prompt(lang), snippet.is_empty()) {
        (Some(base), true) => Some(base.to_string()),
        (Some(base), false) => Some(format!("{base}{snippet}")),
        (None, true) => None,
        (None, false) => Some(snippet.to_string()),
    }
}

fn transcribe_loaded(
    ctx: &WhisperContext,
    state: &mut whisper_rs::WhisperState,
    use_dtw: bool,
    audio: &[f32],
    lang: &str,
    fast: bool,
    prompt_hint: Option<&str>,
    clip: Option<(f64, f64)>,
    actual_start: Option<f64>,
) -> Result<(f64, Vec<timing::Word>)> {
    let eot = ctx.token_eot();
    let duration = audio.len() as f64 / TARGET_RATE as f64;
    let threads = threads();
    let strategy = if fast {
        SamplingStrategy::Greedy { best_of: 1 }
    } else {
        match std::env::var("MILAH_W_BEAM").ok().and_then(|v| v.parse::<i32>().ok()) {
            Some(0) => SamplingStrategy::Greedy { best_of: 1 },
            Some(b) => SamplingStrategy::BeamSearch { beam_size: b, patience: -1.0 },
            None => SamplingStrategy::BeamSearch { beam_size: 3, patience: -1.0 },
        }
    };
    let mut params = FullParams::new(strategy);
    params.set_n_threads(threads);
    params.set_language(Some(lang));
    let prompt_owned = build_prompt(lang, prompt_hint);
    if let Some(p) = prompt_owned.as_deref() {
        params.set_initial_prompt(p);
    }
    if fast {
        // Known-text realignment: skip multi-temperature retries and previous-chunk context carryover.
        params.set_temperature(0.0);
        params.set_temperature_inc(0.0);
        params.set_no_context(true);
    }
    params.set_translate(false);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params.set_token_timestamps(true);
    params.set_suppress_blank(true);
    params.set_progress_callback_safe(|p: i32| {
        emit(serde_json::json!({"type":"progress","value":p}));
    });

    emit(serde_json::json!({"type":"stage","stage":"transcribe","duration":duration}));
    state.full(params, audio).map_err(|e| anyhow!("transcription échouée : {e:?}"))?;
    if std::env::var("MILAH_W_TIMINGS").is_ok() {
        ctx.print_timings();
    }

    let segments: Vec<Vec<Tok>> = state
        .as_iter()
        .map(|seg| {
            (0..seg.n_tokens())
                .filter_map(|i| {
                    let tok = seg.get_token(i)?;
                    let bytes = tok.to_bytes().ok()?.to_vec();
                    let data = tok.token_data();
                    Some(Tok { id: tok.token_id(), bytes, t0: data.t0, t_dtw: data.t_dtw })
                })
                .collect()
        })
        .collect();
    let mut words = assemble(&segments, eot, use_dtw);
    let envelope = Envelope::new(audio);
    if lang == "zh" {
        timing::refine_mandarin(&mut words, &envelope, duration);
    } else {
        refine(&mut words, &envelope, duration);
    }
    if let Some((start, _)) = clip {
        let base = actual_start.unwrap_or(start);
        for word in &mut words {
            word.t0 += base;
            word.t1 += base;
        }
    }
    Ok((duration, words))
}

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum DaemonRequest {
    Align {
        media: String,
        lang: String,
        clip: Option<(f64, f64)>,
        #[serde(default)]
        fast: bool,
        prompt: Option<String>,
    },
    Quit,
}

fn run_daemon(model: &str, gpu: bool) -> Result<()> {
    emit(serde_json::json!({"type":"stage","stage":"model"}));
    let use_dtw = dtw_preset(model).is_some();
    let (ctx, mut state) = match load(model, gpu) {
        Err(_) if gpu && cfg!(windows) => load(model, false)?,
        r => r?,
    };
    emit(serde_json::json!({"type":"ready"}));

    let stdin = std::io::stdin();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(l) => l,
            Err(_) => break,
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: DaemonRequest = match serde_json::from_str(trimmed) {
            Ok(r) => r,
            Err(e) => {
                emit(serde_json::json!({"type":"error","message":format!("invalid request: {e}")}));
                continue;
            }
        };
        match req {
            DaemonRequest::Quit => break,
            DaemonRequest::Align { media, lang, clip, fast, prompt } => {
                let job = (|| -> Result<(f64, Vec<timing::Word>)> {
                    if let Some((start, end)) = clip {
                        anyhow::ensure!(
                            start.is_finite() && end.is_finite() && start >= 0.0 && end > start && end - start <= 620.0,
                            "Invalid audio clip range"
                        );
                    }
                    emit(serde_json::json!({"type":"stage","stage":"decode"}));
                    let (raw, rate, actual_start) = decode(Path::new(&media), clip)?;
                    if raw.is_empty() {
                        return Err(anyhow!("le fichier ne contient pas de son exploitable"));
                    }
                    let audio = resample(&raw, rate);
                    drop(raw);
                    transcribe_loaded(&ctx, &mut state, use_dtw, &audio, &lang, fast, prompt.as_deref(), clip, actual_start)
                })();
                match job {
                    Ok((duration, words)) => {
                        emit(serde_json::json!({"type":"done","duration":duration,"words":words}));
                    }
                    Err(e) => {
                        emit(serde_json::json!({"type":"error","message":format!("{e:#}")}));
                    }
                }
            }
        }
    }
    Ok(())
}

fn run() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("--daemon") {
        let model = args.get(2).ok_or_else(|| anyhow!("usage : milah-whisper --daemon <modèle> [--cpu]"))?;
        let gpu = !args.iter().any(|a| a == "--cpu");
        return run_daemon(model, gpu);
    }
    if args.len() < 4 {
        return Err(anyhow!("usage : milah-whisper <modèle> <média> <langue>"));
    }
    let (model, media, lang) = (&args[1], Path::new(&args[2]), args[3].clone());
    let pcm_out = args.iter().position(|a| a == "--pcm").and_then(|i| args.get(i + 1));
    let prompt_hint = args.iter().position(|a| a == "--prompt").and_then(|i| args.get(i + 1)).map(String::as_str);
    let fast = args.iter().any(|a| a == "--fast");
    let gpu = !args.iter().any(|a| a == "--cpu");

    let clip = if let Some(i) = args.iter().position(|a| a == "--clip") {
        let parse = |i| args.get(i).and_then(|v: &String| v.parse::<f64>().ok())
            .filter(|v| v.is_finite()).ok_or_else(|| anyhow!("Invalid audio clip range"));
        let (start, end) = (parse(i + 1)?, parse(i + 2)?);
        anyhow::ensure!(start >= 0.0 && end > start && end - start <= 620.0, "Invalid audio clip range");
        Some((start, end))
    } else { None };
    emit(serde_json::json!({"type":"stage","stage":"decode"}));
    let (raw, rate, actual_start) = decode(media, clip)?;
    if raw.is_empty() {
        return Err(anyhow!("le fichier ne contient pas de son exploitable"));
    }
    let audio = resample(&raw, rate);
    drop(raw);
    let duration = audio.len() as f64 / TARGET_RATE as f64;
    if let Some(out) = pcm_out {
        let bytes: Vec<u8> = audio.iter().flat_map(|x| x.to_le_bytes()).collect();
        std::fs::write(out, bytes).with_context(|| format!("impossible d'écrire {out}"))?;
    }

    emit(serde_json::json!({"type":"stage","stage":"model","duration":duration}));
    let use_dtw = dtw_preset(model).is_some();
    // Windows : une carte graphique sans la place pour Whisper laisse faire le processeur
    let (ctx, mut state) = match load(model, gpu) {
        Err(_) if gpu && cfg!(windows) => load(model, false)?,
        r => r?,
    };
    let (duration, words) = transcribe_loaded(&ctx, &mut state, use_dtw, &audio, &lang, fast, prompt_hint, clip, actual_start)?;
    emit(serde_json::json!({"type":"done","duration":duration,"words":words}));
    Ok(())
}

fn main() {
    if let Err(e) = run() {
        emit(serde_json::json!({"type":"error","message":format!("{e:#}")}));
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prompt_truncates_utf8_cleanly_and_keeps_zh_prefix() {
        let long_zh = "今天天气非常好，我们去公园散步吧。".repeat(20);
        let p = build_prompt("zh", Some(&long_zh)).unwrap();
        assert!(p.starts_with("以下是普通话的句子。"));
        assert!(p.len() <= 180 + "以下是普通话的句子。".len());
        assert_eq!(build_prompt("fr", Some("  Bonjour\nle   monde  ")).as_deref(), Some("Bonjour le monde"));
        assert_eq!(build_prompt("fr", Some("   ")), None);
        assert_eq!(build_prompt("zh", None).as_deref(), Some("以下是普通话的句子。"));
    }
}

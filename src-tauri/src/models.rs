//! Catalogue des modèles d'IA locaux et téléchargement (avec reprise).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};
use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;

/// Second fichier d'un modèle, téléchargé avec lui (partie audio de Qwen3-ASR).
#[derive(Clone, Debug)]
pub struct Companion {
    pub url: &'static str,
    pub file: &'static str,
    pub size: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct ModelInfo {
    pub id: &'static str,
    /// "llm" (traduction, explications), "asr" (transcription et minutage des
    /// mots), "asrtext" (texte des transcriptions, plus juste : Qwen3-ASR,
    /// Parakeet) ou "tts" (voix)
    pub kind: &'static str,
    pub name: &'static str,
    pub detail: &'static str,
    /// la même description, pour l'interface en anglais
    #[serde(skip)]
    pub detail_en: &'static str,
    pub size: u64,
    pub url: &'static str,
    /// fichier du modèle, ou dossier une fois l'archive (.tar.bz2) décompressée
    pub file: &'static str,
    pub ram_gb: u32,
    /// second fichier, compris dans `size`
    #[serde(skip)]
    pub companion: Option<Companion>,
    /// outil du moteur sherpa-onnx qui fait tourner le modèle (voix, Parakeet),
    /// téléchargé avec lui et compté dans `size`
    #[serde(skip)]
    pub engine: Option<crate::sherpa::Tool>,
}

pub const CATALOG: &[ModelInfo] = &[
    ModelInfo {
        id: "qwen3.5-0.8b",
        kind: "llm",
        name: "Qwen3.5 0.8B",
        detail: if cfg!(windows) { "Très rapide, pour les PC avec 8 Go de mémoire" } else { "Très rapide, pour les Mac avec 8 Go de mémoire" },
        detail_en: if cfg!(windows) { "Very fast, for PCs with 8 GB of memory" } else { "Very fast, for Macs with 8 GB of memory" },
        size: 532_517_120,
        url: "https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf",
        file: "Qwen3.5-0.8B-Q4_K_M.gguf",
        ram_gb: 8,
        companion: None,
        engine: None,
    },
    ModelInfo {
        id: "qwen3.5-2b",
        kind: "llm",
        name: "Qwen3.5 2B",
        detail: "L'équilibre idéal entre qualité et vitesse",
        detail_en: "The ideal balance between quality and speed",
        size: 1_280_835_840,
        url: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf",
        file: "Qwen3.5-2B-Q4_K_M.gguf",
        ram_gb: 8,
        companion: None,
        engine: None,
    },
    ModelInfo {
        id: "qwen3.5-4b",
        kind: "llm",
        name: "Qwen3.5 4B",
        detail: "Traductions nuancées, à partir de 16 Go",
        detail_en: "More nuanced translations, 16 GB of memory or more",
        size: 2_740_937_888,
        url: "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf",
        file: "Qwen3.5-4B-Q4_K_M.gguf",
        ram_gb: 16,
        companion: None,
        engine: None,
    },
    #[cfg(not(target_os = "ios"))]
    ModelInfo {
        id: "qwen3.5-9b",
        kind: "llm",
        name: "Qwen3.5 9B",
        detail: "Pour les explications complexes. Plus lent, 24 Go de mémoire conseillés.",
        detail_en: "For complex explanations. Slower, 24 GB of memory recommended.",
        size: 5_680_522_464,
        url: "https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/main/Qwen3.5-9B-Q4_K_M.gguf",
        file: "Qwen3.5-9B-Q4_K_M.gguf",
        ram_gb: 24,
        companion: None,
        engine: None,
    },
    ModelInfo {
        id: "whisper-small",
        kind: "asr",
        name: "Whisper Small",
        detail: "Transcription légère et rapide",
        detail_en: "Light and fast transcription",
        size: 190_000_000,
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin",
        file: "ggml-small-q5_1.bin",
        ram_gb: 8,
        companion: None,
        engine: None,
    },
    ModelInfo {
        id: "whisper-turbo",
        kind: "asr",
        name: "Whisper Large v3 Turbo",
        detail: "Transcription et minutage des mots, très précis, 99 langues",
        detail_en: "Transcription and word timing, very precise, 99 languages",
        size: 574_000_000,
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
        file: "ggml-large-v3-turbo-q5_0.bin",
        ram_gb: 8,
        companion: None,
        engine: None,
    },
    ModelInfo {
        id: "qwen3-asr-1.7b",
        kind: "asrtext",
        name: "Qwen3-ASR 1.7B",
        detail: "Texte des transcriptions plus juste que Whisper, sans phrase sautée, dans 15 langues ; Whisper garde le minutage des mots",
        detail_en: "More accurate transcripts than Whisper, with no skipped sentences, in 15 languages; Whisper still times the words",
        // modèle (2 165 Mo) + partie audio (356 Mo), téléchargés ensemble
        size: 2_165_034_944 + 355_709_344,
        url: "https://huggingface.co/ggml-org/Qwen3-ASR-1.7B-GGUF/resolve/main/Qwen3-ASR-1.7B-Q8_0.gguf",
        file: "Qwen3-ASR-1.7B-Q8_0.gguf",
        ram_gb: 16,
        companion: Some(Companion {
            url: "https://huggingface.co/ggml-org/Qwen3-ASR-1.7B-GGUF/resolve/main/mmproj-Qwen3-ASR-1.7B-Q8_0.gguf",
            file: "mmproj-Qwen3-ASR-1.7B-Q8_0.gguf",
            size: 355_709_344,
        }),
        engine: None,
    },
    ModelInfo {
        id: "parakeet-v3",
        kind: "asrtext",
        name: "Parakeet V3",
        detail: "Texte des transcriptions plus juste que Whisper et bien ponctué, rapide et léger, dans 18 langues européennes ; Whisper garde le minutage des mots",
        detail_en: "More accurate, well-punctuated transcripts than Whisper, fast and light, in 18 European languages; Whisper still times the words",
        // modèle compressé (tools/build_parakeet.py, 1 018 Mo) + moteur sherpa-onnx (20,3 Mo)
        size: 1_018_368_000 + crate::sherpa::SIZE,
        url: "https://github.com/LivingTwice/lumen/releases/download/parakeet-1/parakeet-tdt-0.6b-v3-q8.tar",
        file: "parakeet-tdt-0.6b-v3-q8",
        ram_gb: 8,
        companion: None,
        engine: Some(crate::sherpa::Tool::Asr),
    },
    ModelInfo {
        id: "supertonic-3",
        kind: "tts",
        name: "Supertonic 3",
        detail: "Voix naturelle pour les mots, les expressions et l'audio des leçons, dans 31 langues, toutes sauf le chinois",
        detail_en: "Natural voice for words, phrases and lesson audio, in 31 languages, all but Chinese",
        // modèle (128,8 Mo) + moteur sherpa-onnx (20,3 Mo), téléchargés ensemble
        size: 128_774_318 + crate::sherpa::SIZE,
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2",
        file: "sherpa-onnx-supertonic-3-tts-int8-2026-05-11",
        ram_gb: 8,
        companion: None,
        engine: Some(crate::sherpa::Tool::Tts),
    },
];

pub fn find(id: &str) -> Option<&'static ModelInfo> {
    CATALOG.iter().find(|m| m.id == id)
}

pub fn models_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("models")
}

pub fn path_of(data_dir: &Path, m: &ModelInfo) -> PathBuf {
    models_dir(data_dir).join(m.file)
}

/// Fichier partiel d'un téléchargement interrompu (reprise possible).
pub fn part_of(data_dir: &Path, m: &ModelInfo) -> PathBuf {
    path_of(data_dir, m).with_extension("part")
}

/// Archive à décompresser dans un dossier : .tar.bz2, ou .tar seul (Parakeet :
/// ses poids ne gagnent que 6 % à la compression, autant ne pas attendre).
fn is_archive(m: &ModelInfo) -> bool {
    m.url.ends_with(".tar.bz2") || m.url.ends_with(".tar")
}

/// Chemin du second fichier d'un modèle, s'il en a un.
pub fn companion_path(data_dir: &Path, m: &ModelInfo) -> Option<PathBuf> {
    m.companion.as_ref().map(|c| models_dir(data_dir).join(c.file))
}

pub fn installed(data_dir: &Path, m: &ModelInfo) -> bool {
    let p = path_of(data_dir, m);
    if let Some(tool) = m.engine {
        return p.is_dir() && crate::sherpa::ready(data_dir, tool);
    }
    if m.kind == "llm" {
        return p.metadata().is_ok_and(|meta| meta.is_file() && meta.len() == m.size);
    }
    p.exists() && companion_path(data_dir, m).is_none_or(|c| c.exists())
}

#[derive(Serialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DownloadEvent {
    Progress { received: u64, total: u64, speed: f64 },
    Done,
}

// Hugging Face LFS object IDs for the Q4_K_M files. Verify once, before
// atomically promoting a resumed download. Never hash gigabytes at startup.
fn verify_weights(path: &Path, id: &str, cancel: &AtomicBool) -> Result<bool> {
    use std::io::Read;
    let expected = match id {
        "qwen3.5-0.8b" => "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517",
        "qwen3.5-2b" => "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
        "qwen3.5-4b" => "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4",
        "qwen3.5-9b" => "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8",
        _ => return Err(anyhow!("No checksum for {id}")),
    };
    let mut file = std::fs::File::open(path)?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 1024 * 1024];
    loop {
        if cancel.load(Ordering::Relaxed) { return Err(anyhow!("annulé")); }
        let n = file.read(&mut buffer)?;
        if n == 0 { break; }
        hash.update(&buffer[..n]);
    }
    Ok(hex::encode(hash.finalize()) == expected)
}

pub async fn download(
    data_dir: &Path,
    m: &ModelInfo,
    cancel: Arc<AtomicBool>,
    mut on_event: impl FnMut(DownloadEvent),
) -> Result<()> {
    let dir = models_dir(data_dir);
    tokio::fs::create_dir_all(&dir).await?;
    if installed(data_dir, m) {
        on_event(DownloadEvent::Done);
        return Ok(());
    }
    // la voix et Parakeet ont besoin du moteur : téléchargé d'abord, compté dans la progression
    let mut base = 0u64;
    if let Some(tool) = m.engine {
        crate::sherpa::ensure(data_dir, tool, cancel.clone(), |received, _| {
            on_event(DownloadEvent::Progress { received, total: m.size, speed: 0.0 });
        })
        .await?;
        base = crate::sherpa::SIZE;
    }
    // second fichier d'abord (le plus petit), compté dans la progression
    if let (Some(c), Some(cpath)) = (&m.companion, companion_path(data_dir, m)) {
        if !cpath.exists() {
            let cpart = cpath.with_extension("part");
            // la barre de progression porte sur les deux fichiers
            let mut whole = |e: DownloadEvent| {
                on_event(match e {
                    DownloadEvent::Progress { received, speed, .. } => DownloadEvent::Progress { received, total: m.size, speed },
                    e => e,
                })
            };
            fetch_resumable(c.url, &cpart, 0, m.size, cancel.clone(), &mut whole).await?;
            tokio::fs::rename(&cpart, &cpath).await?;
        }
        base = c.size;
    }
    let final_path = path_of(data_dir, m);
    let part = part_of(data_dir, m);
    if !(is_archive(m) && final_path.is_dir()) {
        let complete = m.kind == "llm" && tokio::fs::metadata(&part).await.is_ok_and(|md| md.len() == m.size);
        if !complete {
            fetch_resumable(m.url, &part, base, m.size, cancel.clone(), &mut on_event).await?;
        }
        if m.kind == "llm" {
            let path = part.clone();
            let id = m.id;
            if !tokio::task::spawn_blocking(move || verify_weights(&path, id, &cancel)).await?? {
                tokio::fs::remove_file(&part).await?;
                return Err(anyhow!(crate::i18n::t("Fichier endommagé. Relancez le téléchargement.", "Model verification failed. Download again.")));
            }
        }
    }
    if is_archive(m) {
        extract_archive(&part, &dir, &final_path).await?;
        let _ = tokio::fs::remove_file(&part).await;
    } else {
        tokio::fs::rename(&part, &final_path).await?;
    }
    on_event(DownloadEvent::Done);
    Ok(())
}

/// Télécharge `url` dans `part`, en reprenant là où un essai précédent s'était
/// arrêté. `base` : octets déjà comptés avant ce fichier (progression globale).
pub async fn fetch_resumable(
    url: &str,
    part: &Path,
    base: u64,
    expected: u64,
    cancel: Arc<AtomicBool>,
    on_event: &mut impl FnMut(DownloadEvent),
) -> Result<()> {
    let mut start: u64 = tokio::fs::metadata(part).await.map(|md| md.len()).unwrap_or(0);

    let client = reqwest::Client::builder()
        .user_agent("Milah/2 (+language reader)")
        .connect_timeout(Duration::from_secs(20))
        .build()?;
    let mut req = client.get(url);
    if start > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={start}-"));
    }
    let resp = req.send().await?;
    let status = resp.status();
    if status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        let length = resp.headers().get(reqwest::header::CONTENT_RANGE)
            .and_then(|value| value.to_str().ok()).and_then(|s| s.strip_prefix("bytes */"))
            .and_then(|s| s.parse::<u64>().ok());
        if start > 0 && length == Some(start) { return Ok(()); }
        if start > 0 { tokio::fs::remove_file(part).await?; }
        return Err(anyhow!(crate::i18n::t("Reprise impossible. Réessayez.", "Could not resume. Retry the download.")));
    }
    if !(status.is_success()) {
        return Err(anyhow!(crate::tr!("téléchargement refusé ({status})", "download refused ({status})")));
    }
    if start > 0 && status != reqwest::StatusCode::PARTIAL_CONTENT {
        start = 0; // le serveur ne gère pas la reprise : on recommence
    }
    let total = if status == reqwest::StatusCode::PARTIAL_CONTENT {
        let range = resp.headers().get(reqwest::header::CONTENT_RANGE).and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix(&format!("bytes {start}-"))).and_then(|v| v.split_once('/'))
            .and_then(|(end, size)| Some((end.parse::<u64>().ok()?, size.parse::<u64>().ok()?)));
        let Some((_, size)) = range.filter(|&(end, size)| end >= start && end < size) else {
            return Err(anyhow!(crate::i18n::t("Reprise invalide.", "Invalid download range.")));
        };
        size.saturating_add(base)
    } else {
        resp.content_length().map(|l| l + base).unwrap_or(expected)
    };
    let mut file = if start > 0 {
        tokio::fs::OpenOptions::new().append(true).open(part).await?
    } else {
        tokio::fs::File::create(part).await?
    };
    let mut received = start + base;
    let mut last = Instant::now();
    let mut window_bytes = 0u64;
    let mut speed = 0.0f64;
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            file.flush().await?;
            return Err(anyhow!("annulé"));
        }
        let chunk = chunk?;
        file.write_all(&chunk).await?;
        received += chunk.len() as u64;
        window_bytes += chunk.len() as u64;
        let el = last.elapsed();
        if el >= Duration::from_millis(250) {
            let inst = window_bytes as f64 / el.as_secs_f64();
            speed = if speed == 0.0 { inst } else { speed * 0.7 + inst * 0.3 };
            on_event(DownloadEvent::Progress { received, total, speed });
            last = Instant::now();
            window_bytes = 0;
        }
    }
    file.flush().await?;
    drop(file);
    if (status == reqwest::StatusCode::PARTIAL_CONTENT && received != total) || received < total.saturating_sub(1024) {
        return Err(anyhow!(crate::i18n::t("téléchargement incomplet, réessayez pour reprendre", "incomplete download, try again to resume")));
    }
    on_event(DownloadEvent::Progress { received, total, speed });
    Ok(())
}

/// Décompresse une archive .tar.bz2 dans un dossier provisoire, puis la met en
/// place d'un coup : un dossier présent est toujours un dossier complet.
async fn extract_archive(archive: &Path, dir: &Path, final_path: &Path) -> Result<()> {
    let tmp = dir.join(".extraction");
    let _ = tokio::fs::remove_dir_all(&tmp).await;
    tokio::fs::create_dir_all(&tmp).await?;
    // compressée ou non : tar s'en aperçoit seul
    #[cfg(not(any(windows, target_os = "ios")))]
    let ok = tokio::process::Command::new("tar").arg("-xf").arg(archive).arg("-C").arg(&tmp).output().await?.status.success();
    // Windows : décompressé ici (le tar de Windows 10 ne lit pas toujours le bzip2) ; iPhone et iPad aussi
    #[cfg(any(windows, target_os = "ios"))]
    let ok = {
        let (from, to) = (archive.to_path_buf(), tmp.clone());
        tokio::task::spawn_blocking(move || unpack_tar(&from, &to, None)).await?.is_ok()
    };
    if !ok {
        let _ = tokio::fs::remove_dir_all(&tmp).await;
        let _ = tokio::fs::remove_file(archive).await;
        return Err(anyhow!(crate::i18n::t("archive illisible, réessayez le téléchargement", "unreadable archive, try the download again")));
    }
    let name = final_path.file_name().ok_or_else(|| anyhow!("chemin invalide"))?;
    let inner = tmp.join(name);
    let src = if inner.is_dir() { inner } else { tmp.clone() };
    let _ = tokio::fs::remove_dir_all(final_path).await;
    tokio::fs::rename(&src, final_path).await?;
    let _ = tokio::fs::remove_dir_all(&tmp).await;
    Ok(())
}

/// Décompresse une archive .tar.bz2 ou .tar dans `dest` (`only` : seulement ces
/// chemins de l'archive). Sous Windows, à la place de `tar` ; les chemins qui
/// sortiraient de `dest` sont refusés par la bibliothèque.
#[cfg(any(windows, target_os = "ios", test))]
pub(crate) fn unpack_tar(archive: &Path, dest: &Path, only: Option<&[String]>) -> Result<()> {
    use std::io::{BufRead, Read};
    std::fs::create_dir_all(dest)?;
    let mut reader = std::io::BufReader::new(std::fs::File::open(archive)?);
    // bzip2 se reconnaît à ses premiers octets (« BZh »)
    let bz = reader.fill_buf()?.starts_with(b"BZh");
    let stream: Box<dyn Read> = if bz { Box::new(bzip2::read::BzDecoder::new(reader)) } else { Box::new(reader) };
    let mut tar = tar::Archive::new(stream);
    let mut found = 0;
    for entry in tar.entries()? {
        let mut entry = entry?;
        let path = entry.path()?.to_string_lossy().replace('\\', "/");
        if let Some(list) = only {
            if !list.iter().any(|w| w == &path) {
                continue;
            }
        }
        if !entry.unpack_in(dest)? {
            return Err(anyhow!("archive : chemin refusé ({path})"));
        }
        found += 1;
    }
    if found == 0 {
        return Err(anyhow!(crate::i18n::t("archive illisible, réessayez le téléchargement", "unreadable archive, try the download again")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Archive de trois fichiers, comme celles des modèles et du moteur sherpa-onnx :
    /// .tar.bz2, ou .tar seul (Parakeet).
    fn archive(dir: &Path, bz: bool) -> PathBuf {
        let path = dir.join(if bz { "a.tar.bz2" } else { "a.tar" });
        let file = std::fs::File::create(&path).unwrap();
        let out: Box<dyn std::io::Write> = if bz { Box::new(bzip2::write::BzEncoder::new(file, bzip2::Compression::default())) } else { Box::new(file) };
        let mut b = tar::Builder::new(out);
        for (name, body) in [("moteur/bin/outil.exe", "outil"), ("moteur/lib/biblio.dll", "biblio"), ("moteur/LISEZMOI", "rien")] {
            let mut h = tar::Header::new_gnu();
            h.set_size(body.len() as u64);
            h.set_mode(0o755);
            h.set_cksum();
            b.append_data(&mut h, name, body.as_bytes()).unwrap();
        }
        b.into_inner().unwrap().flush().unwrap();
        path
    }

    #[test]
    fn unpacks_tar_like_tar() {
        let dir = std::env::temp_dir().join(format!("milah-untar-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        for bz in [true, false] {
            let a = archive(&dir, bz);
            // tout, comme `tar -xf`
            let all = dir.join("tout");
            unpack_tar(&a, &all, None).unwrap();
            assert_eq!(std::fs::read_to_string(all.join("moteur/lib/biblio.dll")).unwrap(), "biblio");
            assert!(all.join("moteur/LISEZMOI").exists());
            // seulement l'outil et sa bibliothèque, comme pour le moteur
            let some = dir.join("choix");
            let wanted = vec!["moteur/bin/outil.exe".to_string(), "moteur/lib/biblio.dll".to_string()];
            unpack_tar(&a, &some, Some(&wanted)).unwrap();
            assert!(some.join("moteur/bin/outil.exe").exists());
            assert!(!some.join("moteur/LISEZMOI").exists());
            // rien de ce qu'on cherche : erreur
            assert!(unpack_tar(&a, &dir.join("vide"), Some(&["autre".to_string()])).is_err());
            for d in ["tout", "choix", "vide"] {
                let _ = std::fs::remove_dir_all(dir.join(d));
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[test]
fn local_ai_incomplete_download_is_never_installed() {
    let root = std::env::temp_dir().join(format!("milah-model-test-{}", std::process::id()));
    std::fs::create_dir_all(models_dir(&root)).unwrap();
    for model in CATALOG.iter().filter(|m| m.kind == "llm") {
        std::fs::write(path_of(&root, model), b"GGUF").unwrap();
        assert!(!installed(&root, model), "{}", model.id);
        assert!(!verify_weights(&path_of(&root, model), model.id, &AtomicBool::new(false)).unwrap());
    }
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn local_ai_resume_rejects_wrong_ranges_and_recovers() {
    use std::io::{Read, Write};
    let part = std::env::temp_dir().join(format!("milah-resume-{}.part", std::process::id()));
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let resume = |response: &'static [u8]| {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/model", server.local_addr().unwrap());
        let worker = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut request = [0; 2048];
            let n = stream.read(&mut request).unwrap();
            assert!(String::from_utf8_lossy(&request[..n]).to_lowercase().contains("range: bytes=3-"));
            stream.write_all(response).unwrap();
        });
        let result = runtime.block_on(fetch_resumable(&url, &part, 0, 6, Arc::new(AtomicBool::new(false)), &mut |_| {}));
        worker.join().unwrap();
        result
    };
    std::fs::write(&part, b"abc").unwrap();
    assert!(resume(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 1-3/6\r\nContent-Length: 3\r\n\r\nbcd").is_err());
    assert_eq!(std::fs::read(&part).unwrap(), b"abc");
    resume(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 3-5/6\r\nContent-Length: 3\r\n\r\ndef").unwrap();
    assert_eq!(std::fs::read(&part).unwrap(), b"abcdef");
    std::fs::write(&part, b"abc").unwrap();
    assert!(resume(b"HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */2\r\nContent-Length: 0\r\n\r\n").is_err());
    assert!(!part.exists());
}

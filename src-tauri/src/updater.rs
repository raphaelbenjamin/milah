//! In-app updater backed by GitHub Releases (`raphaelbenjamin/milah`).
//!
//! Checks `releases/latest` for a newer semver release, verifies the macOS ZIP
//! archive against its published SHA-256 digest and deep `codesign` check, and
//! atomically swaps `Milah.app` in place so `proc::relaunch` opens the new
//! version cleanly.

use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use futures_util::StreamExt;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;

use crate::i18n::t;

const LATEST_RELEASE_URL: &str = "https://api.github.com/repos/raphaelbenjamin/milah/releases/latest";
const EXPECTED_BUNDLE_ID: &str = "com.raphaelbenjamin.milah";

static PENDING: Mutex<Option<UpdateInfo>> = Mutex::new(None);

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct UpdateInfo {
    pub available: bool,
    pub current_version: String,
    pub version: String,
    pub release_url: String,
    pub notes: String,
    pub asset_name: String,
    pub asset_url: String,
    pub sha256: String,
    pub size: u64,
    pub can_install: bool,
    pub install_blocked_reason: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct UpdateProgress {
    pub stage: String,
    pub percent: u8,
}

#[derive(Deserialize, Debug)]
struct GhRelease {
    tag_name: String,
    #[serde(default)]
    html_url: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Deserialize, Clone, Debug)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    digest: Option<String>,
}

fn client(read_timeout_secs: u64) -> Result<reqwest::Client> {
    let ua = format!("Milah/{}", env!("CARGO_PKG_VERSION"));
    reqwest::Client::builder()
        .user_agent(ua)
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(read_timeout_secs))
        .build()
        .context("HTTP client initialization failed")
}

/// Parses `milah-v2.0.62`, `v2.0.62`, or `2.0.62` into `(major, minor, patch)`.
pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let s = raw.trim();
    let s = s
        .strip_prefix("milah-v")
        .or_else(|| s.strip_prefix("milah-"))
        .or_else(|| s.strip_prefix('v'))
        .unwrap_or(s);
    let core = s.split(['-', '+']).next()?.trim();
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

pub fn format_semver(v: (u64, u64, u64)) -> String {
    format!("{}.{}.{}", v.0, v.1, v.2)
}

pub fn is_newer(candidate: &str, current: &str) -> bool {
    match (parse_semver(candidate), parse_semver(current)) {
        (Some(c), Some(cur)) => c > cur,
        _ => false,
    }
}

/// Extracts a 64-character lowercase SHA-256 hex string from a `.sha256` file
/// (`<hex>  <filename>`) or GitHub API `digest` (`sha256:<hex>`).
pub fn parse_sha256(text: &str) -> Option<String> {
    let trimmed = text.trim();
    let token = trimmed
        .strip_prefix("sha256:")
        .or_else(|| trimmed.strip_prefix("SHA256:"))
        .unwrap_or(trimmed)
        .split_whitespace()
        .next()?;
    if token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(token.to_ascii_lowercase())
    } else {
        None
    }
}

fn is_allowed_download_url(url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let host = host.to_ascii_lowercase();
    host == "github.com"
        || host.ends_with(".githubusercontent.com")
        || host == "objects.githubusercontent.com"
        || host == "release-assets.githubusercontent.com"
}

fn select_macos_asset<'a>(assets: &'a [GhAsset], arch: &str) -> Option<(&'a GhAsset, Option<&'a GhAsset>)> {
    let arch_tokens: &[&str] = match arch {
        "aarch64" | "arm64" => &["arm64", "aarch64"],
        "x86_64" | "x64" => &["x86_64", "x64", "intel"],
        _ => &[],
    };
    let is_mac_zip = |a: &GhAsset| {
        let lower = a.name.to_ascii_lowercase();
        lower.starts_with("milah") && lower.ends_with(".zip") && lower.contains("macos")
    };
    let zip = assets
        .iter()
        .find(|a| {
            let lower = a.name.to_ascii_lowercase();
            is_mac_zip(a) && arch_tokens.iter().any(|tok| lower.contains(tok))
        })
        .or_else(|| {
            assets.iter().find(|a| {
                let lower = a.name.to_ascii_lowercase();
                is_mac_zip(a) && lower.contains("universal")
            })
        })?;
    let sha_name = format!("{}.sha256", zip.name);
    let sha_asset = assets.iter().find(|a| a.name.eq_ignore_ascii_case(&sha_name));
    Some((zip, sha_asset))
}

#[cfg(target_os = "macos")]
fn bundle_install_status() -> (Option<PathBuf>, String) {
    let Some(bundle) = crate::proc::app_bundle() else {
        return (
            None,
            t(
                "Les mises à jour automatiques fonctionnent depuis l’application Milah.app.",
                "Automatic updates work only when running the packaged Milah.app.",
            )
            .into(),
        );
    };
    let path_str = bundle.to_string_lossy();
    if path_str.contains("/AppTranslocation/") || path_str.starts_with("/Volumes/") {
        return (
            None,
            t(
                "Déplacez Milah dans le dossier Applications pour installer les mises à jour automatiquement.",
                "Move Milah to the Applications folder to install updates automatically.",
            )
            .into(),
        );
    }
    let Some(parent) = bundle.parent() else {
        return (
            None,
            t("Dossier de l’application introuvable.", "Application folder not found.").into(),
        );
    };
    let probe = parent.join(format!(".milah-update-probe-{}", std::process::id()));
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&probe) {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            (Some(bundle), String::new())
        }
        Err(_) => (
            None,
            t(
                "Milah ne peut pas écrire dans ce dossier. Déplacez Milah dans Applications ou téléchargez la mise à jour depuis GitHub.",
                "Milah doesn't have permission to update this folder. Move Milah to Applications or download the update from GitHub.",
            )
            .into(),
        ),
    }
}

#[cfg(not(target_os = "macos"))]
fn bundle_install_status() -> (Option<PathBuf>, String) {
    (
        None,
        t(
            "Les mises à jour automatiques sont disponibles uniquement sur Mac.",
            "Automatic in-app updates are currently available on macOS only.",
        )
        .into(),
    )
}

/// Checks GitHub Releases for a newer Milah release.
pub async fn check_latest() -> Result<UpdateInfo> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let http = client(15)?;
    let resp = http
        .get(LATEST_RELEASE_URL)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|e| anyhow!(crate::tr!("Impossible de joindre GitHub : {e}", "Couldn't reach GitHub: {e}")))?;

    if !resp.status().is_success() {
        return Err(anyhow!(crate::tr!(
            "GitHub a répondu {}. Réessayez dans un instant.",
            "GitHub returned {}. Try again in a moment.",
            resp.status()
        )));
    }

    let release: GhRelease = resp
        .json()
        .await
        .map_err(|e| anyhow!(crate::tr!("Réponse GitHub illisible : {e}", "Couldn't read GitHub release info: {e}")))?;

    let (bundle, blocked_reason) = bundle_install_status();
    let Some(parsed_ver) = parse_semver(&release.tag_name) else {
        return Err(anyhow!(t(
            "Version distante non reconnue sur GitHub.",
            "Unrecognized release version on GitHub."
        )));
    };
    let latest_version = format_semver(parsed_ver);

    if release.draft || release.prerelease || !is_newer(&latest_version, &current) {
        *PENDING.lock() = None;
        return Ok(UpdateInfo {
            available: false,
            current_version: current,
            version: latest_version,
            release_url: release.html_url,
            notes: release.body.unwrap_or_default(),
            asset_name: String::new(),
            asset_url: String::new(),
            sha256: String::new(),
            size: 0,
            can_install: bundle.is_some(),
            install_blocked_reason: blocked_reason,
        });
    }

    let (zip, sha_asset) = select_macos_asset(&release.assets, std::env::consts::ARCH).ok_or_else(|| {
        anyhow!(t(
            "Aucune archive Mac compatible n’a été trouvée dans cette version.",
            "No compatible Mac download was found in this release."
        ))
    })?;

    if !is_allowed_download_url(&zip.browser_download_url) {
        return Err(anyhow!(t(
            "Adresse de téléchargement non reconnue.",
            "Unexpected download URL in release metadata."
        )));
    }

    let api_sha = zip.digest.as_deref().and_then(parse_sha256);
    let file_sha = if let Some(sa) = sha_asset {
        if is_allowed_download_url(&sa.browser_download_url) {
            let text = http.get(&sa.browser_download_url).send().await?.error_for_status()?.text().await?;
            parse_sha256(&text)
        } else {
            None
        }
    } else {
        None
    };

    let sha256 = match (api_sha, file_sha) {
        (Some(a), Some(f)) if a != f => {
            return Err(anyhow!(t(
                "L’empreinte SHA-256 de la mise à jour est incohérente.",
                "The release SHA-256 checksum does not match its metadata."
            )));
        }
        (Some(a), _) => a,
        (None, Some(f)) => f,
        (None, None) => {
            return Err(anyhow!(t(
                "Cette version GitHub ne contient pas d’empreinte SHA-256 vérifiable.",
                "This GitHub release does not include a verifiable SHA-256 checksum."
            )));
        }
    };

    let info = UpdateInfo {
        available: true,
        current_version: current,
        version: latest_version,
        release_url: release.html_url,
        notes: release.body.unwrap_or_default(),
        asset_name: zip.name.clone(),
        asset_url: zip.browser_download_url.clone(),
        sha256,
        size: zip.size,
        can_install: bundle.is_some(),
        install_blocked_reason: blocked_reason,
    };
    *PENDING.lock() = Some(info.clone());
    Ok(info)
}

/// Installs the update previously verified by `check_latest`.
pub async fn install_pending(on_progress: impl FnMut(UpdateProgress) + Send) -> Result<()> {
    let info = PENDING.lock().clone().ok_or_else(|| {
        anyhow!(t(
            "Vérifiez d’abord s’il existe une mise à jour.",
            "Check for updates first before installing."
        ))
    })?;
    let res = install_update(&info, on_progress).await;
    if res.is_ok() {
        *PENDING.lock() = None;
    }
    res
}

struct StageGuard(PathBuf);

impl Drop for StageGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Atomically replaces `current_app` with `new_app` (both on the same volume),
/// restoring `current_app` if the replacement rename fails.
pub fn swap_bundle(current_app: &Path, new_app: &Path) -> Result<()> {
    let parent = current_app.parent().ok_or_else(|| anyhow!("Missing parent directory"))?;
    let name = current_app
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| anyhow!("Invalid application bundle name"))?;
    let backup = parent.join(format!(".{name}.previous.{}", std::process::id()));
    if backup.exists() {
        let _ = std::fs::remove_dir_all(&backup);
    }
    std::fs::rename(current_app, &backup).context("Couldn't move current Milah.app aside")?;
    if let Err(err) = std::fs::rename(new_app, current_app) {
        let _ = std::fs::rename(&backup, current_app);
        return Err(anyhow!("Couldn't place updated Milah.app: {err}"));
    }
    let _ = std::fs::remove_dir_all(&backup);
    Ok(())
}

#[cfg(target_os = "macos")]
fn find_extracted_app(dir: &Path) -> Option<PathBuf> {
    let direct = dir.join("Milah.app");
    if direct.is_dir() {
        return Some(direct);
    }
    std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .find(|p| p.is_dir() && p.extension().and_then(|e| e.to_str()) == Some("app"))
}

#[cfg(target_os = "macos")]
fn verify_extracted_bundle(app: &Path, verify_codesign: bool) -> Result<()> {
    let exe = app.join("Contents/MacOS/milah");
    if !exe.is_file() {
        return Err(anyhow!(t(
            "L’archive téléchargée ne contient pas l’exécutable Milah.",
            "The downloaded archive does not contain the Milah executable."
        )));
    }
    let plist = app.join("Contents/Info.plist");
    let out = crate::proc::command("/usr/bin/plutil")
        .args(["-extract", "CFBundleIdentifier", "raw", "-o", "-"])
        .arg(&plist)
        .output()
        .context("Couldn't read Info.plist in downloaded app")?;
    let bundle_id = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if !out.status.success() || bundle_id != EXPECTED_BUNDLE_ID {
        return Err(anyhow!(t(
            "Identifiant d’application inattendu dans la mise à jour.",
            "Unexpected bundle identifier in the downloaded update."
        )));
    }
    if verify_codesign {
        let sig = crate::proc::command("/usr/bin/codesign")
            .args(["--verify", "--deep", "--strict"])
            .arg(app)
            .output()
            .context("Couldn't verify code signature")?;
        if !sig.status.success() {
            return Err(anyhow!(t(
                "La vérification de la signature de l’application a échoué.",
                "Code signature verification failed for the downloaded update."
            )));
        }
    }
    Ok(())
}

/// Downloads, verifies, extracts, and atomically installs the update on macOS.
#[cfg(target_os = "macos")]
pub async fn install_update(
    info: &UpdateInfo,
    mut on_progress: impl FnMut(UpdateProgress) + Send,
) -> Result<()> {
    if !info.available || info.asset_url.is_empty() || info.sha256.len() != 64 {
        return Err(anyhow!(t("Aucune mise à jour vérifiée à installer.", "No verified update available to install.")));
    }
    if !is_allowed_download_url(&info.asset_url) {
        return Err(anyhow!(t("Adresse de téléchargement non reconnue.", "Unexpected download URL.")));
    }
    let (bundle, reason) = bundle_install_status();
    let current_app = bundle.ok_or_else(|| anyhow!(reason))?;
    let parent = current_app.parent().ok_or_else(|| anyhow!("Missing parent folder"))?;

    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let stage_dir = parent.join(format!(".milah-update-{}-{nonce}", std::process::id()));
    std::fs::create_dir_all(&stage_dir).context("Couldn't create staging directory")?;
    let _guard = StageGuard(stage_dir.clone());

    let zip_path = stage_dir.join("update.zip");
    on_progress(UpdateProgress { stage: "downloading".into(), percent: 0 });

    let http = client(600)?;
    let resp = http
        .get(&info.asset_url)
        .send()
        .await
        .map_err(|e| anyhow!(crate::tr!("Téléchargement impossible : {e}", "Download failed: {e}")))?;
    if !resp.status().is_success() {
        return Err(anyhow!(crate::tr!(
            "Le téléchargement a échoué (HTTP {}).",
            "Download failed (HTTP {}).",
            resp.status()
        )));
    }

    let total = resp.content_length().unwrap_or(info.size);
    let mut file = tokio::fs::File::create(&zip_path).await.context("Couldn't create update archive")?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut last_pct: u8 = 0;
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| anyhow!(crate::tr!("Téléchargement interrompu : {e}", "Download interrupted: {e}")))?;
        hasher.update(&chunk);
        file.write_all(&chunk).await?;
        received += chunk.len() as u64;
        if total > 0 {
            let pct = ((received as f64 / total as f64) * 100.0).min(99.0) as u8;
            if pct > last_pct {
                last_pct = pct;
                on_progress(UpdateProgress { stage: "downloading".into(), percent: pct });
            }
        }
    }
    file.flush().await?;
    drop(file);

    on_progress(UpdateProgress { stage: "verifying".into(), percent: 100 });
    let digest = hex::encode(hasher.finalize());
    if !digest.eq_ignore_ascii_case(&info.sha256) {
        return Err(anyhow!(t(
            "Le fichier téléchargé est corrompu (SHA-256 différent). Réessayez.",
            "Downloaded file failed SHA-256 verification. Please try again."
        )));
    }

    on_progress(UpdateProgress { stage: "extracting".into(), percent: 100 });
    let extracted_dir = stage_dir.join("extracted");
    std::fs::create_dir_all(&extracted_dir)?;
    let extract_out = crate::proc::tokio_command("/usr/bin/ditto")
        .args(["-x", "-k"])
        .arg(&zip_path)
        .arg(&extracted_dir)
        .output()
        .await
        .context("Couldn't run ditto to extract update")?;
    if !extract_out.status.success() {
        return Err(anyhow!(t(
            "Impossible de décompresser la mise à jour.",
            "Couldn't extract the downloaded update archive."
        )));
    }

    let new_app = find_extracted_app(&extracted_dir).ok_or_else(|| {
        anyhow!(t(
            "L’archive téléchargée ne contient pas Milah.app.",
            "The downloaded archive did not contain Milah.app."
        ))
    })?;

    verify_extracted_bundle(&new_app, true)?;

    // Strip any quarantine flag so the updated bundle opens cleanly on relaunch.
    let _ = crate::proc::command("/usr/bin/xattr")
        .args(["-dr", "com.apple.quarantine"])
        .arg(&new_app)
        .output();

    on_progress(UpdateProgress { stage: "installing".into(), percent: 100 });
    swap_bundle(&current_app, &new_app)?;
    on_progress(UpdateProgress { stage: "ready".into(), percent: 100 });
    Ok(())
}

#[cfg(not(target_os = "macos"))]
pub async fn install_update(
    _info: &UpdateInfo,
    mut _on_progress: impl FnMut(UpdateProgress) + Send,
) -> Result<()> {
    Err(anyhow!(t(
        "Les mises à jour automatiques sont disponibles uniquement sur Mac.",
        "Automatic in-app updates are currently available on macOS only."
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_parsing_and_comparison() {
        assert_eq!(parse_semver("milah-v2.0.62"), Some((2, 0, 62)));
        assert_eq!(parse_semver("v2.0.61"), Some((2, 0, 61)));
        assert_eq!(parse_semver("2.1.0"), Some((2, 1, 0)));
        assert_eq!(parse_semver("not-a-version"), None);
        assert!(is_newer("milah-v2.0.62", "2.0.61"));
        assert!(is_newer("2.1.0", "2.0.99"));
        assert!(!is_newer("milah-v2.0.61", "2.0.61"));
        assert!(!is_newer("2.0.60", "2.0.61"));
    }

    #[test]
    fn sha256_parsing_and_asset_selection() {
        let hex64 = "5bf3e8c21645dee8cf0f29adcc2623d48515156d78d740856b59f8c66a867d3b";
        assert_eq!(parse_sha256(&format!("sha256:{hex64}")).as_deref(), Some(hex64));
        assert_eq!(parse_sha256(&format!("{hex64}  Milah-2.0.62-macOS-arm64.zip\n")).as_deref(), Some(hex64));
        assert_eq!(parse_sha256("short"), None);

        let assets = vec![
            GhAsset {
                name: "Milah-2.0.62-macOS-arm64.zip".into(),
                browser_download_url: "https://github.com/raphaelbenjamin/milah/releases/download/milah-v2.0.62/Milah-2.0.62-macOS-arm64.zip".into(),
                size: 100,
                digest: Some(format!("sha256:{hex64}")),
            },
            GhAsset {
                name: "Milah-2.0.62-macOS-arm64.zip.sha256".into(),
                browser_download_url: "https://github.com/raphaelbenjamin/milah/releases/download/milah-v2.0.62/Milah-2.0.62-macOS-arm64.zip.sha256".into(),
                size: 95,
                digest: None,
            },
        ];
        let (zip, sha) = select_macos_asset(&assets, "aarch64").expect("arm64 asset");
        assert_eq!(zip.name, "Milah-2.0.62-macOS-arm64.zip");
        assert_eq!(sha.map(|s| s.name.as_str()), Some("Milah-2.0.62-macOS-arm64.zip.sha256"));
        assert!(select_macos_asset(&assets, "x86_64").is_none());
        assert!(is_allowed_download_url(&zip.browser_download_url));
        assert!(!is_allowed_download_url("http://github.com/foo.zip"));
        assert!(!is_allowed_download_url("https://evil.example/foo.zip"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn bundle_extract_verify_and_atomic_swap() {
        let root = std::env::temp_dir().join(format!("milah-updater-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();

        let mk_app = |dir: &Path, marker: &str, bundle_id: &str| {
            let macos = dir.join("Contents/MacOS");
            std::fs::create_dir_all(&macos).unwrap();
            std::fs::write(macos.join("milah"), marker).unwrap();
            let plist = format!(
                r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>{bundle_id}</string></dict></plist>"#
            );
            std::fs::write(dir.join("Contents/Info.plist"), plist).unwrap();
        };

        let installed = root.join("Milah.app");
        mk_app(&installed, "old-v2.0.61", EXPECTED_BUNDLE_ID);

        let stage = root.join("stage");
        let new_app = stage.join("Milah.app");
        mk_app(&new_app, "new-v2.0.62", EXPECTED_BUNDLE_ID);

        verify_extracted_bundle(&new_app, false).expect("valid bundle id and executable");

        let bad_app = root.join("Bad.app");
        mk_app(&bad_app, "bad", "com.example.other");
        assert!(verify_extracted_bundle(&bad_app, false).is_err());

        swap_bundle(&installed, &new_app).expect("atomic swap succeeds");
        assert_eq!(std::fs::read_to_string(installed.join("Contents/MacOS/milah")).unwrap(), "new-v2.0.62");
        assert!(!new_app.exists());

        let _ = std::fs::remove_dir_all(&root);
    }
}

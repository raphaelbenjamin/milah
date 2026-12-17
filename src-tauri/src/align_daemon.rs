//! Persistent warm `milah-whisper --daemon` manager with automatic idle memory release.
//!
//! Keeps a single Whisper context resident in Metal/CPU memory only while active
//! alignment requests are flowing (eliminating the 2–4 s cold model load per chunk),
//! cancels cleanly when the user seeks or disables auto-alignment, and automatically
//! shuts down after `IDLE_TTL` so idle memory drops back to zero.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, Result};

use crate::media::{ImportEvent, WWord};

#[cfg(not(target_os = "ios"))]
use std::process::Stdio;
#[cfg(not(target_os = "ios"))]
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
#[cfg(not(target_os = "ios"))]
use tokio::process::{Child, ChildStdin, ChildStdout};

/// Release the warm model automatically after 45 seconds of inactivity.
#[cfg(not(target_os = "ios"))]
const IDLE_TTL: Duration = Duration::from_secs(45);

#[cfg(not(target_os = "ios"))]
struct DaemonProc {
    model: PathBuf,
    gpu: bool,
    child: Child,
    stdin: ChildStdin,
    lines: Lines<BufReader<ChildStdout>>,
}

#[cfg(not(target_os = "ios"))]
impl DaemonProc {
    fn matches(&mut self, model: &Path, gpu: bool) -> bool {
        self.model == model && self.gpu == gpu && matches!(self.child.try_wait(), Ok(None))
    }

    async fn shutdown(mut self) {
        let _ = self.stdin.write_all(b"{\"cmd\":\"quit\"}\n").await;
        let _ = self.stdin.flush().await;
        let _ = tokio::time::timeout(Duration::from_millis(250), self.child.wait()).await;
        let _ = self.child.kill().await;
    }
}

pub struct AlignDaemon {
    #[cfg(not(target_os = "ios"))]
    inner: Arc<tokio::sync::Mutex<Option<DaemonProc>>>,
    #[cfg(not(target_os = "ios"))]
    epoch: Arc<AtomicU64>,
}

impl Default for AlignDaemon {
    fn default() -> Self {
        Self::new()
    }
}

impl AlignDaemon {
    pub fn new() -> Self {
        Self {
            #[cfg(not(target_os = "ios"))]
            inner: Arc::new(tokio::sync::Mutex::new(None)),
            #[cfg(not(target_os = "ios"))]
            epoch: Arc::new(AtomicU64::new(0)),
        }
    }

    /// Immediately shut down any warm aligner process and release its RAM / GPU memory.
    pub async fn release(&self) {
        #[cfg(not(target_os = "ios"))]
        {
            self.epoch.fetch_add(1, Ordering::SeqCst);
            let old = self.inner.lock().await.take();
            if let Some(proc) = old {
                proc.shutdown().await;
            }
        }
    }

    /// Synchronous best-effort cleanup when the app exits.
    pub fn release_blocking(&self) {
        #[cfg(not(target_os = "ios"))]
        {
            self.epoch.fetch_add(1, Ordering::SeqCst);
            if let Ok(mut guard) = self.inner.try_lock() {
                if let Some(mut proc) = guard.take() {
                    let _ = proc.child.start_kill();
                }
            }
        }
    }

    /// Align an audio clip using the warm `milah-whisper --daemon` process.
    #[cfg(not(target_os = "ios"))]
    pub async fn align_clip(
        &self,
        model: &Path,
        media: &Path,
        lang: &str,
        clip: (f64, f64),
        fast: bool,
        prompt: Option<&str>,
        cancel: &AtomicBool,
        mut on_event: impl FnMut(ImportEvent),
    ) -> Result<Vec<WWord>> {
        if cancel.load(Ordering::Relaxed) {
            return Err(anyhow!("annulé"));
        }
        crate::ai::cpu_check()?;
        let gpu = crate::ai::gpu_wanted();
        let mut guard = self.inner.lock().await;
        self.epoch.fetch_add(1, Ordering::SeqCst);

        let needs_spawn = match guard.as_mut() {
            Some(proc) => !proc.matches(model, gpu),
            None => true,
        };
        if needs_spawn {
            if let Some(old) = guard.take() {
                old.shutdown().await;
            }
            let proc = spawn_daemon(model, gpu, cancel, &mut on_event).await?;
            *guard = Some(proc);
        }

        let req = serde_json::json!({
            "cmd": "align",
            "media": media.to_string_lossy(),
            "lang": lang,
            "clip": [clip.0, clip.1],
            "fast": fast,
            "prompt": prompt,
        });
        let payload = format!("{req}\n");
        let proc = guard.as_mut().ok_or_else(|| anyhow!("aligner unavailable"))?;
        if let Err(e) = async {
            proc.stdin.write_all(payload.as_bytes()).await?;
            proc.stdin.flush().await?;
            Ok::<_, std::io::Error>(())
        }
        .await
        {
            *guard = None;
            return Err(anyhow!("aligner write failed: {e}"));
        }

        let res = read_response(proc, cancel, &mut on_event).await;
        match &res {
            Ok(_) => {
                let ticket = self.epoch.fetch_add(1, Ordering::SeqCst) + 1;
                schedule_idle_release(Arc::clone(&self.inner), Arc::clone(&self.epoch), ticket);
            }
            Err(e) => {
                // On cancel or transport failure, drop the daemon immediately so GPU work stops.
                if e.to_string() == "annulé" || !matches!(proc.child.try_wait(), Ok(None)) {
                    if let Some(mut dead) = guard.take() {
                        let _ = dead.child.start_kill();
                    }
                } else {
                    let ticket = self.epoch.fetch_add(1, Ordering::SeqCst) + 1;
                    schedule_idle_release(Arc::clone(&self.inner), Arc::clone(&self.epoch), ticket);
                }
            }
        }
        res
    }
}

#[cfg(not(target_os = "ios"))]
fn schedule_idle_release(
    inner: Arc<tokio::sync::Mutex<Option<DaemonProc>>>,
    epoch: Arc<AtomicU64>,
    ticket: u64,
) {
    tokio::spawn(async move {
        tokio::time::sleep(IDLE_TTL).await;
        if epoch.load(Ordering::SeqCst) != ticket {
            return;
        }
        let old = {
            let mut guard = inner.lock().await;
            if epoch.load(Ordering::SeqCst) != ticket {
                return;
            }
            guard.take()
        };
        if let Some(proc) = old {
            proc.shutdown().await;
        }
    });
}

#[cfg(not(target_os = "ios"))]
async fn spawn_daemon(
    model: &Path,
    gpu: bool,
    cancel: &AtomicBool,
    on_event: &mut impl FnMut(ImportEvent),
) -> Result<DaemonProc> {
    let bin = crate::media::sidecar_path()?;
    let mut cmd = crate::proc::tokio_command(bin);
    cmd.arg("--daemon").arg(model);
    if !gpu {
        cmd.arg("--cpu");
    }
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()?;
    let stdin = child.stdin.take().ok_or_else(|| anyhow!("stdin unavailable"))?;
    let stdout = child.stdout.take().ok_or_else(|| anyhow!("stdout unavailable"))?;
    let mut proc = DaemonProc {
        model: model.to_path_buf(),
        gpu,
        child,
        stdin,
        lines: BufReader::new(stdout).lines(),
    };
    loop {
        let next = tokio::select! {
            line = proc.lines.next_line() => line?,
            _ = wait_cancel(cancel) => {
                let _ = proc.child.start_kill();
                return Err(anyhow!("annulé"));
            }
        };
        let Some(line) = next else {
            return Err(anyhow!(crate::i18n::t(
                "le moteur d’alignement s’est arrêté au démarrage",
                "the alignment engine stopped while loading",
            )));
        };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) else {
            continue;
        };
        match v["type"].as_str() {
            Some("stage") => {
                on_event(ImportEvent::Stage { stage: v["stage"].as_str().unwrap_or("").to_string() });
            }
            Some("ready") => return Ok(proc),
            Some("error") => {
                let msg = v["message"]
                    .as_str()
                    .unwrap_or(crate::i18n::t("erreur inconnue", "unknown error"));
                return Err(anyhow!("{msg}"));
            }
            _ => {}
        }
    }
}

#[cfg(not(target_os = "ios"))]
async fn read_response(
    proc: &mut DaemonProc,
    cancel: &AtomicBool,
    on_event: &mut impl FnMut(ImportEvent),
) -> Result<Vec<WWord>> {
    loop {
        let next = tokio::select! {
            line = proc.lines.next_line() => line?,
            _ = wait_cancel(cancel) => return Err(anyhow!("annulé")),
        };
        let Some(line) = next else {
            return Err(anyhow!(crate::i18n::t(
                "la transcription s'est arrêtée sans résultat",
                "the transcription stopped without a result",
            )));
        };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) else {
            continue;
        };
        match v["type"].as_str() {
            Some("stage") => {
                on_event(ImportEvent::Stage { stage: v["stage"].as_str().unwrap_or("").to_string() });
            }
            Some("progress") => {
                on_event(ImportEvent::Progress { value: v["value"].as_f64().unwrap_or(0.0) });
            }
            Some("done") => {
                let words: Vec<WWord> = serde_json::from_value(v["words"].clone()).unwrap_or_default();
                return Ok(words);
            }
            Some("error") => {
                let msg = v["message"]
                    .as_str()
                    .unwrap_or(crate::i18n::t("erreur inconnue", "unknown error"));
                return Err(anyhow!("{msg}"));
            }
            _ => {}
        }
    }
}

#[cfg(not(target_os = "ios"))]
async fn wait_cancel(cancel: &AtomicBool) {
    while !cancel.load(Ordering::Relaxed) {
        tokio::time::sleep(Duration::from_millis(60)).await;
    }
}

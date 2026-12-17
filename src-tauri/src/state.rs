use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Arc;

use parking_lot::Mutex;
use rusqlite::Connection;

use crate::{ai::Engine, dict::Dicts};

pub struct AppState {
    pub data_dir: PathBuf,
    pub db: Mutex<Connection>,
    pub dicts: Dicts,
    pub ai: Engine,
    /// téléchargements de modèles et import LingQ en cours (annulables)
    pub downloads: Mutex<HashMap<String, Arc<AtomicBool>>>,
    /// voix naturelle : une prononciation à la fois ; une nouvelle demande
    /// rend caduques les préparations en attente
    pub voice_lock: tokio::sync::Mutex<()>,
    pub voice_epoch: AtomicU64,
    /// sauvegarde de la progression (iCloud Drive ou dossier choisi)
    pub backup: crate::backup::Tracker,
    /// synchronisation automatique Cloudflare D1 avec la PWA mobile
    pub mobile_sync: crate::mobile_sync::Tracker,
    /// Découvrir : ce que les sources proposent (cache à part, `discover.db`)
    pub discover: crate::discover::Store,
    /// niveau estimé par langue, avec l'empreinte des mots connus qui l'a donné
    pub levels: Mutex<HashMap<String, (String, crate::level::Estimate)>>,
    /// formats d'image que le moteur de la fenêtre sait lire (« vp9 », « av1 »),
    /// annoncés par l'interface au démarrage : les vidéos en ligne arrivent dans
    /// le plus léger d'entre eux (`media::video_format`)
    pub codecs: Mutex<Vec<String>>,
    /// active macOS window glass backend ("liquid-glass", "vibrancy-sidebar", "none")
    pub glass_backend: Mutex<String>,
    /// in-memory token cache keyed by lesson_id -> (text_fingerprint, tokens) so reopening
    /// long podcasts skips Jieba/UAX29 re-tokenization and never stalls SQLite
    pub token_cache: Mutex<HashMap<i64, (u64, Arc<Vec<crate::text::Token>>)>>,
    /// warm persistent alignment sidecar (`milah-whisper --daemon`) with automatic idle release
    pub aligner: crate::align_daemon::AlignDaemon,
}

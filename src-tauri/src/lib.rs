#[macro_use]
mod i18n;
mod ai;
mod align_daemon;
// iPhone et iPad : pont vers l'interface d'iOS (dossiers de l'app Fichiers, iCloud, haptique)
#[cfg(target_os = "ios")]
mod ios;
mod asr;
mod backup;
mod mobile_sync;
mod chatgpt;
mod chat_prompts;
#[cfg(not(target_os = "ios"))]
mod timing_range;
mod commands;
mod compress;
mod db;
mod dict;
mod discover;
mod langid;
mod level;
mod link;
mod lingq;
mod lyrics;
mod media;
mod captions;
mod models;
mod online;
mod parakeet;
mod podcast;
mod proc;
mod search;
mod sherpa;
// iPhone et iPad : la voix et Parakeet par la bibliothèque sherpa-onnx, dans l'app
#[cfg(target_os = "ios")]
mod sherpa_ios;
mod state;
mod sync;
mod text;
mod timeline;
mod tools;
mod updater;
mod user;
mod voice;
#[cfg(windows)]
mod vulkan;
// Whisper dans l'app : iPhone et iPad (essais sur Mac : MILAH_WHISPER_INAPP=1)
#[cfg(whisper_inapp)]
mod whisper;
mod ytnative;
#[cfg(windows)]
mod win;

use std::collections::HashMap;

use parking_lot::Mutex;
use tauri::Manager;

#[cfg(desktop)]
const PROFILE_ID: &str = "com.raphaelbenjamin.milah";
#[cfg(desktop)]
const LEGACY_PROFILE_ID: &str = "com.raphaelbenjamin.mila";

fn forbidden_external_data_dir(path: &std::path::Path) -> bool {
    path.components().any(|part| {
        part.as_os_str().to_str().is_some_and(|name| {
            let lower = name.to_ascii_lowercase();
            matches!(
                lower.as_str(),
                "com.raphaelbenjamin.umbra"
                    | "com.raphaelbenjamin.lumenhebrew"
                    | "com.livingtwice.lumen"
                    | "app.lumen.reader"
                    | "umbra"
                    | "lumen"
                    | "lumen hebrew"
            )
        })
    })
}

#[cfg(desktop)]
fn desktop_data_dir_with_override(
    path: std::path::PathBuf,
    override_dir: Option<std::path::PathBuf>,
) -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    let selected = match override_dir.filter(|p| !p.as_os_str().is_empty()) {
        Some(custom) => {
            if forbidden_external_data_dir(&custom) {
                return Err("Milah requires a separate data folder".into());
            }
            custom
        }
        None => {
            if path.file_name().and_then(|name| name.to_str()) != Some(PROFILE_ID) {
                return Err("Milah requires its own application data directory".into());
            }
            path
        }
    };
    if std::fs::symlink_metadata(&selected).is_ok_and(|metadata| metadata.is_symlink()) {
        return Err("Milah requires a data directory that is not a symbolic link".into());
    }
    Ok(selected)
}

#[cfg(desktop)]
fn desktop_data_dir(path: std::path::PathBuf) -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    let custom = std::env::var_os("MILAH_DATA_DIR")
        .or_else(|| std::env::var_os("MILA_DATA_DIR"))
        .filter(|value| !value.is_empty())
        .map(std::path::PathBuf::from);
    if tauri::is_dev() && custom.is_none() {
        return desktop_data_dir_with_override(path.clone(), Some(path.with_file_name("com.raphaelbenjamin.milah.development")));
    }
    let is_default = custom.is_none();
    let selected = desktop_data_dir_with_override(path.clone(), custom)?;
    if tauri::is_dev() {
        // Resolve existing ancestors before creating or opening the preview database.
        let mut ancestor = selected.as_path();
        while !ancestor.exists() {
            ancestor = ancestor.parent().ok_or("Invalid development profile")?;
        }
        if selected.components().any(|c| c == std::path::Component::ParentDir)
            || [path.clone(), path.with_file_name(LEGACY_PROFILE_ID)].iter().any(|production| {
                selected.starts_with(production)
                    || production.canonicalize().is_ok_and(|prod| ancestor.canonicalize().is_ok_and(|a| a.starts_with(prod)))
            })
        {
            return Err("Development requires an isolated Milah profile".into());
        }
    } else if is_default {
        migrate_desktop_profile(&selected)?;
    }
    Ok(selected)
}

#[cfg(desktop)]
fn migrate_desktop_profile(current: &std::path::Path) -> std::io::Result<()> {
    use std::{fs, io};

    match fs::symlink_metadata(current) {
        Ok(_) => return Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }

    let legacy = current.with_file_name(LEGACY_PROFILE_ID);
    match fs::symlink_metadata(&legacy) {
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => return Err(io::Error::other("The previous application profile is not a regular directory")),
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    }

    // Keep the database, SQLite sidecars, media and provider credentials together.
    fs::rename(&legacy, current)
}

#[cfg(all(test, desktop))]
#[test]
fn desktop_identity_rejects_foreign_profiles() {
    let base = std::env::temp_dir().join(format!("milah-identity-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let current = base.join("com.raphaelbenjamin.milah");
    let umbra = base.join("com.raphaelbenjamin.umbra");
    let lumen_hebrew = base.join("com.raphaelbenjamin.lumenhebrew");
    let official = base.join("app.lumen.reader");
    let disposable = base.join("disposable-profile");

    std::fs::create_dir_all(&umbra).unwrap();
    std::fs::create_dir_all(&lumen_hebrew).unwrap();
    std::fs::create_dir_all(&current).unwrap();
    std::fs::create_dir_all(&disposable).unwrap();

    // Even when foreign directories exist alongside Milah, Milah never redirects to them.
    assert_eq!(desktop_data_dir_with_override(current.clone(), None).unwrap(), current);
    assert!(desktop_data_dir_with_override(umbra.clone(), None).is_err());
    assert!(desktop_data_dir_with_override(lumen_hebrew.clone(), None).is_err());
    assert!(desktop_data_dir_with_override(official.clone(), None).is_err());

    // MILAH_DATA_DIR supports isolated disposable profiles while still blocking foreign app paths.
    assert_eq!(desktop_data_dir_with_override(current.clone(), Some(disposable.clone())).unwrap(), disposable);
    assert!(desktop_data_dir_with_override(current.clone(), Some(umbra)).is_err());
    assert!(desktop_data_dir_with_override(current, Some(official)).is_err());

    std::fs::remove_dir_all(base).unwrap();
}

#[cfg(all(test, desktop))]
#[test]
fn desktop_identity_migrates_existing_profile() {
    use std::fs;

    let base = std::env::temp_dir().join(format!("milah-migration-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&base);
    let legacy = base.join(LEGACY_PROFILE_ID);
    let current = base.join(PROFILE_ID);
    let media_dir = media::media_dir(&legacy);
    fs::create_dir_all(&media_dir).unwrap();
    let audio = media_dir.join("sample.m4a");
    fs::write(&audio, b"synthetic audio").unwrap();
    fs::write(legacy.join("chatgpt.json"), b"synthetic sign-in state").unwrap();
    let conn = db::open(&db::path(&legacy)).unwrap();
    db::setting_set(&conn, "ui_lang", "fr").unwrap();
    conn.execute(
        "INSERT INTO lessons(lang,title,kind,text,media_path,created_at) VALUES ('fr','Example','audio','Bonjour',?1,1)",
        [audio.to_string_lossy().as_ref()],
    ).unwrap();
    drop(conn);

    migrate_desktop_profile(&current).unwrap();
    assert!(!legacy.exists());
    let conn = db::open(&db::path(&current)).unwrap();
    assert_eq!(db::setting(&conn, "ui_lang").as_deref(), Some("fr"));
    assert_eq!(fs::read(current.join("chatgpt.json")).unwrap(), b"synthetic sign-in state");
    assert_eq!(db::rebase_media(&conn, &media::media_dir(&current)).unwrap(), 1);
    let stored: String = conn.query_row("SELECT media_path FROM lessons", [], |row| row.get(0)).unwrap();
    assert_eq!(fs::read(stored).unwrap(), b"synthetic audio");
    migrate_desktop_profile(&current).unwrap();
    fs::create_dir(&legacy).unwrap();
    migrate_desktop_profile(&current).unwrap();
    assert!(legacy.is_dir());
    drop(conn);
    fs::remove_dir_all(base).unwrap();
}

#[cfg(target_os = "macos")]
pub fn macos_reduce_transparency() -> bool {
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    unsafe {
        let ws: *mut AnyObject = msg_send![class!(NSWorkspace), sharedWorkspace];
        if ws.is_null() {
            return false;
        }
        msg_send![ws, accessibilityDisplayShouldReduceTransparency]
    }
}

#[cfg(not(target_os = "macos"))]
pub fn macos_reduce_transparency() -> bool {
    false
}

#[cfg(target_os = "macos")]
fn apply_macos_glass(window: &tauri::WebviewWindow) -> String {
    use window_vibrancy::{
        apply_liquid_glass, apply_vibrancy, LiquidGlassOptions, NSGlassEffectViewStyle,
        NSVisualEffectMaterial, NSVisualEffectState,
    };
    let mode = std::env::var("MILAH_GLASS_MODE").or_else(|_| std::env::var("MILA_GLASS_MODE")).unwrap_or_else(|_| "liquid".into());
    if mode.eq_ignore_ascii_case("off") {
        return "none".into();
    }
    if !mode.eq_ignore_ascii_case("vibrancy") {
        let options = LiquidGlassOptions::new(NSGlassEffectViewStyle::Regular);
        if apply_liquid_glass(window, options).is_ok() {
            return "liquid-glass".into();
        }
    }
    if apply_vibrancy(
        window,
        NSVisualEffectMaterial::Sidebar,
        Some(NSVisualEffectState::FollowsWindowActiveState),
        None,
    )
    .is_ok()
    {
        return "vibrancy-sidebar".into();
    }
    "none".into()
}

pub async fn preload_lessons_headless(
    data_dir: &std::path::Path,
    lesson_ids: &[i64],
) -> anyhow::Result<Vec<(i64, String, usize, usize)>> {
    commands::preload_lessons_headless(data_dir, lesson_ids).await
}

// iPhone et iPad : point d'entrée appelé par le projet Xcode (gen/apple)
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init()).plugin(tauri_plugin_opener::init());
    builder
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            #[cfg(desktop)]
            let data_dir = desktop_data_dir(data_dir)?;
            std::fs::create_dir_all(&data_dir)?;
            app.asset_protocol_scope().allow_directory(media::media_dir(&data_dir), true)?;
            // connexion à ChatGPT (jetons hors de la base, propres à cet appareil)
            chatgpt::init(&data_dir);
            let conn = db::open(&db::path(&data_dir))?;
            // langue de l'interface, des messages et des traductions
            i18n::set(&db::setting(&conn, "ui_lang").unwrap_or_default());
            // Windows : la carte graphique pour l'IA, sauf si l'apprenant a choisi le processeur
            ai::set_gpu(db::setting(&conn, "ai_gpu").as_deref() != Some("0"));
            // Rebase paths after a profile move before cleaning up unreferenced media.
            db::rebase_media(&conn, &media::media_dir(&data_dir))?;
            // allègement des médias : fichiers d'un travail interrompu, originaux mis de côté
            compress::sweep(&media::media_dir(&data_dir), |p| db::media_used(&conn, p, None));
            let resource_dir = app.path().resource_dir()?.join("dicts");
            let dicts = dict::Dicts::new(resource_dir, dict::dict_dir(&data_dir));
            let discover = discover::Store::open(&data_dir);
            #[cfg(target_os = "macos")]
            let glass_backend = app
                .get_webview_window("main")
                .map(|w| apply_macos_glass(&w))
                .unwrap_or_else(|| "none".into());
            #[cfg(not(target_os = "macos"))]
            let glass_backend = "none".to_string();
            eprintln!(
                "[milah-glass] backend={glass_backend} reduce_transparency={}",
                macos_reduce_transparency()
            );
            app.manage(state::AppState {
                data_dir,
                db: Mutex::new(conn),
                dicts,
                ai: ai::Engine::new(),
                downloads: Mutex::new(HashMap::new()),
                voice_lock: tokio::sync::Mutex::new(()),
                voice_epoch: std::sync::atomic::AtomicU64::new(0),
                backup: backup::Tracker::default(),
                mobile_sync: mobile_sync::Tracker::default(),
                discover,
                levels: Mutex::new(HashMap::new()),
                codecs: Mutex::new(Vec::new()),
                glass_backend: Mutex::new(glass_backend),
                token_cache: Mutex::new(HashMap::new()),
                aligner: align_daemon::AlignDaemon::new(),
            });
            // barre des menus (construite par l'interface, lib/menu.ts) : l'élément choisi lui
            // revient par son identifiant ; les actions JavaScript des éléments de sous-menus
            // sont oubliées par Tauri dès leur création (pas de barre des menus sur iPhone et iPad)
            #[cfg(desktop)]
            app.on_menu_event(|app, event| {
                let _ = tauri::Emitter::emit(app, "menu", event.id().as_ref());
            });
            // sauvegarde automatique, au plus toutes les 10 minutes
            tauri::async_runtime::spawn(backup::auto_loop(app.handle().clone()));
            // synchronisation automatique avec la PWA mobile (Cloudflare D1)
            tauri::async_runtime::spawn(mobile_sync::auto_loop(app.handle().clone()));
            // Découvrir : les sources des langues étudiées, relues une fois par jour
            tauri::async_runtime::spawn(discover::auto_loop(app.handle().clone()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::macos_accessibility_state,
            commands::app_relaunch,
            commands::app_update_check,
            commands::app_update_install,
            commands::settings_get,
            commands::settings_set,
            commands::lessons_list,
            commands::lesson_open,
            commands::lesson_terms,
            commands::lesson_audio_source,
            commands::reader_audio,
            commands::lesson_create,
            commands::lesson_update,
            commands::lesson_delete,
            commands::lessons_delete,
            commands::lessons_set_completed,
            commands::lesson_set_cover,
            commands::lesson_cover_fetch,
            commands::lesson_links,
            commands::playlists_list,
            commands::playlist_create,
            commands::playlist_update,
            commands::playlist_delete,
            commands::book_create,
            commands::book_group,
            commands::term_set,
            commands::record_word_encounter,
            commands::tutor_terms,
            commands::save_tutor_expression,
            commands::terms_mark_known,
            commands::terms_list,
            commands::stats,
            commands::activity_add,
            commands::export_vocab,
            commands::dict_lookup,
            commands::chinese_annotations,
            commands::check_pinyin_cache,
            commands::review_pinyin,
            commands::dict_status,
            commands::ai_word,
            commands::preload_word_batch,
            commands::ai_sentence,
            commands::ai_simplify,
            commands::ai_chunk_breakdown,
            commands::learning_phrase_glosses,
            commands::training_generate,
            commands::explain_selection,
            commands::explain_page_batch,
            commands::tutor_sentence,
            commands::ai_warmup,
            commands::gpu_info,
            commands::chats_list,
            commands::chat_open,
            commands::chat_create,
            commands::chat_update,
            commands::chat_delete,
            commands::chat_send,
            commands::lesson_timeline,
            commands::models_list,
            commands::model_download,
            commands::model_cancel,
            commands::model_delete,
            commands::tts_say,
            commands::azure_speech_config,
            commands::training_audio_ready,
            commands::azure_speech_clip,
            commands::lesson_voice,
            commands::read_file,
            commands::import_media,
            commands::list_import_folder,
            commands::import_subtitled_media,
            commands::link_probe,
            commands::youtube_dates,
            commands::import_link,
            commands::lesson_fetch_video,
            commands::media_codecs,
            commands::media_usage,
            commands::media_lighten,
            commands::lesson_resync,
            commands::lesson_resync_pages,
            commands::lesson_align_chunk,
            commands::lesson_align_release,
            commands::lingq_scan,
            commands::lingq_import,
            commands::lingq_cancel,
            commands::backup_status,
            commands::backup_run,
            commands::backup_list,
            commands::backup_restore,
            commands::backup_places,
            commands::backup_place_dir,
            commands::backup_pick_folder,
            commands::backup_sync,
            commands::backup_merge,
            commands::backup_import_original,
            commands::mobile_sync_status,
            commands::mobile_sync_configure,
            commands::mobile_sync_run,
            commands::mobile_sync_pairing_link,
            commands::haptic,
            commands::device_info,
            discover::show_cache,
            discover::show_feed,
            discover::show_analysis,
            discover::show_origin,
            commands::discover_list,
            commands::discover_refresh,
            commands::discover_mark,
            commands::discover_hide,
            commands::search_online,
            commands::media_stream,
            commands::song_find,
            commands::lyrics_find,
            commands::import_song,
            commands::gemini_check,
            commands::online_check,
            commands::chatgpt_status,
            commands::chatgpt_model_catalog,
            commands::chatgpt_sign_in,
            commands::chatgpt_sign_out,
            commands::podcast_create,
            commands::level_estimate,
            commands::text_stats,
        ])
        .build(tauri::generate_context!())
        .expect("Milah couldn't start")
        .run(|app, event| {
            // dernière sauvegarde en quittant, si la progression a changé
            if let tauri::RunEvent::Exit = event {
                if let Some(st) = app.try_state::<state::AppState>() {
                    st.ai.shutdown();
                    st.aligner.release_blocking();
                    backup::on_exit(&st);
                }
                // « Redémarrer » après une mise à jour : la nouvelle version, au premier plan
                proc::relaunch_on_exit();
            }
        });
}

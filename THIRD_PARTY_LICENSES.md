# Third-Party Licenses and Asset Inventory

Milah is distributed under the GNU General Public License v3.0 or later (`LICENSE`). All bundled and runtime third-party assets, fonts, libraries, dictionaries, and AI components remain under their respective permissive or share-alike licenses listed below.

## Upstream Attribution

- **Umbra** (`https://github.com/raphaelbenjamin/umbra`, commit `b2f29bf3e1f0a5478dcbc80e2737d31b53c1f710`, tag `v2.0.60`): GNU GPL-3.0-or-later
- **Lumen** (`https://github.com/LivingTwice/lumen`, © 2026 Ulysse Rives): GNU GPL-3.0-or-later

## Bundled Fonts (`@fontsource-variable/*`)

- **Geist** (`@fontsource-variable/geist`): SIL Open Font License 1.1 (OFL-1.1)
- **Inter** (`@fontsource-variable/inter`): SIL Open Font License 1.1 (OFL-1.1)
- **Literata** (`@fontsource-variable/literata`): SIL Open Font License 1.1 (OFL-1.1)
- **Newsreader** (`@fontsource-variable/newsreader`): SIL Open Font License 1.1 (OFL-1.1)

## Bundled Dictionaries (`src-tauri/resources/dicts/`)

- **Hebrew–English (`en-he.db.gz`)**: English Wiktionary via Kaikki / Wiktextract, CC BY-SA 4.0. See `src-tauri/resources/dicts/HEBREW-DICTIONARY-LICENSE.txt`.
- **Chinese–English (`en-zh-kaikki.db.gz`)**: CC-CEDICT (MDBG) + English Wiktionary via Kaikki / Wiktextract, CC BY-SA 4.0. See `src-tauri/resources/dicts/CHINESE-DICTIONARY-LICENSE.txt`.
- **Bundled European Dictionaries (`de.db.gz`, `en.db.gz`, `es.db.gz`, `it.db.gz`, `pt.db.gz`, `ru.db.gz`)**: Wiktionary / Kaikki extracts compiled by Lumen, CC BY-SA 4.0.
- **Additional On-Demand Dictionaries & Japanese (JMdict / KANJIDIC2)**: CC BY-SA 4.0 / Electronic Dictionary Research and Development Group (EDRDG) licence.

## Frontend Libraries (`package.json`)

- **React & React DOM** (`react`, `react-dom`): MIT
- **Zustand** (`zustand`): MIT
- **Motion** (`motion`): MIT
- **Tauri JS APIs** (`@tauri-apps/api`, `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-opener`): MIT / Apache-2.0
- **Mozilla Readability** (`@mozilla/readability`): Apache-2.0
- **JSZip** (`jszip`): MIT or GPL-3.0-or-later
- **PDF.js** (`pdfjs-dist`): Apache-2.0
- **hls.js** (`hls.js`): Apache-2.0
- **TypeScript / Vite / @vitejs/plugin-react**: Apache-2.0 / MIT

## Native Rust, Transcription, Segmentation, and AI Runtimes (`src-tauri/Cargo.toml`)

- **Tauri** (`tauri`, `tauri-build`, `tauri-plugin-dialog`, `tauri-plugin-opener`): MIT / Apache-2.0
- **SQLite** (`rusqlite` with `bundled` feature): MIT (SQLite itself is Public Domain)
- **whisper.cpp & `whisper-rs`** (`src-tauri/whisper/`, `src-tauri/lumen-whisper/`): MIT (see `src-tauri/whisper/LICENSE`)
- **llama.cpp & `llama-cpp-2`**: MIT
- **jieba-rs** (Chinese word segmentation + bundled dict): MIT
- **reqwest / tokio / serde / serde_json / flate2 / sha2 / hex / anyhow / base64 / chrono / parking_lot / unicode-segmentation / unicode-normalization / getrandom / futures-util / objc2**: MIT / Apache-2.0

## On-Demand Downloaded Models (User-Initiated)

- **Qwen3.5 & Qwen3-ASR**: Apache-2.0
- **NVIDIA Parakeet TDT 0.6B v3**: CC BY 4.0
- **Supertonic 3 TTS / sherpa-onnx**: Apache-2.0
- **OpenAI Whisper**: MIT

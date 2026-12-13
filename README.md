# Milah

Milah is a native macOS desktop application for language learning through immersive reading, synced listening, contextual AI lookup, and long-term vocabulary tracking.

## Highlights

- **Reading-first vocabulary tracking:** Every word is tracked automatically across your library—new words highlight in blue, learning words in amber, and known words fade into clean prose.
- **Contextual AI translations & Word Tutor:** Click any word or phrase for a translation tailored to its exact sentence, usage notes (`Insight`), and related forms (`Explore`).
  - **ChatGPT Plus / Pro (Recommended):** Sign in directly with your ChatGPT subscription—no API key required—for the sharpest translations, Tutor insights, and chapter preloading.
  - **Local on-device models (Free & Offline):** Download Qwen3.5 right onto your Mac for private, offline translation and Reader Chat with no subscription.
  - **Bring your own provider:** DeepSeek, Gemini, NVIDIA, Mistral, OpenAI API, Claude, OpenRouter, Ollama, and LM Studio are also supported.
- **Import anything:** Bring in EPUBs, PDFs, web articles, pasted text, podcasts, audio/video files, or YouTube videos with synchronized word-by-word highlighting via Whisper.
- **Multi-script support:** Full support for European languages, Hebrew (RTL + niqqud), Mandarin Chinese (word segmentation + contextual pinyin), Japanese, Arabic, and more.
- **Local-first & private:** Your library, vocabulary, and profile stay on your Mac, with optional encrypted cloud backups and optional Cloudflare D1 sync for the mobile reader companion.

## Data & Storage

- **Bundle Identifier:** `com.raphaelbenjamin.milah` (`Milah.app`)
- **Application Data Directory:** `~/Library/Application Support/com.raphaelbenjamin.milah` (or `MILAH_DATA_DIR` for isolated development/test profiles)
- **Backup Root:** `Milah` inside iCloud Drive or your chosen backup folder
- **ChatGPT OAuth Vault:** `<data_dir>/chatgpt.json` (kept strictly outside SQLite and backups)

## Development & Build (Apple Silicon)

Requirements: Node.js, Rust (`rustup`), CMake, and Xcode Command Line Tools.

```sh
npm ci
npm run build
npm run test:reader-dictionary
node --test scripts/reader-chunks.test.mjs scripts/milah-surfaces.test.mjs scripts/discover-feed.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

Run the browser dev preview (port `1429`):

```sh
npm run dev
```

Build the Whisper sidecar and macOS `.app` bundle:

```sh
npm run sidecar
npm run app:build -- --bundles app
```

Launch the compiled app with a disposable data directory:

```sh
MILAH_DATA_DIR=/tmp/milah-disposable src-tauri/target/release/bundle/macos/Milah.app/Contents/MacOS/milah
```

## License

Milah is licensed under the GNU General Public License v3.0 or later ([LICENSE](LICENSE)). See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for bundled fonts, dictionaries, libraries, and optional AI model licenses.

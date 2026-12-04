# Milah

Milah is an independent, redesigned macOS desktop application for daily language learning through reading, listening, and vocabulary building.

## Isolation & Data Directories

Milah runs completely independently from Umbra and Lumen:

- **Bundle Identifier**: `com.raphaelbenjamin.milah` (`Milah.app`)
- **Application Data Directory**: `~/Library/Application Support/com.raphaelbenjamin.milah` (or `MILAH_DATA_DIR` when explicitly overridden for disposable profiles)
- **Backup Root**: `Milah` inside iCloud Drive or your chosen backup folder (compatible with `FORMAT = 1` backup archives, without auto-redirecting to Umbra or Lumen folders)
- **ChatGPT OAuth Vault**: `<data_dir>/chatgpt.json` (app-owned sign-in screens branded as Milah, with `agent_name_hint = "Milah"`)
- **Updater**: Disabled in local builds (`canUpdate = false`) so Milah never polls Umbra release feeds

On first launch, the desktop app moves the previous default profile into the Milah data directory. Existing backups remain available, and the next desktop backup renames the backup folder where the provider allows it.

## Development & Build (Apple Silicon)

Requirements: Node.js, Rust (`rustup`), CMake, and Xcode Command Line Tools.

```sh
npm ci
npm run build
npm run test:reader-dictionary
node --test scripts/reader-chunks.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

To run the browser preview (port `1429`):

```sh
npm run dev
```

To build the Whisper sidecar and macOS `.app` bundle:

```sh
npm run sidecar
npm run app:build -- --bundles app
```

To launch the compiled app with a disposable data directory:

```sh
MILAH_DATA_DIR=/tmp/milah-disposable src-tauri/target/release/bundle/macos/Milah.app/Contents/MacOS/milah
```

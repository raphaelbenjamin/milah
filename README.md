# Mila

Mila is an independent, redesigned macOS desktop application for daily language learning through reading, listening, and vocabulary building.

Mila is derived from [Umbra](https://github.com/raphaelbenjamin/umbra) (branch `umbra`, commit `b2f29bf3e1f0a5478dcbc80e2737d31b53c1f710`, v2.0.60) and [Lumen](https://github.com/LivingTwice/lumen) by Ulysse Rives, and is licensed under [GNU GPLv3 or later](LICENSE).

## Isolation & Data Directories

Mila runs completely independently from Umbra and Lumen:

- **Bundle Identifier**: `com.raphaelbenjamin.mila` (`Mila.app`)
- **Application Data Directory**: `~/Library/Application Support/com.raphaelbenjamin.mila` (or `MILA_DATA_DIR` when explicitly overridden for disposable profiles)
- **Backup Root**: `Mila` inside iCloud Drive or your chosen backup folder (compatible with `FORMAT = 1` backup archives, without auto-redirecting to Umbra or Lumen folders)
- **ChatGPT OAuth Vault**: `<data_dir>/chatgpt.json` (app-owned sign-in screens branded as Mila, with `agent_name_hint = "Mila"`)
- **Updater**: Disabled in local builds (`canUpdate = false`) so Mila never polls Umbra release feeds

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
MILA_DATA_DIR=/tmp/mila-disposable src-tauri/target/release/bundle/macos/Mila.app/Contents/MacOS/mila
```

## Licensing & Attribution

- Application source code: GNU General Public License v3.0 or later ([LICENSE](LICENSE))
- Upstream projects: Umbra (`raphaelbenjamin/umbra`) and Lumen (`LivingTwice/lumen`, © 2026 Ulysse Rives)
- Third-party components, fonts, dictionaries, and AI runtimes: see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)

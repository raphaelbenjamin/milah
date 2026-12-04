# Mila — Project Handoff & Context (Archived Milestone 1 Reference)

> **Archived Milestone 1 Setup Record:** For the live cross-agent handoff (Antigravity ↔ Codex) and active Phase 4+ redesign state, read root [`HANDOFF.md`](../../HANDOFF.md), [`AGENTS.md`](../../AGENTS.md), [`DESIGN.md`](../../DESIGN.md), and [`REDESIGN_PROGRESS.md`](../../REDESIGN_PROGRESS.md).

Open **`/Users/benjaminlevy/Documents/Mila`** as your workspace in Antigravity or Codex so every chat has full project context.

---

## 1. Confirmed Decisions & Identity

- **App Name:** `Mila` (`Mila.app`, executable `mila`)
- **Bundle Identifier:** `com.raphaelbenjamin.mila`
- **New GitHub Repository:** `https://github.com/raphaelbenjamin/mila` (**Private**, under `raphaelbenjamin`)
- **Source Baseline:** `https://github.com/raphaelbenjamin/umbra` — branch `umbra`, commit `b2f29bf3e1f0a5478dcbc80e2737d31b53c1f710` (tag `v2.0.60`, "Release Umbra 2.0.60 with reader, AI and training updates")
- **Git Remotes:**
  - `origin` → `https://github.com/raphaelbenjamin/mila.git`
  - `upstream` → `https://github.com/raphaelbenjamin/umbra.git` (`push` set to `DISABLED`)
  - Baseline tag `baseline-umbra-v2.0.60` points to `b2f29bf3e1f0a5478dcbc80e2737d31b53c1f710`.
- **License & Attribution:** GNU GPL-3.0-or-later (`LICENSE`), preserving upstream attribution to **Umbra** (`raphaelbenjamin/umbra`) and **Lumen** (`LivingTwice/lumen`, © 2026 Ulysse Rives). Third-party asset/library inventory is in `THIRD_PARTY_LICENSES.md`.
- **Unrelated Project Warning:** An earlier project called **Sungold** is unrelated — never copy its prototypes, use it as upstream, or touch its data.

---

## 2. Hard Isolation Rules (Always Enforce)

- **NEVER** read, open, edit, quit, replace, reset, or migrate the original Umbra checkout, `/Applications/Umbra.app`, `~/Library/Application Support/com.raphaelbenjamin.umbra`, `com.raphaelbenjamin.lumenhebrew`, `app.lumen.reader`, `~/Documents/Umbra`, or `~/Documents/Lumen`.
- **NEVER** push to `raphaelbenjamin/umbra` (`upstream` push is `DISABLED`).
- **NEVER** publish a release or enable an auto-updater without explicit user approval (`canUpdate = false`, updater plugin and `umbra-release.yml` removed).
- Use **ONLY** synthetic sample data (`scripts/create-sample-data.mjs`) and disposable directories (e.g., `MILA_DATA_DIR=/tmp/mila-disposable-m1`) for testing.

---

## 3. What Has Already Been Completed (Milestone 1)

### Environment Installed
- `cmake 4.5.1` (Homebrew)
- `rustc 1.100.1` & `cargo 1.100.1` (`~/.cargo/bin` via `rustup`, `aarch64-apple-darwin`)
- `node v26.13.0` / `npm 11.20.0`
- All Cargo crates fetched and cached locally (`~/.cargo/registry`).
- `npm ci` installed (`node_modules` ready).
- `lumen-whisper` sidecar built (`src-tauri/binaries/lumen-whisper-aarch64-apple-darwin`).

### Isolation & Identity Changes Applied (Ready to Commit)
- `src-tauri/src/lib.rs`: `desktop_data_dir()` requires `com.raphaelbenjamin.mila` (zero fallback to `com.raphaelbenjamin.lumenhebrew` or `com.raphaelbenjamin.umbra`), supports `MILA_DATA_DIR` override for disposable profiles, explicitly rejects Umbra/Lumen directory names, and removes `tauri-plugin-updater`.
- `src-tauri/src/backup.rs`: `ROOT_NAME = "Mila"`, `LEGACY_ROOT_NAME` removed, `backup::root()` rejects Umbra/Lumen folder names, UI error copy updated to `Mila`, plus new regression test `sample_multilingual_backup_restores_covers_and_reports_missing_media`.
- `src-tauri/src/chatgpt.rs`: `AGENT_NAME = "Mila"` (`agent_name_hint` sent during fresh OpenAI OAuth registration), Mila-branded local callback HTML, PKCE/OAuth flow intact.
- `src-tauri/src/{online.rs,commands.rs,media.rs}`, `src-tauri/{Cargo.toml,tauri.conf.json,Info.plist,locales/*/InfoPlist.strings}`, `src-tauri/src/main.rs`: Rebranded to `mila` / `mila_lib` / `com.raphaelbenjamin.mila`, dev port `1429`, updater removed, `umbra-updater.json` and `.github/workflows/umbra-release.yml` deleted.
- Frontend (`package.json`, `vite.config.ts`, `index.html`, `src/App.tsx`, `src/lib/{updater,platform,mock,backup,menu,dialogs,online,lingq,discover}.ts`, `src/components/{Sidebar,BackupCard,News,Guide,Tour,Preview}.tsx`, `src/views/{BackupSection,Onboarding,Settings,Discover,chat/ChatThread,reader/Display,reader/WordPanel,reader/Player}.tsx`): Rebranded to `Mila`, isolated browser storage (`mila-mock-db`, `mila-platform`, port `1429`), disabled updater (`canUpdate = false`), updated `README.md` & created `THIRD_PARTY_LICENSES.md`.

### Verified So Far
- `npm run build` (`tsc -b && vite build`): **PASSED** (0 errors)
- `npm run test:reader-dictionary`: **PASSED** (2/2)
- `node --test scripts/reader-chunks.test.mjs`: **PASSED** (5/5)
- `npm run sidecar`: **PASSED** (`lumen-whisper-aarch64-apple-darwin` built)
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline`: **145 passed** inside sandbox; the 9 failures in sandbox were solely `Direct IP access is not allowed` on loopback `127.0.0.1` mock servers (`chatgpt`, `online`, `link`). Run outside sandbox (`BypassSandbox: true`) to verify all 155 tests pass.
- Synthetic sample generator & 11 baseline screenshots (`1440×900` & `980×640`) captured in `docs/milah/screenshots/baseline/` via `scripts/create-sample-data.mjs` and `scripts/capture-baseline.mjs`.

---

## 4. Exact Remaining Steps to Finish Milestone 1

Run from `/Users/benjaminlevy/Documents/Mila`:

1. **Run full Rust unit tests (with loopback network allowed):**
   ```sh
   export PATH="$HOME/.cargo/bin:$PATH"
   cargo test --manifest-path src-tauri/Cargo.toml --lib --offline
   ```
   Confirm all tests (including `desktop_identity_isolates_mila_from_umbra_and_lumen`, `sample_multilingual_backup_restores_covers_and_reports_missing_media`, and the 9 loopback `chatgpt`/`online`/`link` tests) pass.

2. **Build native `Mila.app` & verify bundle + disposable launch isolation:**
   ```sh
   export PATH="$HOME/.cargo/bin:$PATH"
   CARGO_NET_OFFLINE=true npm run app:build -- --bundles app
   /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' src-tauri/target/release/bundle/macos/Mila.app/Contents/Info.plist
   # Expect: com.raphaelbenjamin.mila
   rm -rf /tmp/mila-disposable-m1
   MILA_DATA_DIR=/tmp/mila-disposable-m1 src-tauri/target/release/bundle/macos/Mila.app/Contents/MacOS/mila &
   # Wait ~4s, verify /tmp/mila-disposable-m1/lumen.db exists, then terminate PID cleanly.
   ```

3. **Commit Milestone 1 & push incrementally to `origin`:**
   - Stage & commit on `main` (e.g. `chore: establish Mila identity, full data isolation, and GPLv3 attribution` + `test: add synthetic sample profile and backup restore compatibility test` + `docs: add parity inventory, handoff context, and baseline screenshots`).
   - Tag `milestone-1-baseline`.
   - Note: `origin` (`raphaelbenjamin/mila`) is currently empty because the initial ~101 MiB push hit an HTTP 408 timeout on slow upload bandwidth. Push incrementally:
     ```sh
     git config http.postBuffer 524288000
     # Push ~1/3 and ~2/3 ancestors from `git rev-list --reverse main` first:
     # git push origin <sha1>:refs/heads/main
     # git push origin <sha2>:refs/heads/main
     git push -u origin main
     git push origin baseline-umbra-v2.0.60 milestone-1-baseline
     ```

---

## 5. Upcoming Milestones (2–5)

Visual references: **Readwise Reader** (reading typography, contextual tools, personal collection feel), **Linear** (compact desktop navigation, density, restraint), **clean shadcn/ui** layouts (consistent controls/states). Preserve every feature and handler listed in `docs/milah/parity_inventory.md`.

- **Milestone 2:** Build visual token system + compact shell + redesigned Library (preserve cover aspect ratios, book grouping, language switcher clear of macOS traffic lights, search, filters, sorting, multi-select, import discoverability). Capture `1440×900` & `980×640` screenshots.
- **Milestone 3:** Redesign Reader (reading surface dominant, **single coherent top toolbar** with labeled tooltips—no duplicate overflow header, collapsible Dictionary/AI/Chat panel, normal + Chunk mode, Hebrew RTL + mixed text, Chinese pinyin/glosses, synchronized audio/video, manual completion).
- **Milestone 4:** Restyle & unify Training (direct nav placement, Vocabulary accessible cleanly), Import + Queue (coherent side tray/panel, background reading preserved), Progress, Discover/Playlists/Chat (clean secondary menu), and Settings (every option preserved, consistent row density & descriptions).
- **Milestone 5:** Locally installable `Mila.app` build tested end-to-end with a disposable profile, full regression & parity report, final screenshots, and handoff.

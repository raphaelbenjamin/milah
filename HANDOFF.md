# Mila — Live Cross-Agent Handoff (Antigravity ↔ Codex)

> Update this file incrementally after **every verified sub-step** so either **Google Antigravity** or **OpenAI Codex** can resume immediately at any usage-limit boundary.
> Milestone 1 setup history is archived in [`docs/mila/HANDOFF.md`](docs/mila/HANDOFF.md).

---

## Current checkout

Work on `codex/mila-reading-room`, based on the recoverable MVP at `85fac42`. The [production reconstruction log](#production-library-and-reader-reconstruction) is the live handoff. The earlier sections below record the MVP verification.

## 1. MVP checkpoint

- **Active Branch:** `redesign/liquid-glass` (based on `main` @ `ef5e60f`, tag `pre-redesign-baseline`)
- **Approved Visual Direction:** **Immersive (Direction 3)** — codified in [`DESIGN.md`](DESIGN.md)
- **Current Gate:** **Core Production Immersive Implementation COMPLETE & Verified in Packaged `Mila.app`**
- **Native Binary Ready:** [`src-tauri/target/release/bundle/macos/Mila.app`](src-tauri/target/release/bundle/macos/Mila.app) (`110.91 MiB`, `com.raphaelbenjamin.mila`) — connects automatically to Mila's SQLite data at `~/Library/Application Support/com.raphaelbenjamin.mila/lumen.db` (never touches Umbra/Lumen).

---

## 2. Why Prototype `?proto=1` Looked Empty vs. Native `Mila.app`

- In a web browser (`http://localhost:1429/`), `isTauri === false`, so `initApi()` reads `localStorage("mila-mock-db")` instead of Mila's native SQLite database (`~/Library/Application Support/com.raphaelbenjamin.mila/lumen.db`). If an empty mock DB already existed in `localStorage`, browser dev mode rendered 0 lessons.
- **Fix applied (`src/dev/DevBootstrap.tsx`):** Browser dev mode now auto-seeds `/__dev/sample-db.json` even when `mila-mock-db` already exists if it has 0 lessons, 0 terms, and `!onboarded`.
- **Native `Mila.app` (`isTauri === true`):** Reads and writes directly to `~/Library/Application Support/com.raphaelbenjamin.mila/lumen.db` (confirmed `63.6 MB` present on disk with `dicts/`, `media/`, `models/`, `chatgpt.json`).

---

## 3. Completed Work in This Pass

- **Design Tokens & Accessibility (`src/styles/tokens.css`, `src/main.tsx`):** Centralized Light/Dark semantic tokens, Reader word-status tints, `--ease-out: cubic-bezier(0.22, 1, 0.36, 1)`, and `[data-reduce-transparency="1"]` solid fallbacks.
- **Iconography & Artwork (`src/components/Icon.tsx`, `src/components/Cover.tsx`):** Migrated `<Icon>` API to `lucide-react` (`1.5px` stroke, distinct `vocab`/`BookMarked` vs `training`/`Layers`), removed overlaid `.book-jacket-title` on books, and enforced authentic cover ratios (`2:3` books/PDF, `1:1` audio/podcasts, `16:9` articles/videos).
- **Immersive Shell & Dock (`src/App.tsx`, `src/components/ImmersiveDock.tsx`, `src/styles/immersive.css`, `src/dev/DevBootstrap.tsx`):** Removed desktop sidebar and production `?proto=1` switcher/replay chrome; added centered frosted Liquid Glass bottom dock (`Library`, `Reader`, `Vocabulary`, `Training`, `Progress`, `…` overflow for `Playlists`/`Discover`/`Chat`/`Settings`/`Profile`, Language dropdown picker, appearance toggle, `+ Import`), wired Rust `reduce_transparency` onto `<html data-reduce-transparency>`, stretched `<GlassSystemProvider>` child wrapper to `100%`, and preserved `(20, 24)` traffic-light clearance (`padding-left: 88px`).
- **Functional Immersive Library (`src/views/Library.tsx`):** Removed `.glow-surface` / `.btn.glow` halos and marketing greeting banner, added floating translucent Search capsule, preserved resume spotlight, multi-select toolbar clearance (`bottom: 84px`), book grouping, filters, sorting, and Finder list mode.
- **Immersive Reader & Instant AI Translation (`src/views/reader/{Reader.tsx, WordPanel.tsx, WordFloat.tsx, translationCache.ts}`, `src/lib/reading.ts`):**
  - Defaulted `word_panel` to `"float"` (`⌃⌘I` toggles docked mode), added `2px` top `reader-progress-hairline`, removed obsolete `reader-side-toggle`, and updated `WordFloat` `maxY` to clear both `.player` and `.immersive-dock-wrap`.
  - Built bounded LRU (`500` entries) + in-flight deduplication (`translationCache.ts`): 0ms instant cache hits, `0ms` ChatGPT / `30ms` local debounce, race-safe rapid word selection, non-caching on failure, and explicit **Retry** button on error.
- **Static Quality Sweep:** Fixed all `9` pre-existing `impeccable detect src/ --json` findings across `app.css`, `chat.css`, `discover.css`, `news.css`, `onboarding.css`, `reader.css`, and `views.css`.

---

## 4. Verbatim Verified Build, Test & E2E Results

- `npm run build` (`tsc -b && vite build`): **PASSED** (`0` errors, `461ms` standalone / `871ms` in `app:build`, CSS `378.58 kB` / `62.88 kB` gzip including `open-glass-ui`, main JS `1,385.48 kB`).
- `.agent/skills/impeccable/scripts/impeccable detect src/ --json`: **`[]` (0 findings, exit 0)** (down from 9).
- JS Unit Tests:
  - `npm run test:reader-dictionary`: **2 / 2 passed** (`189.9ms`)
  - `node --test scripts/reader-chunks.test.mjs`: **5 / 5 passed** (`160.5ms`)
  - `node --test scripts/translation-cache.test.mjs`: **4 / 4 passed** (`151.7ms`)
- Rust Unit Tests (`PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline`): **155 passed, 0 failed, 38 ignored** (`1.40s`, after `cargo fetch --locked` restored `~/.cargo/registry/cache`).
- Headless E2E Core Workflow (`node scripts/verify-core-workflow.mjs`): **ALL E2E CORE WORKFLOW CHECKS PASSED**:
  - Library load -> Import multi-page French book -> Open in Reader (`1 / 7`) -> Paginate (`2 / 7`) -> Word click floating popover + AI translation -> 3 rapid consecutive clicks resolved to last clicked word -> Saved status=1 -> Full page reload persisted book, resumed at `2 / 7`, and retained word status=1.
- Visual Capture (`npm run visuals`): **16 / 16 PNGs** in `docs/mila/screenshots/latest/` + `compare.html`; visually inspected Light, Dark, `980×640`, Reader, Hebrew RTL popover, Vocabulary, Playlists, Settings, and Import.
- Packaged Native Bundle (`PATH="$HOME/.cargo/bin:$PATH" CARGO_NET_OFFLINE=true npm run app:build -- --bundles app`):
  - Built `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app` (`110.91 MiB`), `CFBundleIdentifier=com.raphaelbenjamin.mila`.
  - Disposable launch 1 & 2 (`MILA_DATA_DIR=/tmp/mila-e2e-app MILA_GLASS_MODE=liquid`): both **ALIVE**, logged `[mila-glass] backend=liquid-glass reduce_transparency=false`, created disposable DB (`4096 bytes`), **0** new crash reports in `~/Library/Logs/DiagnosticReports/`.

---

## 5. Pending Next Iterations (After User Daily Testing)

1. Interactive user desktop inspection of `Mila.app` (`open src-tauri/target/release/bundle/macos/Mila.app`) against real `~/Library/Application Support/com.raphaelbenjamin.mila/lumen.db` (test live Liquid Glass refraction, AI model/ChatGPT translations, EPUB/PDF import, Hebrew RTL, Chinese pinyin/chunking).
2. Remaining planned phases from `REDESIGN_PROGRESS.md`:
   - Phase 5 Pass 3 deep polish on secondary screens (`Vocabulary`, `Training`, `Progress`, `Discover`, `Playlists`, `Chat`, `Settings`) based on user feedback.
   - Phase 6–9: Emil Kowalski 8-step motion tuning, bundle optimization, `break-ui` edge-case stress testing, `learn-taste` preservation into `DESIGN.md`, and optional cleanup of unused `src/dev/prototypes/` files.

---

## 6. Local Tooling Reminder (Never Commit)

- Never stage or commit `.agent/`, `.agents/`, or `skills-lock.json`.
- Codex compatibility note: Codex reads `AGENTS.md` and `.agents/skills/` natively, and invokes `.agent/skills/impeccable/scripts/impeccable detect src/ --json` manually after UI edits.

## Production Library and Reader reconstruction

The user rejected the visual presentation at `85fac42`. The functional MVP is preserved on `redesign/liquid-glass`. Current work is on `codex/mila-reading-room`. Native window captures use a disposable SQLite copy of the synthetic French book, podcast and article fixture. The review scope is the shell, Library, Reader and contextual lookup.

- The first candidate produced `Finished 1 bundle at:` with `Mila.app (110.91 MiB)`. `npm run test:reader-dictionary` reported `ℹ pass 2` and `ℹ fail 0`. `node --test scripts/reader-chunks.test.mjs scripts/translation-cache.test.mjs` reported `ℹ pass 9` and `ℹ fail 0`. `.agent/skills/impeccable/scripts/impeccable detect src/ --json` returned `[]`.
- Opened the synthetic SQLite book *Le Phare du Nord* through the packaged Library. Clicked *carnet* in chapter 2 and observed `AXStaticText notebook` and `AXStaticText Translated on your Mac · no data sent` in the same word popover. The isolated profile contained the installed Qwen3.5 2B GGUF and had online inference disabled. The Rust log reported `[mila-glass] backend=liquid-glass reduce_transparency=false`.

- Packaged-window inspection caught a WebKit default button fill obscuring shelf artwork. Explicit button appearance and focus styling fixed the overlay. Secondary Reader commands moved into Reading tools.
- `PATH="$HOME/.cargo/bin:$PATH" MILA_DATA_DIR="$(mktemp -d /tmp/mila-room-tests.XXXXXX)" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline --locked` reported `test result: ok. 155 passed; 0 failed; 38 ignored; 0 measured; 0 filtered out; finished in 5.81s`.
- Dedicated local server `npm run dev -- --port 1439 --strictPort --host 127.0.0.1`, then `MILA_TEST_PORT=1439 node scripts/verify-core-workflow.mjs`. The browser harness uses an isolated Chromium profile, an OS-assigned debugging port and the browser preview translation backend. Output follows.

```text
PASS step 1: Immersive shell & Library loaded with sample lessons
PASS step 2-3: Imported book & opened in Immersive Reader
PASS step 4: Navigated page (1 / 5 -> 2 / 5)
PASS step 5: Floating AI popover appeared for "silencieuse" -> "“silencieuse” (preview)"
PASS step 6: Rapid clicks resolved cleanly to "une" -> "“une” (preview)"
PASS step 7: Full reload persisted book, resumed at 2 / 5, and kept word status=1
ALL E2E CORE WORKFLOW CHECKS PASSED
```

- Production presentation checkpoint `4903755`. Verified the neutral shelf surface, cover visibility and compact resume control in an actual WKWebView window. The MVP return point is `redesign/liquid-glass` at `85fac42`.
- A focused synthetic-language check exercised the production Reader in Chromium at 1440 × 900 with a stored line-height of 1.45. Hebrew rendered right-to-left with 1.8 leading across 42 tokens. Chinese retained the saved 1.45 leading across 45 tokens. All tested word bounds were within the viewport. The Hebrew minimum also applies to the hidden pagination measurement.
- Final native inference fixture uses a fresh synthetic SQLite database and a local Qwen3.5 2B Q4_K_M model. Before launch, the saved translation length for French `carnet` and the row count in `tcache` were both `0`.

## Full-App Liquid Glass & Reading Room Migration (Antigravity Continuation)

Extended Codex's `src/presentation/` Reading Room & Liquid Glass design system across all remaining views and shared controls on branch `codex/mila-reading-room` (after checkpointing Codex's recovered handoff docs at `b2439c5`):

- **Shared Surface & Control Layer (`src/presentation/surfaces.css`, `src/main.tsx`):**
  - Promoted Codex's warm-white (`#f8f8f5`) / charcoal (`#20211f`) Reading Room tokens (`--room-paper`, `--room-elev`, `--room-ink`, `--room-muted`, `--room-rule`, `--room-fill`, `--room-glass`, `--room-selected`, `--room-font`) across `:root` and `.app.immersive` (preserving Reader's 6 paper themes and writing-system rules).
  - Applied selective Liquid Glass (`backdrop-filter: blur(22px) saturate(165%)` with `[data-reduce-transparency="1"]` opaque fallback) strictly to floating chrome: `.menu`, `.sheet`, `.toast`, `.lib-selbar`, `.import-queue-*`, and `ImmersiveDock`.
  - Unified opaque content cards/tables, system-UI headings (`--font-display: var(--room-font)`), buttons (`.btn`, `.icon-btn`, `.mila-tool`), segmented controls, switches, inputs, selects, focus rings (`2px solid AccentColor`), tactile press (`scale(0.97)`), and disabled/empty states.
- **Migrated Views to Shared `WindowBar`, `SearchField`, and `ToolButton`:**
  - `src/views/Vocabulary.tsx`: `WindowBar` with `SearchField` and CSV export `ToolButton`, RTL `dir="auto"` on term/translation/context cells, clean opaque table.
  - `src/views/Training.tsx` & `src/views/training/LightningCards.tsx`: `WindowBar` with Lightning Cards toggle, full-width scroll container (`src/styles/training.css`), unified `.view-inner` rhythm and opaque level/flashcard surfaces.
  - `src/views/Progress.tsx`: `WindowBar`, system-UI headings, clean opaque metric cards (removed legacy radial blue wash).
  - `src/views/Playlists.tsx`: `WindowBar` for home & detail views, removed blurred `.pl-ambient` clutter, neutral dashed `.pl-new` card.
  - `src/views/Discover.tsx`, `src/views/Chat.tsx`, `src/views/Settings.tsx`: `WindowBar`, unified sidebars/cards, removed fuzzy `.set-pane-icon` shadow glow, clean borderless inactive tabs inside `ImportSheet`.
- **Verbatim Verification Results:**
  - `npm run build` (`tsc -b && vite build`): **PASSED** (`524ms`, `0` errors).
  - `.agent/skills/impeccable/scripts/impeccable detect src/ --json`: **`[]` (0 findings)**.
  - `npm run test:reader-dictionary`: **2 / 2 passed** (`174.7ms`).
  - `node --test scripts/reader-chunks.test.mjs scripts/translation-cache.test.mjs`: **9 / 9 passed** (`193.1ms`).
  - `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline --locked`: **155 passed; 0 failed; 38 ignored** (`2.11s`).
  - `node scripts/verify-core-workflow.mjs`: **ALL E2E CORE WORKFLOW CHECKS PASSED**.
  - `npm run visuals`: **16 / 16 PNGs** re-captured and visually inspected (`Vocabulary`, `Training`, `Progress`, `Playlists`, `Discover`, `Settings`, `ImportSheet`, `Library` Dark, `Reader` Dark).
  - Packaged `Mila.app` (`npm run app:build -- --bundles app`): **110.91 MiB**, disposable native launch `STATUS=ALIVE`, `[mila-glass] backend=liquid-glass reduce_transparency=false`, created `/tmp/mila-e2e-verify/lumen.db` (`4.0K`).
- **Next Actionable Task:** Interactive user inspection of packaged [`Mila.app`](src-tauri/target/release/bundle/macos/Mila.app) in both Light & Dark appearances across all views, followed by Phase 6–9 (motion tuning, `break-ui` stress testing, and prototype cleanup).

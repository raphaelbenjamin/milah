# Milah — Live Cross-Agent Handoff (Antigravity ↔ Codex)

## Current handoff · Reader, Settings, Discover and practice

- Desktop source work on top of `a761c95`. Canonical bundle remains at `2a433e4` (receipt below). No native build, launch, desktop interaction or live AI requests. Existing screenshot changes preserved.
- Settings groups existing routes into seven desktop categories. General → Learning owns selection and saved progress defaults. Reader Aa owns Page, Playback and Study. Reader and overlays load on demand. `npm run build` before/after `✓ built in 430ms` / `✓ built in 429ms`, main JS chunk 915.37 → 580.96 kB (not elapsed launch time). `npm run test:reader-dictionary` `ℹ pass 4`, `ℹ fail 0`. `git diff --check src` clean.
- Discover brings refresh into the header, puts scope next to search and presents format, level and filters together. Expandable shelves, lazy single-image thumbnails and Library artwork fallbacks. Fixed filtering before local result limits and empty search feedback. `node --test scripts/discover-feed.test.mjs` `ℹ pass 3`, `ℹ fail 0`. `npx --no-install tsc -b` passed after removing an unused import. `git diff --check src` clean.
- Chat now uses shorter English and French prompts. Lesson practice sends only Learning targets and short contexts, skips generation for empty sets and uses typed recall, self-grading and explicit clipboard export of word/meaning pairs. `PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline chat_prompt` `test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 209 filtered out; finished in 0.01s`. `npx --no-install tsc -b` and `git diff --check src src-tauri/src` passed.
- Milah branding across desktop menus, messages, builds, transcription sidecar, platform titles, projects and internal events. Manual import now needs a chosen library copy, blocks protected folders and validates the input. Preserve existing database filenames, backup formats, UID seeds, old chat parsing, upstream asset URLs, test overrides and provenance. `PATH="$HOME/.cargo/bin:$PATH" CARGO_NET_OFFLINE=true npm run sidecar` produced `✓ /Users/benjaminlevy/Documents/Milah/src-tauri/binaries/milah-whisper-aarch64-apple-darwin`. `npm run build` `✓ built in 397ms`. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline` with filters `original_import` (2 passed; 0 failed), `backup::tests` (11 passed; 0 failed; 2 ignored), `desktop_identity` (2 passed; 0 failed). Platform syntax checks passed (`bash -n` command files + mac-env.sh, `node --check` changed JS scripts, `plutil -lint` Xcode project, plist and entitlements, `swiftc -parse src-tauri/gen/apple/Sources/milah/MilahNative.swift`, `clang -fsyntax-only src-tauri/ios/stubs.c`, JSON parse of three Tauri configs). No platform packaging.

## Previous handoff · Duplicate Lesson UID Disambiguation (928/959 Sync Fix)

- **Root cause of `928/959 lessons synced` stall:** 39 POV chapters of *Il trono di spade* (`Tyrion`, `Eddard`, `Jon`, `Sansa`, `Arya`, `Bran`, `Daenerys`, `Catelyn`) were imported in the same Unix second (`created_at = 1795943215`) with identical chapter titles, so `db::lesson_uid(lang, created_at, title, None)` assigned all chapters of each character the exact same `uid` (`959` rows sharing `928` unique UIDs; 31 colliding chapters).
- **Fix ([db.rs](src-tauri/src/db.rs), [mobile_sync.rs](src-tauri/src/mobile_sync.rs)):**
  - Added deterministic content-based `lesson_uid_unique()` disambiguation in `db::lesson_create()` and `db::ensure_uids()`: preserves the earliest row (`ORDER BY id ASC`) in any colliding group on its original `uid` so existing Cloudflare/iCloud links stay intact, while assigning deterministic unique UIDs to colliding siblings on startup and future imports.
  - Updated `mobile_sync::status()` to compute `pushed_lessons / total_lessons` directly against current DB `uid` rows so deleted or colliding lessons never drift the counter.
- **Verified checks:**
  - `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline db::tests`: `15 passed; 0 failed` (including new `duplicate_lesson_uids_are_disambiguated_deterministically`).
  - `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline mobile_sync::tests`: `2 passed; 0 failed`.
  - `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline sync::tests`: `3 passed; 0 failed`.
  - `git diff --check src-tauri/src/db.rs src-tauri/src/mobile_sync.rs`: passed.
- **Canonical build & checkpoint:** [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) (`110.63 MiB`, `com.raphaelbenjamin.milah`) matches committed source `2a433e43642d92fb2e4a84eb305fef80cae3fff5` (checkpointing Mobile PWA + Cloudflare sync, Orb/perf pass, Glass Fox icon, Translation Preload straggler fix, D1 write dedup, UID disambiguation, and a `scripts/milah-session.mjs` fix for `+...` revision suffixes; only `scripts/milah-session.mjs` differs from the packaged app inputs). `codesign --verify --deep --strict` valid (`satisfies its Designated Requirement`), SHA-256 `940d675deef0731d3e643514a941b3e121290b13ebbfd19dd73ab67d9f5bd019` (`2026-12-11T05:23:37.853Z`), assets `index-WtMkSlIy.js` & `index-DFbOwpF3.css`. [Build receipt](docs/milah/verified-builds.json). Local commits not pushed to `origin`; older Dec 1–4 screenshot diffs under `docs/milah/screenshots/` left untouched.

## Previous handoff · D1 Write Deduplication, Quota Backoff & Updated iOS Icons

- **Root cause of `Push cover failed (HTTP 500)`:** Live D1 returned `D1_ERROR: Your account has exceeded D1's free tier daily row write limit` (100k/day) because `mobile_sync.rs` re-pushed already-synced terms (`WHERE updated_at >=`), all `progress` rows, and all `inline_pins` on every catch-up tick.
- **Permanent write-deduplication fix ([mobile_sync.rs](src-tauri/src/mobile_sync.rs), [syncCore.mjs](mobile-sync/src/syncCore.mjs)):**
  - Switched `terms` & `tombstones` delta query to strict `>`, added persistent `<data_dir>/mobile-sync-terms.txt` dedup set so existing lesson words are never pushed twice, and added `pushed_progress` / `pushed_pins` maps so unchanged progress and pins produce 0 D1 writes.
  - Added no-op `WHERE` diff guard and HTTP `429` quota response in `syncCore.mjs`; Mac now surfaces real server error messages and backs off 15 minutes cleanly when D1’s daily write cap is reached (reads remain active at 5M/day).
- **Updated iOS PWA icons ([mobile-web/public/](mobile-web/public/), [sw.js](mobile-web/public/sw.js)):** Regenerated `apple-touch-icon.png`, `icon-192.png`, and `icon-512.png` from the glass fox-on-open-book `src-tauri/icons/icon.png` and bumped SW cache to `milah-mobile-shell-v5`.
- **Verified checks & live deploys:**
  - `npm run mobile:build` (`✓ built in 354ms`), `npm run test:mobile-sync` (`1/1` passed), `cargo test --lib --offline mobile_sync` (`2/2` passed).
  - **Cloudflare live deploy:** `https://milah-mobile.benjaminlevy00.workers.dev` (Version `7d873049-ce17-470a-9538-d6878e8f99b5`).
  - **Canonical build:** [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) (`110.64 MiB`, `com.raphaelbenjamin.milah`, also packaging the Translation Preload Straggler Fix and glass fox icon), `codesign --verify --deep --strict` valid, SHA-256 `0d3dfab1ccd6fa39cc0c11ae0c2ac8cbd0f43681c9582f23c0c8d902110f4e25` (`2026-12-10T19:59:22.232Z`), assets `index-WtMkSlIy.js` & `index-DFbOwpF3.css`. [Build receipt](docs/milah/verified-builds.json). Reopened per explicit user authorization.

## Previous handoff · Translation Preload Straggler Fix (Now Packaged Above)

- **Fixed partial translation preload errors (`215 of 217`, `509 of 510`) in [commands.rs](src-tauri/src/commands.rs):**
  - Hardened `parse_json_rows` to strip markdown code fences, tolerate trailing commas / leading list bullets, and extract multiple JSON values on one line without breaking truncated-tail handling.
  - Added typed `PreloadRow` (`[id,"gloss"]`, `["id","gloss"]`, or `{"id","gloss"}`) so single-row repair outputs never unwrap into scalars, plus `clean_preload_gloss` to strip stray outer quotes and recover `;` / ` / ` / ` | ` synonym lists or trailing parentheticals without truncating full sentences.
  - Added bounded automatic targeted repair passes inside `preload_word_batch` (`run_word_preload_passes`, max 3 passes total, stopping early on 0 progress, preserving pass-1 cached results if a repair pass errors) using dense sequential IDs `0..missing.len()` and only the missing sentences, plus explicit prompt guidance for proper names, abbreviations, and numerals. Preserves the `word-preload-1` cache key format.
- **Verified checks:**
  - `PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline word_preload`: `2 passed; 0 failed; 0 ignored; 208 filtered out`.
  - `PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline tutor`: `7 passed; 0 failed; 0 ignored; 203 filtered out`.
  - `PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline word_lookup`: `1 passed; 0 failed; 0 ignored; 207 filtered out`.
  - `git diff --check src-tauri/src/commands.rs`: passed.
- **Status:** Source uncommitted (based on `d6de1660c4f4026bfde3cff643f9c179e710c902`); canonical `Milah.app` has not yet been rebuilt for this Rust change (awaiting user request to rebuild).

## Previous handoff · Glass Fox App Icon

- **Replaced Milah app icon ([src-tauri/icons/](src-tauri/icons/), [mobile-web/public/](mobile-web/public/)):** Framed the user-supplied glass fox-on-open-book artwork (`940×1024`, squircle `584×578` at `(176, 248)`) to the exact Apple macOS HIG grid (`824×824` centered on a `1024×1024` transparent canvas, stripping `alpha ≤ 2` specks) and regenerated all 17 desktop icon targets (`icon.icns` with `16×16`–`512×512@2x`, `icon.ico`, `icon.png`, `128x128@2x.png`, `32x32.png`, and Store logos) plus mobile PWA icons (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`).
- **Canonical build:** [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) (`110.67 MiB`, `com.raphaelbenjamin.milah`) built with `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` (`✓ built in 412ms`, ``Finished `release` profile [optimized] target(s) in 2m 19s``). `codesign --verify --deep --strict` valid (`satisfies its Designated Requirement`), `plutil -lint Info.plist` OK, byte-for-byte `icon.icns` match OK. Executable SHA-256 `3e970d779d5f34082cf369a07c44a74f04b1f6abe4bf6ec8d7419620edae6700`, modified `2026-12-10T19:23:05.089Z`, production assets `index-ChUlXndo.js` & `index-DFbOwpF3.css`. [Build receipt](docs/milah/verified-builds.json). Left closed/untouched for user visual review.

## Previous handoff · Native Indicator/Loading Redesign & Desktop/iOS Performance Pass

- **Replaced app-icon `<Orb>` everywhere ([ui.tsx](src/components/ui.tsx), [App.tsx](src/App.tsx), [milah-system.css](src/styles/milah-system.css)):** Removed the embedded `128x128@2x.png` app icon from `<Orb>`. Small sizes (`<= 12px`, e.g. chapter "Resumes here" in `Playlists.tsx` & `LibraryList.tsx`) now render a crisp native accent indicator dot (`.milah-indicator-dot`); larger sizes render a subtle hairline SVG activity ring (`.milah-spinner`), with a `180ms`-delayed fade-in on the startup canvas (`!ready`) and clean `<Icon name="import" />` on the dropzone card.
- **Desktop performance improvements ([App.tsx](src/App.tsx), [store.ts](src/lib/store.ts), [mobile_sync.rs](src-tauri/src/mobile_sync.rs)):**
  - Code-split 8 secondary views (`Settings`, `Discover`, `Playlists`, `Training`, `Onboarding`, `Progress`, `Chat`, `Vocabulary`) via `React.lazy`, shrinking the main startup JS chunk by **35%** (`1,409 kB → 915 kB`, `455 kB → 296 kB` gzipped).
  - Parallelized `refreshModels()` + `refreshKnown()` in `store.init()`.
  - Made `mobile_sync.rs` load `tcache` lazily only when a lesson actually needs gloss resolution (~0 ms / zero 3.2 MB scan on steady-state 15s sync ticks).
- **Mobile PWA performance improvements ([MobileReader.tsx](src/mobile/MobileReader.tsx), [MobileApp.tsx](src/mobile/MobileApp.tsx), [db.ts](src/mobile/db.ts), [syncClient.ts](src/mobile/syncClient.ts), [MobileLibrary.tsx](src/mobile/MobileLibrary.tsx), [sw.js](mobile-web/public/sw.js)):**
  - Memoized `<ReaderParagraph>` so tapping a word only re-renders 1 paragraph instead of the full chapter; throttled scroll handling via `requestAnimationFrame` with direct DOM updates on the hairline progress bar.
  - Added single-transaction `enqueueOutboxBatch()` for instant `Finish Chapter` writes, skipped redundant full IndexedDB rehydration on 0-change sync pulls, and added `decoding="async"` on cover images. Bumped SW cache to `milah-mobile-shell-v4`.
- **Verified checks & live deploys:**
  - `npm run build`: `✓ built in 408ms` (`index-5kj5moQI.js 295.98 kB gzip`, `index-DFbOwpF3.css 68.88 kB gzip`).
  - `npm run mobile:build`: `✓ built in 156ms` (`index-B_7Bj8MO.js 85.93 kB gzip`, `index-C7CIVfyF.css 6.09 kB gzip`).
  - `cargo test --lib --offline mobile_sync`: `2 passed; 0 failed`. `npm run test:mobile-sync`: `1/1` passed. Reader JS tests: `9/9` passed.
  - **Cloudflare live deploy:** `https://milah-mobile.benjaminlevy00.workers.dev` (Version `3ec288e2-4369-411b-8f6a-3fc0b1e53c66`).
  - **Canonical build:** [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) (`110.40 MiB`, `com.raphaelbenjamin.milah`), `codesign --verify --deep --strict` valid, SHA-256 `42aa50fb2683a73d4b90ccd372b46e8b41124e6aac93466254a6e2065d095f42` (`2026-12-10T18:54:42.861Z`), assets `index-5kj5moQI.js` & `index-DFbOwpF3.css`. [Build receipt](docs/milah/verified-builds.json). Reopened per explicit user authorization.

## Previous handoff · Mobile Reader Priorities 1–3, Exact Scroll Sync, Offline Dict Fallback & Desktop Preloaded Badges

- **Exact Mac ↔ iPhone scroll-sync fix ([db.rs](src-tauri/src/db.rs), [tokens.ts](src/mobile/tokens.ts), [MobileReader.tsx](src/mobile/MobileReader.tsx), [mobile.css](src/mobile/mobile.css)):**
  - Fixed `db::lesson_update` to bump `opened_at = MAX(COALESCE(opened_at, 0), now())` on `page`/`anchor`/`completed`/`position` writes so Mac scroll progress timestamps never lag behind iPhone.
  - Wired Milah’s exact shared `paginate(tokens)` + `pageOfToken()` into `MobileReader.tsx` so Mac and iPhone agree on `(page, anchor)` coordinates 1:1.
  - Removed `content-visibility: auto` on `.m-para`, tagged word spans with `data-tok`, and restored/tracked exact topmost visible word tokens after `document.fonts.ready` + `requestAnimationFrame`.
- **Cover deduplication + Offline Dictionary fallback ([schema.sql](mobile-sync/schema.sql), [syncCore.mjs](mobile-sync/src/syncCore.mjs), [mobile_sync.rs](src-tauri/src/mobile_sync.rs)):**
  - Added auto-migrated D1 `covers` table + `cover_key` / `preloaded_count` on `lessons` so book covers upload once per book instead of per chapter.
  - Added offline dictionary fallback (`src: "dict"`) via `state.dicts.lookup_in()` for un-preloaded words while tracking `pushed_lessons[uid]` strictly by AI gloss count (`preload + context + tutor`), guaranteeing Mac GPT-6.2 Sol preloads automatically supersede earlier `dict` fallbacks.
- **Desktop Preloaded indicator ([chapterPreparation.ts](src/views/reader/chapterPreparation.ts), [Playlists.tsx](src/views/Playlists.tsx), [ShelfItem.tsx](src/presentation/ShelfItem.tsx), [LibraryList.tsx](src/views/library/LibraryList.tsx), [milah-system.css](src/styles/milah-system.css)):**
  - Persists preloaded lesson IDs into `settings.preloaded_translation_lessons` (both on `chapterPreparation` completion and discovered existing preloaded lessons during `mobile_sync`) and renders quiet violet `✦ Preloaded` badges on chapter rows, list rows, and shelf cards.
- **Mobile Library & Reader Priorities 1–3 ([MobileLibrary.tsx](src/mobile/MobileLibrary.tsx), [MobileReader.tsx](src/mobile/MobileReader.tsx), [MobileApp.tsx](src/mobile/MobileApp.tsx), [MobileAppearanceControls.tsx](src/mobile/MobileAppearanceControls.tsx), [db.ts](src/mobile/db.ts), [syncClient.ts](src/mobile/syncClient.ts), [sw.js](mobile-web/public/sw.js)):**
  - Grouped chapters into Book/Series cards with drill-down chapter lists, 1-tap **Download next 10 offline**, pinned **Continue Reading** card, Language `<select>` dropdown, and instant search.
  - Added In-Reader chapter switcher, **Finish Chapter** (marks remaining New words Known + completed), **Previous / Next Chapter** navigation, optional **Pages** layout mode (`Scroll` / `Pages`), and `Preloaded` vs `Dictionary` vs `Saved` badges. Native iOS text selection → **Translate** remains enabled on prose. Bumped SW cache to `milah-mobile-shell-v3` and IndexedDB to v2 (`covers` store).
- **Verified checks:**
  - `npm run build` (`tsc -b && vite build`): `✓ 2779 modules transformed.`, `✓ built in 465ms`.
  - `npm run mobile:build`: `✓ 2211 modules transformed.`, `✓ built in 151ms` (`dist-mobile/assets/index-PHDjRlzH.js 85.61 kB gzip`, `index-C7CIVfyF.css 6.09 kB gzip`).
  - `PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline mobile_sync`: `2 passed; 0 failed; 0 ignored; 206 filtered out`.
  - `npm run test:mobile-sync`: `tests 1`, `pass 1`, `fail 0`.
  - `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs`: `tests 9`, `pass 9`, `fail 0`.
  - `git diff --check`: passed.
- **Canonical build:** [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) (`110.39 MiB`, `com.raphaelbenjamin.milah`) built with `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` (`✓ built in 458ms`, ``Finished `release` profile [optimized] target(s) in 1m 55s``). Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Executable SHA-256 `2b2afcdc6c9a1bdd2b5a7269eeadb01192b2b3b26242b9bd13e62322c2750827`, modified `2026-12-10T18:40:25.510Z`, production assets `index-BM180ALZ.js` and `index-BW-kD6SD.css`. [Build receipt](docs/milah/verified-builds.json). Reopened explicitly per user authorization.

## Previous handoff · Mobile PWA polish + Automatic Mac ↔ iPhone Cloudflare Sync

- **Mobile PWA UX & formatting fixes ([src/mobile/](src/mobile/), [sw.js](mobile-web/public/sw.js)):**
  - **Zero-reflow under-word glosses:** Kept generous under-line spacing (`line-height: 2.34` comfortable when under-word translations are on) while switching `.m-word-gloss` and `.m-word-pinyin` to absolute positioning on pure inline `.m-word` spans — tapping a word to show/hide its gloss no longer shifts line spacing or surrounding text.
  - **Toggleable bottom Word Card:** Added **Word card on tap** (`showWordSheet`) in [MobileAppearanceControls.tsx](src/mobile/MobileAppearanceControls.tsx) and [MobileReader.tsx](src/mobile/MobileReader.tsx) so users can toggle off the bottom `New / Learning / Known` bar for distraction-free Click-to-Known + under-word gloss reading.
  - **Settings & Dark Mode on Library:** Right-hand Settings button in [MobileLibrary.tsx](src/mobile/MobileLibrary.tsx) now opens full Appearance (`Auto` / `Light` / `Sepia` / `Dark`, defaulting to `Auto` following iOS system Dark Mode live), Typeface, Text Size, Line Spacing, and Reading toggles, with **Private Sync** nested as a collapsible sub-section.
  - **Visual polish:** Softer word highlight tints, descender-friendly `text-decoration-skip-ink: auto` with `0.22em` underline offset and thinner `1.25px`/`1.55px` underlines, safe-area top gradient fade (`.m-safe-top-mask`) behind the iPhone clock/Dynamic Island, clean hairline progress visibility, and tighter compact Word Sheet. Bumped SW cache to `milah-mobile-shell-v2`.
- **Automatic Mac ↔ iPhone Cloudflare D1 Sync ([mobile_sync.rs](src-tauri/src/mobile_sync.rs), [BackupSection.tsx](src/views/BackupSection.tsx), [backup.ts](src/lib/backup.ts), [Reader.tsx](src/views/reader/Reader.tsx)):**
  - Added Rust `mobile_sync` background loop (`15s` poll + `6s`-throttled focus trigger via `syncSoon()`), storing credentials strictly in `0600` `<data_dir>/mobile-sync.json` (never in SQLite or iCloud backups).
  - Pulls mobile progress, vocabulary `terms` + tombstones, and `inline_pins` in one guarded SQLite transaction and emits `"synced"` (live-refreshing open `Reader.tsx` vocabulary via `libraryVersion` without losing scroll).
  - Pushes Mac lessons (prioritizing recently opened, authentic Rust `jieba` tokens, `word-preload-1`/`w3en`/`tutor-insight-v4` glosses + Mandarin contextual pinyin), progress, terms, and inline pins incrementally to Cloudflare D1.
  - Added **Automatic Cloudflare Sync** card in Mac **Settings → Backup** ([BackupSection.tsx](src/views/BackupSection.tsx)).
- **Verified checks:**
  - `npm run build` (`tsc -b && vite build`): `✓ 2779 modules transformed.`, `✓ built in 643ms`.
  - `npm run mobile:build`: `✓ 2211 modules transformed.`, `✓ built in 180ms` (`dist-mobile/assets/index-DkS4S3l2.js 81.02 kB gzip`, `index-CSu1ouwE.css 5.34 kB gzip`).
  - `PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline mobile_sync`: `2 passed; 0 failed; 0 ignored; 206 filtered out`.
  - `npm run test:mobile-sync`: `tests 1`, `pass 1`, `fail 0`.
  - `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs`: `tests 9`, `pass 9`, `fail 0`.
  - `git diff --check`: passed.
- **Status:** Source uncommitted (based on `d6de1660c4f4026bfde3cff643f9c179e710c902`).
- **Canonical build:** [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) (`110.40 MiB`, `com.raphaelbenjamin.milah`) built with `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` (`✓ built in 490ms`, ``Finished `release` profile [optimized] target(s) in 1m 53s``) including in-memory `tcache` resolution, per-lesson live persistence/status emits, 160-row term/pin batching, and 4s catch-up backfill paired with batched D1 upserts in [syncCore.mjs](mobile-sync/src/syncCore.mjs). Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Executable SHA-256 `61b9a08b9d157a44096452c084c3f4243ae8eafd170309f541651d2a7cff0560`, modified `2026-12-10T17:54:38.653Z`, production assets `index-B3tON0K2.js` and `index-Dd1Ok87y.css`. [Build receipt](docs/milah/verified-builds.json). Reopened per explicit user authorization; Cloudflare Worker deploy (`npx wrangler deploy --config=mobile-sync/wrangler.toml`) awaits user execution if not yet run.

## Previous handoff · Podcast new-word count, Liquid Glass dock queue & Back-to-Library arrow

- **Podcast new-word counts in Library ([ShelfItem.tsx](src/presentation/ShelfItem.tsx), [LibraryList.tsx](src/views/library/LibraryList.tsx), [milah-system.css](src/styles/milah-system.css)):** Podcast/audio cards (`kind === "audio" || kind === "podcast"`) now display their exact unique `new_words` count (from existing `LessonSummary.new_words`) on a dedicated non-truncating sub-meta row with a subtle New-word dot in Large and Small galleries, and show the new-word count (`N new` / `N nouv.`) with percentage tooltip in List view.
- **Unified Liquid Glass Queue in bottom dock ([ImportQueueCard.tsx](src/components/ImportQueueCard.tsx), [ImmersiveDock.tsx](src/components/ImmersiveDock.tsx), [App.tsx](src/App.tsx), [chapterPreparation.ts](src/views/reader/chapterPreparation.ts), [pagePreload.ts](src/views/reader/pagePreload.ts), [immersive.css](src/styles/immersive.css)):** Removed the legacy Umbra floating bottom-right corner badge on desktop (`<ImportQueueCard />` kept only for compact/mobile mode). Added `DockQueueControl` inside `ImmersiveDock` immediately to the right of `+ Import` using `open-glass-ui` `<Popover material="frosted">` + `<Button>` wrapped in `motion` `AnimatePresence` (respecting `prefers-reduced-motion`). It extends the Liquid Glass dock whenever any import, preloaded translation batch (now reporting live `done / total` progress), or preloaded Long Timeline job is queued, running, partial, or failed (with per-item Retry/Dismiss), and disappears cleanly once the queue is empty.
- **Top-left Back-to-Library icon on all non-Library pages ([index.tsx](src/components/milah/index.tsx), [milah-system.css](src/styles/milah-system.css), [LightningCards.tsx](src/views/training/LightningCards.tsx), [Reader.tsx](src/views/reader/Reader.tsx)):** Added a small `←` back-to-library button (`<Icon name="back" size={18} />`, `no-drag`) in `MilahDragBar` whenever `view !== "library"`, matching Reader’s top-left traffic-light-adjacent arrow across Settings, Vocabulary, Training (including Lightning Cards drill), Progress, Discover, Playlists, Chat, and Reader loading state.
- **Verified checks:**
  - `npm run build` (`tsc -b && vite build`): `✓ 2779 modules transformed.`, `✓ built in 539ms`.
  - `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs`: `tests 9`, `pass 9`, `fail 0`.
  - `git diff --check`: passed.
- **Status:** Committed source `44e0f97fe77b6d87a1819718bdeec65d437f8cab` (existing uncommitted Mobile Reader PWA PoC files preserved untouched).
- **Canonical build:** [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) (`110.10 MiB`, `com.raphaelbenjamin.milah`) packages source `44e0f97fe77b6d87a1819718bdeec65d437f8cab`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 463ms` and ``Finished `release` profile [optimized] target(s) in 2m 36s``. Strict signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Executable SHA-256 `3749a61c7afb57d7ed6ad1354f622913c011c8f7bad4b1b9a53cf9123b6604af`, modified `2026-12-10T06:40:59.072Z`, production assets `index-BA0eVt4X.js` and `index-Dd1Ok87y.css`. [Build receipt](docs/milah/verified-builds.json). Milah was left closed; native interaction awaits user review.

## Previous handoff · Mobile Reader PWA PoC + Cloudflare Workers/D1 Sync

- **Storage measurement (read-only on production `lumen.db`):** 660 lessons (13.39 MB text), 49,866 terms (1.82 MB), 36,783 `tcache` entries (3.19 MB), 184 settings (1.26 MB), 13 book covers (2.47 MB) → **~22 MB raw** (~35–45 MB indexed), well under **1% of Cloudflare D1’s 5 GB free tier** (no R2 or payment card needed).
- **Cloudflare Workers + D1 Sync API ([mobile-sync/](mobile-sync/)):** Added [schema.sql](mobile-sync/schema.sql), shared record-level sync engine [syncCore.mjs](mobile-sync/src/syncCore.mjs) (constant-time Bearer auth via `MILAH_SYNC_TOKEN`, monotonic `rev` deltas, timestamp conflict resolution for `lessons` progress, `terms` + tombstones, and `inline_pins`), Cloudflare Worker entry [worker.mjs](mobile-sync/src/worker.mjs) + [wrangler.toml](mobile-sync/wrangler.toml) serving `dist-mobile/` on the same HTTPS origin, and local Node SQLite server [local-server.mjs](mobile-sync/local-server.mjs).
- **Safe Mac single-book export & sync bridge ([mobile-sync.mjs](scripts/mobile-sync.mjs)):** Strictly read-only export from `lumen.db` with exact Rust SHA-256 `tcache` resolution (`word-preload-1`, `w3en`/`w3`, `tutor-insight-v4` Mandarin contextual `reading`), compact `v:2` UTF-16 token-length encoding, and safe transactional record-level `pull`/`sync` back to Mac SQLite (never overwrites live DB files or exports AI keys). Dry-run read-only export on real most-recent lesson (`id=2549`, `Protocolos`, 7,601 words) matched **1,162** preloaded GPT-6.2 Sol glosses, **1,591** terms, **90** inline pins, and **135 KB** cover in **497 KB** total payload.
- **Mobile-First Reader PWA ([src/mobile/](src/mobile/), [mobile-web/](mobile-web/), [vite.mobile.config.ts](vite.mobile.config.ts)):** Dedicated Apple Books / Yomu–inspired standalone PWA (`dist-mobile/`, `80.70 kB` JS + `5.12 kB` CSS gzipped) reusing [tokenize.ts](src/lib/tokenize.ts), [clickKnownCycle.ts](src/views/reader/clickKnownCycle.ts), and [wordGloss.ts](src/views/reader/wordGloss.ts). Includes Service Worker offline app shell ([sw.js](mobile-web/public/sw.js)), IndexedDB offline store + durable coalescing `outbox` ([db.ts](src/mobile/db.ts)), automatic bidirectional sync ([syncClient.ts](src/mobile/syncClient.ts)), auto-hiding chrome, Light/Sepia/Dark paper themes with live `theme-color`, typography controls, under-word glosses, `New`/`Learning`/`Known` + Click-to-Known, Mandarin contextual pinyin, and Hebrew RTL support. Audio, Training, Tutor Explore/Insight, AI chat, and importing are intentionally excluded from this PoC.
- **Verified checks:**
  - `npm run build` (`tsc -b && vite build`): `✓ 2779 modules transformed.`, `✓ built in 511ms` (desktop Milah untouched).
  - `npm run mobile:build`: `✓ 2210 modules transformed.`, `✓ built in 258ms` (`dist-mobile/assets/index-DAl54h-p.js 80.70 kB gzip`, `index-Brtw8SXt.css 5.12 kB gzip`).
  - `npm run test:mobile-sync`: `tests 1`, `pass 1`, `fail 0` (covers Bearer auth, Mac `tcache` preloaded export, Mandarin contextual pinyin, Hebrew RTL, stale-conflict rejection, Mac re-push non-clobbering, and bidirectional pull back to Mac SQLite + tombstones).
  - `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs`: `tests 9`, `pass 9`, `fail 0`.
  - `git diff --check`: passed.
- **Status:** Source uncommitted; desktop canonical [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) remains unchanged at `8007fde37818c8fcbe805527b420d143ffe8d3b6`. Awaits user Cloudflare Worker/D1 deployment and live hardware testing on iPhone 17.

## Previous handoff · Opt-in Click-to-Known cycle

- Added **Reader Preferences → Study → Click to mark Known** (`reader_click_known_cycle`, off by default) in [Display.tsx](src/views/reader/Display.tsx), wired through [clickKnownCycle.ts](src/views/reader/clickKnownCycle.ts), [inlineTranslations.ts](src/views/reader/inlineTranslations.ts), and [Reader.tsx](src/views/reader/Reader.tsx).
- When enabled: clicking a `New` word marks it `Learning` and shows the inline translation; clicking a `Learning` word without an inline translation keeps it `Learning` and shows the translation; clicking a `Learning` word that already has its inline translation visible promotes it to `Known`, hides the translation, and records the word in a lesson-scoped promoted set; clicking a `Known` word that was promoted in the current lesson switches it back to `Learning` and automatically shows its inline translation; clicking any other already-`Known` word leaves it `Known` with no inline translation. Right-clicking a `Learning` word to `Known` also records it in the lesson-promoted set and clears any inline translation.
- **Verified checks:** `npm run build` (`✓ 2779 modules transformed.`, `✓ built in 527ms`), `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs` (`tests 9`, `pass 9`, `fail 0`), and `git diff --check` passed.
- **Canonical build:** [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) (`110.10 MiB`, `com.raphaelbenjamin.milah`) packages source `8007fde37818c8fcbe805527b420d143ffe8d3b6`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 467ms` and ``Finished `release` profile [optimized] target(s) in 1m 51s``. Strict signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Executable SHA-256 `a4bed8921139e5a2710fff5a535347553468745539eefd5e02ff100bca777187`, modified `2026-12-06T19:40:40.719Z`, production assets `index-D_A0Yg9n.js` and `index-JC7BPVj_.css`. [Build receipt](docs/milah/verified-builds.json). Milah was left closed; native interaction awaits user review.

## Packaged baseline · Focused Insight + Structured Explore & Mandarin/Italian fixes

- **Word Inspector (`WordPanel.tsx`, `WordTutorDetails.tsx`, `ReaderExplain.tsx`, `milah-system.css`):** Replaced the competing `Insight`/`Explore` toggles with a single compact **Insight** experience plus an optional **Explore** disclosure (`aria-expanded`) that resets automatically on word change. Kept the default word header free of gray lemma/grammar metadata. Grouped Explore into compact, visibly labeled sections (`Base form`, `Forms` with visible form tags instead of hidden tooltips, `Components`/`Parts`, `Related`, `Expressions`, and optional brief `Usage`) with consistent pronounce (`🔊`), save (`+`/`✓`), and drill-down (`>`) actions. Removed the unconditional `11px` left gutter shift and improved CJK/long-gloss wrapping.
- **Prompts, Mandarin & Italian intelligence (`src-tauri/src/commands.rs`, `api.ts`, `pagePreload.ts`):** Sharpened `INSIGHT_PROMPT` (one crisp contextual hook, no dictionary rewrites or filler) and `EXPLORE_PROMPT` (structured lexical map, non-repetitive), versioned Tutor caches to `tutor-insight-v4` and `tutor-explore-v4` (old entries preserved). Added dedicated Mandarin guidance (polyphones, tone-marked pinyin, character components) and Italian guidance (pronominal verbs/clitics, `essere`/`avere`, spoken vs. `passato remoto` register). Prioritized contextual AI `reading` over offline `dict?.pinyin` in the header, enforced `require_reading` on Mandarin Insight as well as Explore, wired clicked UTF-16 `offset` into `explain_selection`, passed `tutor_dictionary_hint` to Explore batch preloads, capped online Insight batches to 40 words (server max 60), and aligned `preload_word_batch` gloss validation with `compact_word_gloss` (up to 5 words).
- **Verified checks:**
  - `npm run build` (`tsc -b && vite build`): `✓ 2778 modules transformed.` and `✓ built in 566ms`.
  - `git diff --check`: passed.
  - `PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline tutor`: `7 passed; 0 failed; 0 ignored; 199 filtered out` (including dedicated `tutor_mandarin_polyphone_and_components` and `tutor_italian_clitics_register_and_forms`).
  - `PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline word_lookup`: `1 passed; 0 failed; 0 ignored; 205 filtered out`.
  - `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs`: `tests 8`, `pass 8`, `fail 0`.
- **Canonical build:** [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) (`110.10 MiB`, `com.raphaelbenjamin.milah`) packages source `bad8ac0e2cf3506756fbb5853d4495993c075ead`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 495ms` and ``Finished `release` profile [optimized] target(s) in 2m 09s``. Strict signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Executable SHA-256 `acffa3348b92f404cc882df9daf4e882dbe9900e290a108e1bf7177a5ae4d2c7`, modified `2026-12-06T13:25:03.329Z`, production assets `index-CPZjB7fu.js` and `index-JC7BPVj_.css`, cache markers `tutor-insight-v4` / `tutor-explore-v4` verified. [Build receipt](docs/milah/verified-builds.json). Milah was left closed; native interaction and live provider output await review.

## Packaged baseline · Compact Tutor vocabulary rows

- The Word header shows the selected word, pinyin where applicable, the contextual gloss and status controls. Insight and Explore present optional base forms, related words, distinct expressions, inflections and meaningful compound parts as compact vocabulary rows. Short violet glosses sit alongside neutral source words. Long glosses sit directly below their words. Status dots, audio, saving and related-word navigation remain available.
- Insight and Explore prompts use compact optional vocabulary fields and short usage notes when needed. Both Tutor cache namespaces are versioned to v3 without deleting prior entries. Contextual translation, model routing, preload scope, batch sizes and cancellation retain their existing code paths.
- `npx --no-install tsc -b` and `git diff --check` passed. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline tutor` reported `5 passed; 0 failed; 0 ignored; 199 filtered out`. `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs` reported `tests 8`, `pass 8`, and `fail 0`. Source parity check reported `PASS contextual translation commands, Tutor batching and model routing parity`.
- Mocked checks at 1440 × 900 and 980 × 640 reported `PASS compariva shows word-first associations, aligned short and stacked long glosses, colored status dots, controls and additive Explore without repetition`, `PASS 看不懂 keeps the productive pattern and adds its positive counterpart with pinyin`, and `PASS Explore batches Learning words and Stop cancels the in-flight batch without starting another`.
- Canonical [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) packages source `5386d740de44e8be957be218b0b85236ae0a1ed5`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 439ms`, ``Finished `release` profile [optimized] target(s) in 1m 51s``, and `Milah.app (110.06 MiB)`.
- Strict signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Plist, icon, asset, source revision, Tutor commands, cache versions and executable timestamp checks passed. SHA-256 `7c72b3360d1729c2adc56127e6226f16c4d2f2b0a1a63d2e4cc35c25c55de50c`. Production assets `index-DY_HDqFS.js` and `index-BgWKoE6A.css`. [Build receipt](docs/milah/verified-builds.json)
- The previous app is archived under `src-tauri/target/.milah-previous.EJgaDT/`. Milah was left closed. Native interaction and live provider output await review.

## Previous milestone · Transferable Tutor notes

- **Insight** teaches a meaning boundary, productive construction or useful form connection that stands on its own. **Explore** adds separate form rows, distinct constructions and related vocabulary where useful. Italian guidance covers `comparire`, `compare`, `compariva`, `è comparso`, `scomparire` and `apparire`. The stable header condenses the dictionary form note to `comparire · imperfetto`. The Word inspector layout and translation path are unchanged.
- Word Tutor cache keys use `tutor-insight-v2` and `tutor-explore-v2`. Old cache records remain in SQLite. Translation preload, Tutor batching, cancellation and model routing use their existing paths.
- `npx --no-install tsc -b` and `git diff --check` passed. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline tutor` reported `5 passed; 0 failed; 0 ignored; 199 filtered out`. `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs` reported `tests 8`, `pass 8`, and `fail 0`.
- `node /tmp/milah-tutor-transfer-check.mjs` reported `PASS Explore batches Learning words and Stop cancels the in-flight batch without starting another`, `PASS compariva preserves concise grammar and its gloss, with separate forms, distinct constructions and related vocabulary`, and `PASS 看不懂 keeps the productive pattern and adds its positive counterpart with pinyin`.
- Canonical [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) packages source `fdb36ab49d6a34fe2a17e8f18a24f1d5a54af226`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 441ms`, ``Finished `release` profile [optimized] target(s) in 1m 54s``, and `Milah.app (110.10 MiB)`.
- Strict signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Plist, icon, asset, source revision, Tutor commands, cache versions and executable timestamp checks passed. SHA-256 `d2515d7e05ff363e7206740792c1624b570ffc84ee344491baab53919fabf14e`. Production assets `index-IAxYBxgM.js` and `index-Dzim9Zlk.css`. [Build receipt](docs/milah/verified-builds.json)
- Milah was left closed. The previous app is archived under `src-tauri/target/.milah-previous.fO4G4Y/`. Native interaction and live provider output await review.

## Previous milestone · Insight and Explore

- The Word inspector shows **Insight**, a short contextual teaching point with an optional example. **Explore** adds useful forms, patterns, examples or related words below Insight. The heading uses stable, short dictionary metadata. Language-specific prompts cover forms and idioms in European languages and constructions, compounds and pinyin in Mandarin.
- Explore preload batches Learning words in groups of up to four online or three locally. Stop reaches the active native request and can retain completed rows. Both Tutor caches are versioned independently. The 300-word translation preload, contextual lookup and vocabulary data keep their existing paths.
- `npx --no-install tsc -b` passed. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline tutor` reported `5 passed; 0 failed; 0 ignored; 199 filtered out`. `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs` reported `tests 8`, `pass 8`, and `fail 0`. `git diff --check` passed. Source parity check reported `PASS contextual word lookup and 300-word translation preload parity`.
- `node /tmp/milah-tutor-refinement-check.mjs` reported `PASS Explore batches Learning words and Stop cancels the in-flight batch without starting another`, `PASS compariva keeps its translation and lemma, and Explore adds a distinct form and a related word`, and `PASS 看不懂 keeps the productive pattern and adds its positive counterpart with pinyin`.
- Canonical [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) packages source `cfc1843f1229286c0ec0c822fa6feb35b47d9130`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 462ms`, ``Finished `release` profile [optimized] target(s) in 1m 54s``, and `Milah.app (110.07 MiB)`.
- Strict signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Plist, icon, asset, source revision, Tutor command and executable timestamp checks passed. SHA-256 `6f686f5f7cf4fef3ab1179ba1107c4a0f2f10bed7f8be09f8777c6a78529f7b4`. Production assets `index-CKv_cJog.js` and `index-Dzim9Zlk.css`. [Build receipt](docs/milah/verified-builds.json)
- Milah stayed closed. The previous app is archived under `src-tauri/target/.milah-previous.eGvSj1/`. Native interaction and live provider output await review.

## Source milestone · i+1 removal

- Removed the i+1 prompt, generation commands, verification code, and interactive reply. Reader, Chat, and Training source match the pre-feature baseline. The chat loader hides saved i+1 exchanges and omits them from AI context. SQLite retains the original records.
- `npm run build` reported `✓ built in 528ms`. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline db::tests::chats_` reported `2 passed; 0 failed; 0 ignored; 199 filtered out`. `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs` reported `tests 7`, `pass 7`, and `fail 0`. `git diff --check` passed.

## Packaged baseline · i+1 in Reader Chat

- **Reader Chat → i+1 sentences** fills an editable prompt with the count selected. Verified lines from the current page come first, and GPT-6.2 Sol supplies new examples in batches. The one-word check uses current SQLite word forms and the Reader tokenizer. Short sets show how many passed. Replies persist in the existing chat history.
- Replies use the Reader's typeface at chat size, vocabulary highlighting, word and phrase lookup, inline translations and status controls. Words marked Known in the reply update the chapter. Sentence playback uses Training audio settings. The old AI tools practice sheet is removed.
- `npm run build` reported `✓ 2781 modules transformed.` and `✓ built in 433ms`. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline chapter_practice` reported `5 passed; 0 failed; 0 ignored; 200 filtered out`. `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs` reported `tests 7`, `pass 7`, and `fail 0`.
- `node /tmp/milah-chat-i-plus-one-check.mjs` passed four mocked browser checks, including a 12-sentence reply, Reader status parity, phrase selection, persisted chat replies, and Mandarin hover and audio routing at 980 × 640. The final output was `PASS Mandarin segmentation, compact geometry, Azure audio, and hover-to-Learning`. `git diff --check` passed.
- Canonical [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) packages source `91b5c782f447067841bcb56ca2a5d4f3ce11fc4c`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 477ms`, `Finished \`release\` profile [optimized] target(s) in 1m 57s`, and `Milah.app (110.21 MiB)`.
- Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Plist validation, byte-for-byte icon match, embedded frontend assets and native study passage checks passed. Native interaction and live provider output are unverified.
- Executable SHA-256 `90bf9c22714169cf0ebb32e22f35d19c7dbf2047f4d779f2b1805f99b2340290`, modified `2026-12-05T17:16:58.733811+00:00`. Production assets `index-Bu1u3W2q.js` and `index-jJohyT-E.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Reader i+1 practice

- **Reader → AI tools → i+1 practice** uses ChatGPT GPT-6.2 Sol to write everyday sentences around New and Learning chapter words. Milah ranks chapter frequency with a Learning bonus, verifies one target and all other word forms against SQLite and the Reader tokenizer, and returns up to 10 accepted sentences. German forms must be individually Known. The next set reads fresh statuses and skips recent sentences from the current Reader session.
- The practice sheet offers sentence playback, meaning and Mandarin pinyin on reveal, and **Mark Known** through the Reader's serialized vocabulary writes. It uses the Training audio provider and voice settings. Closing it returns to the chapter.
- `npm run build` reported `✓ 2779 modules transformed.` and `✓ built in 471ms`. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline chapter_practice` reported `4 passed; 0 failed; 0 ignored; 200 filtered out`. `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs` reported `tests 7`, `pass 7`, and `fail 0`.
- `node /tmp/milah-chapter-practice-check.mjs` passed four mocked headless flow checks. The final output was `PASS original reading state, Mandarin pinyin and Azure routing, and 980×640 sheet fit`. `git diff --check` passed.
- Canonical [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) packages source `062a4d542f41228eb0b5d52438ff851c5bcdb719`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 472ms`, `Finished \`release\` profile [optimized] target(s) in 2m 02s`, and `Milah.app (110.18 MiB)`.
- Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Plist validation, byte-for-byte icon match, embedded frontend assets and native i+1 command checks passed. The app stayed closed. Native interaction and live provider output are unverified.
- Executable SHA-256 `48ecdc7c345cd5896bed522ae472c25bb16e08d169d9c70f7dc5e5b1fcabd1c8`, modified `2026-12-05T16:39:28.177098+00:00`. Production assets `index-C-MoWoeB.js` and `index-BeMDkUaU.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Milah rename

- GitHub repository and default branch renamed to `raphaelbenjamin/milah` and `codex/milah-reading-room`. Source adopts the Milah app, bundle and executable identities. The desktop profile migrates on first launch, and existing backup roots remain readable through the transition.
- Canonical [Milah.app](src-tauri/target/release/bundle/macos/Milah.app) packages source `093af7911ba8d2766ab2c4f8d8d01c5a79d5e587`. The checkout is now `/Users/benjaminlevy/Documents/Milah`. A hidden compatibility link keeps older workspace paths usable. The previous bundle is archived under the release target.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 650ms`, `Finished \`release\` profile [optimized] target(s) in 2m 59s` and `Milah.app (110.06 MiB)`. Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Verified macOS display name, bundle ID, executable, embedded assets and byte-for-byte icon match. The app stayed closed.
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline` reported `162 passed; 0 failed; 38 ignored`. `node --test scripts/reader-chunks.test.mjs scripts/reader-dictionary.test.mjs` reported `tests 7`, `pass 7` and `fail 0`. Plist validation and `git diff --check` passed. Live first launch and the existing server-side ChatGPT authorization label remain unverified.
- Canonical executable SHA-256 `021e8fda672cfb62be0f4bd6e196b95636e3de2e7dd5f5685f1db69e31eca59d`, modified `2026-12-04T05:56:24.637492+00:00`. Production assets `index-naSbMW8k.js` and `index-BObiy0bW.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical Reader underline weights

- Packaged source `d84f8530394273197751f64be76f9c8e88dbbc01` on `codex/mila-reading-room` gives New words a six percent thinner underline and Learning words a six percent thicker underline relative to the previous Reader baseline. Existing colors and Learning levels remain available. This build also contains the Library chapter preload feature.
- `node /tmp/mila-underline-check.mjs` passed six computed-style cases across light and dark themes at 16, 20 and 24 px. `git diff --check` passed. Native appearance through the user's warm display filter awaits review.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once. Release compilation finished in `7m 30s` and produced one bundle. Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Verified bundle identity, embedded assets and byte-for-byte icon match. The app stayed closed.
- Canonical executable SHA-256 `62026c1d3b1f05de0ea5094d7168701c7d3e8cf260f1120856cf127642b1b661`, modified `2026-12-03T20:51:23.068138+00:00`. Production assets `index-CVbKfXOF.js and index-CBIVPXcm.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical background chapter preloads

- Packaged source `f55dda346ffa0a73c20e60b7ff3eac53c09a5d50` on `codex/mila-reading-room` adds **Preload translations** and **Preload Long Timeline** to chapter and lesson menus. In the chapter list, **Select → Preload** queues several chapters in order. Jobs run while Mila is open and their completed results use the Reader's persistent caches. Background chapter loading skips dictionary warmup and leaves the Reader and reading progress alone.
- Translation preparation uses the configured engine and batches up to 300 targets with ChatGPT. The Reader checks preloaded translations on click and hover even with auto-preload off. A cached Long Timeline is selected in the Timeline tab when the user has made no other choice. Reader and Library requests share any running Long Timeline generation for the same lesson.
- `./node_modules/.bin/tsc -b` and `git diff --check` passed. `node /tmp/mila-chapter-preloads-check.mjs` passed mocked checks for target parity, 300-word batching, background loading, queue deduplication, partial retry, failure isolation and Reader cache routing. `node --test scripts/reader-chunks.test.mjs` passed five tests. `npm run test:reader-dictionary` passed two tests.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once. Release compilation finished in `3m 10s` and produced one bundle. Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Verified bundle identity, embedded assets and byte-for-byte icon match. The app stayed closed. Native menus and live provider timing await user review.
- Canonical executable SHA-256 `4a64bc534ccfa3bda9481a95024836a3f2222daceabece308f917f723996e000`, modified `2026-12-03T20:40:48.906306+00:00`. Production assets `index-C23-5Kx7.js and index-KwCJc8MU.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical persistent hover translations

- Packaged source `41720bdcc0de18b28260a764f44e562755ab2bac` on `codex/mila-reading-room` adds **Keep hover translations visible** beneath **Aa → Study → Translate on hover**. The sub-option is off by default. When enabled, revealed translations are stored by lesson and stay below New and Learning words after pointer exit and after reopening the lesson. Known status hides the annotation. Returning to Learning restores it. Retained hover translations are separate from click-to-show translations and do not change vocabulary status.
- `./node_modules/.bin/tsc -b` and `git diff --check` passed. `node /tmp/mila-hover-retained-check.mjs` passed eight simulated scenarios, including persistence after pointer exit, opt-out, stale lookups and lesson isolation.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once. Release compilation finished in `3m 22s` and produced one bundle. Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Verified bundle identity, embedded assets and byte-for-byte icon match. The app stayed closed. Native appearance awaits user review.
- Canonical executable SHA-256 `50a9819f215ecefa0349a274f718d1bc5dfab0e46ff89accc86424339b131207`, modified `2026-12-03T20:25:58.042890+00:00`. Production assets `index-VFdiv4ti.js and index-KwCJc8MU.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical hover translation continuity

- Packaged source `94797b4093cc5652f5e2efbcfd8289dc3f837f14` on `codex/mila-reading-room` gives prepared translations and cache-only results priority and uses saved or dictionary glosses only after contextual lookup fails. With hover mode enabled, New → Learning keeps the translation visible, Learning → Known hides it and removes the selection highlight, and Known → Learning restores the translation while the pointer remains on the word. Hover-mode clicks leave saved inline translations alone. Moving off the word ends the transient preview.
- `./node_modules/.bin/tsc -b` and `git diff --check` passed. `node /tmp/mila-hover-continuity-check.mjs` passed six cases covering immediate preloads, click visibility, cache priority, scroll suppression, stale results and fallback.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once. Release compilation finished in `3m 49s` and produced one bundle. Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Verified bundle identity, embedded assets and byte-for-byte icon match. The app stayed closed. Native use and live timing await user review.
- Canonical executable SHA-256 `65adfeccf3688e18cfc498851d9184cbc2cbbe094c6a7f98523832a14cd94e00`, modified `2026-12-03T20:15:06.693135+00:00`. Production assets `index-IbYJb03Z.js and index-TQoyBWVS.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical hover translation styling and click behavior

- Packaged source `77aef4f83bd3fd05e6651cd2a51b610b73693ef9` on `codex/mila-reading-room` uses the regular inline translation span for hover previews. Both modes reserve the same annotation spacing when enabled, and a hover preview appears and disappears without moving the prose. The transient span ignores pointer input and is excluded from saved translation collision cleanup. Hover keeps word status unchanged. With hover mode enabled, clicking New marks it Learning, and subsequent clicks alternate Learning and Known.
- `./node_modules/.bin/tsc -b` and `git diff --check` passed. `node /tmp/mila-hover-check.mjs` passed six hover scenarios including repeated clicks and word status cycling. `node --test scripts/reader-chunks.test.mjs` passed five tests. `node /tmp/mila-hover-style-check.mjs` passed six theme and text-size combinations for identical label style and placement and identical prose geometry before and after the label appeared.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once. Release compilation finished in `2m 26s` and produced one bundle. Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Verified bundle identity, embedded assets and byte-for-byte icon match. The app stayed closed.
- Canonical executable SHA-256 `768f1382d0d412be26fd62607ca49dce3adde2b236eec8fe605c330d87b997bc`, modified `2026-12-03T19:53:12.160908+00:00`. Production assets `index-CC4hb2st.js and index-TQoyBWVS.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical opt-in hover translation

- Packaged source `f4cbba361b73984fcf799fd9d2d802b3f3d38d02` on `codex/mila-reading-room` moves **Translate on hover** to **Reader Preferences → Study** and defaults it to off. Explicitly saved values are honored. The main Settings no longer duplicates the hover control. **Translations below words** remains the separate feature that keeps a clicked translation under its word until another click hides it.
- `./node_modules/.bin/tsc -b` and `git diff --check` passed. `node /tmp/mila-hover-check.mjs` passed five hover scenarios. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once. Release compilation finished in `1m 59s` and produced one bundle. Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Verified bundle identity, embedded assets and byte-for-byte icon match. The app stayed closed.
- Canonical executable SHA-256 `e280aac36de97e248aacceb482d7d37fec63995bf4171c8f70022d63feb62107`, modified `2026-12-03T18:56:19.317498+00:00`. Production assets `index-MzXE4RTT.js and index-B-G1ITpA.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical hover translation

- Packaged source `d4eae73f74f6b8235f91eeb4347408c51c5e3805` on `codex/mila-reading-room` enables **Settings → Reading → While reading → Translate on hover** by default. A 110 ms pointer dwell previews New and Learning words under the word and in the active Word inspector. Wheel and scroll cancel the preview and suppress activation for 220 ms. Hover leaves word status and pins untouched.
- Clicking a previewed New word marks it Known. Clicking without a preview uses the existing Reader behavior. The first click on an active preview keeps its translation visible and preserves or creates the existing inline pin when click-to-pin is enabled. Later clicks retain click-to-hide. Passive translation uses the configured lookup route, with preloaded, saved and dictionary results available while the contextual lookup runs.
- `npm run build` and `git diff --check` passed. `node /tmp/mila-hover-check.mjs` passed five simulated hover scenarios for status eligibility, pointer dwell, one-shot click, scroll suppression, and stale lookup or lesson changes. `node --test scripts/reader-chunks.test.mjs` passed 5 and `npm run test:reader-dictionary` passed 2.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once. Release compilation finished in `3m 13s` and produced one bundle. Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. Verified bundle identity, embedded assets and byte-for-byte icon match. The app stayed closed. Native hover behavior and live lookup latency await user review.
- Canonical executable SHA-256 `e90e37e9ee91afe49eebb4cfaf3497002e75eccc919c762ba7f37c6ef72f68f9`, modified `2026-12-03T18:43:47.043812+00:00`. Production assets `index-CUsd-gPO.js and index-B-G1ITpA.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical Reader margin event previews

- Packaged source `5861382d1109ad2290b299fc912d7290385401c1` on `codex/mila-reading-room` moves Long Timeline info buttons to the margin beside the event's opening line. Page arrows move outward when markers are present. The bubble closes on pointer exit and ignores pointer input. Keyboard focus can open it. **Timeline settings → Long event previews in the reading margin** retains the existing preview preference.
- Previously generated events load from the chapter cache even when the Timeline tab is closed. Long chapters can run two independent online batches concurrently while retaining the same source, model and output budget. Single-request chapters use the existing generation path. Live latency and native hover behavior remain unverified.
- `npm run build` and `git diff --check` passed. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline timeline::tests` passed all three focused tests. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once. Release compilation finished in `3m 13s` and produced one bundle. Strict deep signature verification reported `valid on disk` and `satisfies its Designated Requirement`. The app stayed closed.
- The canonical executable SHA-256 is `fed17f46635b19eaa5b5e55358c724dbc6afd44ad857e5366994c51995b44132`, modified `2026-12-03T17:39:21.183943+00:00`. Production assets `index-DdkpSpfl.js and index-BXzuLYK0.css`. Bundle identity and source icon match passed. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical build with Long Timeline and Page view fit

- Canonical Mila.app packages source `3ffae0c5a7ccb4291aacc6662453584a4b19d460` on `codex/mila-reading-room`, including chapter-aware Long Timeline `fd2e51c` and Page view fit `179ef26`. In the Timeline tab, choose Long and enable **Timeline settings → Event previews in Long** to reveal the event info buttons. Clicking an event title jumps to the matched passage.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once. Release compilation finished in `0.60s` and produced one bundle. `codesign --verify --deep --strict --verbose=2` reported `valid on disk` and `satisfies its Designated Requirement`. Verified bundle ID, embedded Vite assets, and byte-for-byte icon match. The source checks and known limits are recorded below. Native appearance and live model output await user review.
- Canonical path `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app`. Executable SHA-256 `5ad86e237b5ca2b90bfdeb470601aaeb290e2a15c6fd677c127808ccc9495d20`, modified `2026-12-03T14:44:39.658038+00:00`. Production assets `index-Bnw4bkcD.js and index-CZBkMZxF.css`. Existing screenshot changes and agent files are outside this build. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Chapter-aware Long timeline

- Source `fd2e51c` on `codex/mila-reading-room` sends the imported book title, chapter title and book order alongside the current chapter text. Long timelines return English event titles and blurbs. An exact quotation in the original language locates each event at a UTF-16 source offset, so page labels follow reflow and clicking an event takes the Reader to the matched word.
- **Timeline settings → Event previews in Long** is off by default. When enabled, the info button previews an event on hover, focus or click. **Next** follows the current Reader position. Regenerate requests a fresh timeline.
- `npm run build` and `git diff --check` passed. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline timeline::tests` passed 3 tests with mocked responses, covering UTF-16 offsets, multiple batches, and ambiguous or invalid anchors.
- Canonical Mila.app remains at `4eb80c6`. The Timeline and Page view changes are ready for a requested build. Native appearance and live model output remain pending. Existing screenshot changes and local agent files remain outside this milestone.

## Historical handoff · Page view fits the last line

- Source `179ef26` on `codex/mila-reading-room` checks the composed paragraph height at each selected page break and stops the reading highlight from extending the paged scroller. The attached native evidence showed a final line below the fold. Continuous Scroll view still uses its existing layout.
- A disposable headless Chromium layout probe used the Reader styles and synthetic Italian prose across 108 width, height, font size and line spacing combinations. Cases with overflow went from 61 to 0 and page ranges covered the source tokens in order. `./node_modules/.bin/tsc -b`, `node --test scripts/reader-chunks.test.mjs` (5 passed) and `git diff --check` passed. Native verification awaits user review.
- Canonical Mila.app remains at `4eb80c6`. The pagination fix is ready for the next requested build. Existing screenshot changes and local agent files remain outside this milestone.

## Historical handoff · Canonical sunrise icon with native silhouette

- Packaged source `4eb80c6dbeef303514a071ae6357f2bcbccab80e` on `codex/mila-reading-room` fits the user's existing sunrise artwork to the opaque 824 × 824 macOS rounded tile on a transparent 1024 × 1024 canvas. The macOS Quick Look icon renderer reproduced the gray plate on the earlier bundle and showed a single sunrise tile for the rebuilt bundle. Mila was not launched.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once, including TypeScript and Vite. Release compilation finished in `2m 10s`. Strict deep signature verification and embedded frontend asset checks passed. The bundled `icon.icns` matches the source export byte for byte. Finder itself awaits user review.
- Canonical path `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app`. Executable SHA-256 `9bd54623ab63a86ee792738f2e61e381281950ac02dde7bec1631c0d78a731ac`, modified `2026-12-02T23:15:41.619846+00:00`. Production assets `index-CVRcNt1k.js and index-DC5rnO5q.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Canonical Glass Sunrise Horizon build

- Packaged source `c19641f613fc17fc6757a813c9109f45fde7c29c` on `codex/mila-reading-room` includes the icon change `5d8b434` and fast Word learning hints `4eb0ee7`. The startup and shared loading artwork uses the sunrise PNG. The legacy moon artwork rules were removed.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once, including TypeScript and Vite. Release compilation finished in `2m 00s`. Strict deep signature verification and embedded frontend asset checks passed. The bundled `icon.icns` matches the source export byte for byte. Native appearance awaits user review.
- Canonical path `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app`. Executable SHA-256 `7134a36c0c4424576f24b21ff96ab1fbe9df7c098f349e816a1165f6015a356e`, modified `2026-12-02T23:10:25.165808+00:00`. Production assets `index-PG_E3-Uz.js and index-DC5rnO5q.css`. [Build receipt](docs/milah/verified-builds.json)

## Historical handoff · Glass Sunrise Horizon icon in source

- Replaced the app artwork with the user’s Glass Sunrise Horizon image. The 1024 × 1024 export isolates the glass tile on a transparent canvas with macOS-style padding. The existing Tauri pipeline generated the checked-in icon assets used by the bundle, About and onboarding.
- Confirmed PNG dimensions and transparency with `sips` and extracted the macOS iconset with `iconutil`. The canonical bundle remains at `415cb50` pending a requested build.

## Historical handoff · Fast word learning hints in source

- The Reader’s AI menu now calls the batch job **Word learning hints**. ChatGPT sends up to 300 uncached targets in one request. Each target carries the selected word, its context and offset, and the existing contextual gloss where available. The response is a line per word with a reusable phrase and gloss, a brief usage tip, or an empty result. Local AI still uses smaller batches. Full word details and the Chinese quiz retain separate behavior.
- Hints appear in the Word inspector, where phrases can be pronounced and saved. **More word details** is optional. The existing contextual translation remains authoritative. Compatible Tutor notes are reused and cancellation still stops after the active batch.
- TypeScript and three focused Tutor tests passed, including mocked parsing of 300 hints. Canonical Mila.app remains at `415cb50`. This follow-up contains source changes only. Live provider latency is unmeasured.

## Historical handoff · Canonical compact vocabulary inspector

- Packaged source `415cb504df38c2d50f13c5eda749a05f5991e965` on `codex/mila-reading-room` builds on the grouped AI Settings milestone. The contextual translation is authoritative. Tutor notes provide optional vocabulary information and never replace the displayed translation. Translation prompts, routing, and cache keys retain their behavior.
- The docked inspector shows useful enrichment directly. Sentence breakdown remains an explicit action under Dictionary and tools. Probable transcription corrections appear as suggestions. Vocabulary preparation in the Reader's AI menu covers the current page (zero pages ahead), subsequent pages, or the whole lesson. It skips Known and ignored terms, deduplicates exact word and sentence pairs, reuses compatible notes, and reads any matching contextual translation without making a translation request. Cancellation stops after the in-flight batch.
- Focused check `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline --locked tutor_` reported `2 passed; 0 failed; 192 filtered out`. The single `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` included TypeScript and Vite and finished the release profile in `2m 27s`. Strict signature and embedded asset verification passed. Native appearance and live model output await user evaluation.
- Canonical bundle `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app`. Executable SHA-256 `b506276622ee5bdaf46ffadd7e88e8d9042b314a9586d00728087dce23758b5d`, modified `2026-12-02T22:37:01.440037+00:00`. Production assets `index-C-kueu94.js and index-BzhCE1I0.css`. [Build receipt](docs/milah/verified-builds.json)
- Existing working-tree screenshot changes and local agent files remain outside this milestone.

## Historical handoff · Canonical build with AI controls grouped by feature

- Packaged source `c24d0930a7edce458f712615699635c6e91f4fe2` on `codex/mila-reading-room` includes `1230048`. Settings groups each engine with its active model selector. The Word inspector Tutor model also powers page-ahead Tutor notes and sentence breakdown. Translation preload has its own row for batch word translations. Local features share a model. Instant translation and chat share the existing model for providers other than ChatGPT. ChatGPT model lists still come from the account catalog.
- The ChatGPT account section contains authentication, status, and model refresh. The shared Settings background rule now preserves the dropdown indicator’s position and repeat settings. AI Settings keeps its platform dropdown indicator.
- `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` ran once, including TypeScript and Vite. The release step finished in `2m 34s`. Strict deep signature verification and the embedded production asset match passed. Native appearance is pending user verification.
- Canonical path `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app`. Executable SHA-256 `2d254abcf4ec45c890713c39123cbbc530010b64fec864acccecfd4491abc910`, modified `2026-12-02T22:01:40.242664+00:00`. Production assets `index-CWwhwf56.js and index-DSn1t6od.css`. [Build receipt](docs/milah/verified-builds.json)
- Existing working-tree screenshot changes and local agent files remain outside this milestone.

## Historical handoff · Source-only AI Settings clarification

- The permanent operating protocol in [AGENTS.md](AGENTS.md) now defines desktop non-interference, focused checks, and builds only on request. The earlier native verification below is historical.
- AI Settings exposes the existing Word inspector tutor model for contextual notes and enrichment, Tutor preloading, and sentence breakdown. Instant translation and translation preloading have separate routes. Chat and simplification share their route. Local features share the selected language model. Existing provider catalogs, keys, and defaults are preserved.
- Follow-up on the user’s screenshot places the tutor first, distinguishes engines from models, links to the ChatGPT model section, and uses the platform dropdown indicator in AI Settings to avoid tiled chevrons. Source only. Native appearance awaits user testing after a requested build.
- Tutor cache entries stay associated with their model. A switch looks up the newly selected model’s entries and does not purge or regenerate earlier notes. Switching back can reuse the previous entries.
- `./node_modules/.bin/tsc -b` and `git diff --check` passed. The canonical app and build receipt still point to `4f9ccd2`. The Settings edits are pending an explicitly requested build.

## Historical handoff · Canonical Mila.app delivered — contextual Word inspector

- Branch `codex/mila-reading-room` at packaged source `4f9ccd2c3feddd92110a2dfc929dea9239123f53`. The inherited source `bf63f84` and receipt `a7cfcfb` are ancestors. The Library experiment remains on `codex/library-reconstruction-paused` at `ccf3a7f`. Existing `docs/milah/screenshots/latest/` changes, untracked `reading-room/` and `import-review/` captures, and local `.agent/`, `.agents/`, and `skills-lock.json` remain outside the milestone commits.
- Canonical bundle `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app` (`com.raphaelbenjamin.mila`, 110.30 MiB). Executable SHA-256 `d2d5982dd1493034c43c9d6dc5944bb3f23f2e906ed493925155a198b48889c2`, modified `2026-12-02T21:12:37.515191+00:00`. Embedded `index-DumeDRRq.js` and `index-CI-64ypz.css` match the production build. [Build receipt](docs/milah/verified-builds.json)
- Docked Word shows the selected form, local or generated grammar, contextual gloss and source sentence, and learning status above reusable chunks. Forms, related vocabulary and insights disclose on demand. Related lookup keeps the original Reader selection, and Chat receives an editable follow-up question. The floating view shares the primary content and opens the full inspector on demand. The final CSS change fixes WebKit track expansion when undocking at compact window sizes.
- Saved translations and statuses come from Mila vocabulary. Installed dictionaries supply offline glosses and morphology and ground Tutor generation. Local AI or ChatGPT supplies contextual translations and enriched notes. Compact preloads fill primary context, and explicit enrichment can add deeper sections. The Tutor stores contextual notes and reusable lemma and sense data separately. `tutor-v4` and earlier notes remain readable. Saving chunks uses existing vocabulary keys and preserves existing definitions and statuses.
- Checks passed. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` finished the release profile in `3m 19s`. `codesign --verify --deep --strict --verbose=2` reported `valid on disk` and `satisfies its Designated Requirement`. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline --locked` reported `156 passed; 0 failed; 38 ignored`. `npm run test:reader-dictionary` passed 2 tests. `node --test scripts/reader-chunks.test.mjs scripts/translation-cache.test.mjs` passed 9 tests. `MILA_TEST_PORT=1429 node scripts/verify-core-workflow.mjs` printed `ALL E2E CORE WORKFLOW CHECKS PASSED`. The Impeccable scan returned `[]`.
- Chromium development preview at `http://127.0.0.1:1429/` used an isolated synthetic browser profile. Focused checks covered Dark and Light at `1440×900`, `1280×800` and `980×640`, 4.5:1 status-label contrast, keyboard status changes, related Back and focus, normalized chunk saves, sentence spotlight geometry, punctuated meaning chunks, an editable Chat draft, float/dock, Hebrew, Mandarin and long German text.
- Packaged tests ran the canonical executable with `MILA_DATA_DIR=/tmp/mila-word-packaged.3M8fz1` and `MILA_GLASS_MODE=liquid`. WKWebView verified compact controls after undocking, cached `glaube`, AI tools, a saved expression across restart, and the persisted `dachte` note generated by Qwen 2B before the final CSS-only change. The packaged test process was closed. [Before, native 1440 × 870](docs/milah/screenshots/word-inspector/before-native-dark.png) · [Dark, native 1440 × 870](docs/milah/screenshots/word-inspector/native-docked-dark.png) · [Light, native 1280 × 800](docs/milah/screenshots/word-inspector/native-docked-light.png) · [Floating, native 980 × 640](docs/milah/screenshots/word-inspector/native-floating-light-980x640.png)
- Visual direction follows the approved conceptual reference and is ready for visual review. Small local models can return sparse or uneven enrichment. Stop lets the in-flight preload batch finish and cancels the rest. Live ChatGPT generation remains unverified. Next task is user review of the packaged Word inspector.

## Historical handoff · Canonical `Mila.app` delivered (`bf63f84`) — In-text AI Tutor Harness & Sentence Tutor (legacy Chunk Mode removed)

- **Branch & revision:** `codex/mila-reading-room`, packaged source commit `bf63f8416f422f7a2066a8ebc9666d3070c7caed`. Preserved Codex's unapproved Library experiment untouched on `codex/library-reconstruction-paused` (`ccf3a7f`).
- **Canonical production bundle (UPDATED & VERIFIED):** `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app` (`110.16 MiB`, `com.raphaelbenjamin.mila`, executable SHA-256 `5907f8240b920eded7afb69db7bced000414d725f254dd038500d9bfa0422a8c`, `codesign --verify --deep --strict` passed, icon SHA-256 matched, zero `"Dev preview"` / `/__dev/sample-db.json` leakage, recorded in `docs/milah/verified-builds.json`).
- **Completed in this pass (`bf63f84`):**
  1. **Removed legacy Chunk Mode from UI (`src/views/reader/{Display,PagePreloadMenu,Reader}.tsx`, `src/views/Settings.tsx`):** Removed `<ChunkModeOptions>` from Display and Settings, removed legacy `Chunks` preload row from `✦ AI tools`, and disabled `chunkMode` in Reader (while preserving `chunkBreakdown` helpers so `scripts/reader-chunks.test.mjs` and Rust tests keep passing).
  2. **All-language Preloaded Word Tutor Snippets (`src-tauri/src/commands.rs`, `src/views/reader/{pagePreload.ts,PagePreloadMenu.tsx,ReaderExplain.tsx,WordPanel.tsx}`):** Upgraded `Explanation` (`form`, `usage`, `related`, `parts`, `examples`, cache `tutor-v4`) and `explain_selection` / `explain_page_batch` prompts using `online::Role::Explain` (connected ChatGPT flagship or local Qwen3.5). Added `useTutorLookahead` for all languages with `Pages ahead`, `Local AI / ChatGPT` engine selector, `Model` link, and optional `Auto-preload on open` toggle (`tutor_preload_on_open`) inside `✦ AI tools`. Rendered `TutorSnippet` directly below the violet AI translation in both docked Word Inspector and floating margin card, backed by instant in-memory + SQLite caching.
  3. **On-Demand Sentence Tutor (`tutor_sentence` Tauri command, `SentenceTutorCard`, `.w.tutor-sent`):** Added cached `tutor_sentence` backend command (`sent-tutor-v1`) and `Break down sentence` pill in `WordPanel`. Toggling it softly spotlights the active sentence in place on the reading page (zero prose reflow) and shows a natural sentence translation, 1-line structure intuition note, and always-visible clickable meaning-chunks that select the matching word/phrase directly in the Reader.
  4. **Floating Margin Card Geometry Fix (`src/styles/mila-system.css`):** Fixed `.wp-float.mila-margin-card` (`top: 0; bottom: auto; overflow: hidden`) so tall cards grow downward inside `maxH` with internal scrolling instead of overflowing upward into the top bar / traffic lights.
- **Verbatim checks:** `npm run build` (`558ms`, 0 errors), `npm run test:reader-dictionary` (`2/2`), `scripts/reader-chunks.test.mjs` + `scripts/translation-cache.test.mjs` (`9/9`), `cargo test --lib --offline --locked` (`155 passed; 0 failed; 38 ignored`, including `tutor_requires_a_complete_example_including_reading_for_chinese`), `scripts/verify-core-workflow.mjs` (`ALL E2E CORE WORKFLOW CHECKS PASSED`), and AI Tutor visual/DOM checks (`docs/milah/screenshots/tutor-review/` across Dark/Light `1440×900`, `1280×800`, `980×640`).
- **Next actionable task:** Await user feedback on the new AI Tutor Harness in canonical `Mila.app`, then proceed with the next requested milestone (e.g., optional Pre-Read Warmup + manual cross-chapter word graduation, *i+1* Bridge, or **Settings** Liquid Glass reconstruction).

## Historical handoff · Canonical `Mila.app` delivered (`46c6598`) — Top-right utilities, non-overlapping Reader controls & Mila branding

- **Branch & revision:** `codex/mila-reading-room`, packaged source commit `46c65988cff364fa354aa62df037e2360595fefb`. Preserved Codex's unapproved Library experiment untouched on `codex/library-reconstruction-paused` (`ccf3a7f`).
- **Canonical production bundle (UPDATED & VERIFIED):** `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app` (`110.07 MiB`, `com.raphaelbenjamin.mila`, executable SHA-256 `add54d8b8c9f0580276696274cadfe4a6578387acabb2955840ec9a1be8481a0`, `codesign --verify --deep --strict` passed, recorded in `docs/milah/verified-builds.json`).
- **Completed in this pass (`46c6598`):**
  1. **Top-right `Progress` & `Settings` utilities + streamlined dock (`src/components/mila/index.tsx`, `src/components/ImmersiveDock.tsx`, `src/styles/mila-system.css`):** Placed `Progress` (with compact streak badge) and `Settings` in the top-right drag bar across all non-Reader views (immediately to the left of `Search library` / `Search vocabulary`), and removed `Progress`, `Settings`, and `Profile` from the bottom dock (`Library`, `Reader`, `Vocabulary`, `Training`, `⋯` [Playlists, Discover, Chat], Language, Appearance, `+ Import`).
  2. **Zero-obstruction Reader page controls & media playback lane (`src/views/reader/{Reader,Player}.tsx`, `src/styles/mila-system.css`):**
     - Text-only books & articles (`!hasBottomPlayer`): moved compact page progress (`1 / N` + `✓` Mark page known) into a frosted `.mila-top-page-pill` in `.reader-top` and removed the bottom pill completely.
     - Audio & video lessons (`hasBottomPlayer`): replaced the floating hover-triggered overlay with a dedicated `flex: none` non-overlapping `.mila-reader-pill-lane` below `.reader-leaves` / `.reader-scroll` (pagination stops cleanly `45px` above the playback pill, with `• Back to current` tucked inline beside the pill).
  3. **User-facing Umbra/Lumen → Mila cleanup (`src-tauri/src/{chatgpt,online,ai,commands,link,media,search,ytnative}.rs`, `src/changelog.json`):** Replaced remaining user-facing error, ChatGPT usage-limit, system-prompt, and What's New strings with `Mila` (while preserving GPL-3.0 upstream credit in About, `Import from Lumen` in Backup, and internal DB/event names).
- **Verbatim checks:** `npm run build` (`518ms`), `npm run test:reader-dictionary` (`2/2`), `scripts/reader-chunks.test.mjs` + `scripts/translation-cache.test.mjs` (`9/9`), `cargo test --lib --offline --locked` (`155 passed; 0 failed; 38 ignored`), `scripts/verify-core-workflow.mjs` (`ALL E2E CORE WORKFLOW CHECKS PASSED`), and geometric overlap checks (`docs/milah/screenshots/polish-review/`).
- **Next actionable task:** Reconstruct **Settings** with cohesive Liquid Glass & macOS-native grouped panes (next requested priority), then continue **Vocabulary**, **Playlists**, **Progress**, **Discover**, and standalone **Chat**.

## Historical handoff · Canonical `Mila.app` delivered (`fb4153e`) — Import, semantic colors, Reader inspector & perf

- **Branch & revision:** `codex/mila-reading-room`, packaged source commit `fb4153ed6e39cff08ad56daec43cae3d3e1d1ea2` (removing the side-tab accent stripe on active Timeline rows flagged by the Impeccable hook). Preserved Codex's unapproved Library experiment untouched on `codex/library-reconstruction-paused` (`ccf3a7f`). Pre-existing `docs/milah/screenshots/latest/` diffs, `docs/milah/screenshots/reading-room/`, `docs/milah/screenshots/import-review/`, and local agent files (`.agent/`, `.agents/`, `skills-lock.json`) remain unstaged/untracked.
- **Canonical production bundle (UPDATED & VERIFIED):** `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app` (`110.07 MiB`, `com.raphaelbenjamin.mila`, executable SHA-256 `4b5f421fe6954ed473c56d06678d4d0a61f56d5409c7ff25741e0d4d4a158ec8`, recorded in `docs/milah/verified-builds.json`).
  - `codesign --verify --deep --strict`: passed (`0`). `cmp icon.icns`: matched.
  - Production assets (`dist/assets/index-DqQk-ZPs.js`, `dist/assets/index-B6t6EaA1.css`) verified to include `import-intake`, `mila-aside-glass`, `training-scope-bar`, `#8fa8ff` and `0` occurrences of `"Dev preview"` or `"/__dev/sample-db.json"`.
  - Disposable native smoke launch (`MILA_DATA_DIR=/private/tmp/mila-canonical-smoke MILA_GLASS_MODE=liquid`): `STATUS=ALIVE`, `[mila-glass] backend=liquid-glass reduce_transparency=false`, created `lumen.db` (`4096 B`), cleanly terminated and removed afterwards so Finder opens the user's personal library.
- **Completed in this milestone (`9f6d64e` + `b81549a` + `3530fef`):**
  1. **Unified Import Dialog:** Confirmed all Import entry points open the unified intake (`ImportSheet.tsx`), refined footer source chips and primary `Import` button to pill capsules (`import-sheet.css`), and packaged into canonical `Mila.app` (resolving why Finder previously showed the old `c8dda2b` tab-based sheet).
  2. **Centralized Semantic Learning Palette (`src/styles/tokens.css`, `src/styles/mila-system.css`, `src/styles/training.css`):** Centralized `--mila-word-new` (`#8FA8FF` dark / `#536AC8` light), `--mila-word-learning` (`#E2A23A` / `#A66D10`), `--mila-word-translation` (`#B9A7FF` / `#7457BF`), and `--mila-word-known` (`#63B67A` / `#287D48`) across Reader, Inspector, Vocabulary (`--ok`), and Training. Known words have zero underline in Reader; New/Learning use adaptive `clamp(1.5px, 0.095em, 2.15px)` rounded-end underlines; inline translations remain readable at `max(13px, 0.76em) / 1.38`.
  3. **Reconstructed Reader Inspector (`src/views/reader/{Reader,ReaderChat,TimelinePanel,WordPanel}.tsx`, `src/views/chat/ChatThread.tsx`, `src/styles/mila-system.css`):**
     - Shared `open-glass-ui` `<Glass material="frosted">` `Word | Timeline | Chat` top navigation with identical pixel geometry (`top: 15, left: 1100, width: 321, height: 28`) across all 3 tabs and `16px` horizontal insets.
     - Calm minimal Word empty state (`Select a word`, brief hint, semantic dots, clean bottom utility strip for `Copy page text` & `Preload whole lesson`) and borderless selected-word hierarchy.
     - Reconstructed Timeline with matching `<Glass material="frosted">` `Short | Medium | Long` capsule, `Page X / Y` badge, regenerate icon, skeleton loader, and accented editorial rows.
     - Reconstructed embedded Chat with compact header, lightweight borderless prompt rows, clean privacy disclosure, non-clipping compact placeholder (`Ask about this lesson…`), solid `Prompts` pill, and Liquid Glass composer.
  4. **Concrete Performance Improvements:** Removed `300ms` artificial open delay on `.wp-dock`, replaced `<AnimatePresence mode="wait">` unmount/remount tab switching with lazily mounted persistent panes (`0.3–0.4ms` tab switch, preserved scroll & Timeline/Chat state), removed full-panel `blur(30px)` behind long text in `.word-panel`, and replaced bouncy springs with `120–160ms` ease-out (`useReducedMotion()` aware).
- **Verbatim checks:** `npm run build` (`576ms`, 0 errors), `npm run test:reader-dictionary` (`2/2`), `scripts/reader-chunks.test.mjs` + `scripts/translation-cache.test.mjs` (`9/9`), `cargo test --lib --offline --locked` (`155 passed; 0 failed; 38 ignored`), `scripts/verify-core-workflow.mjs` (`ALL E2E CORE WORKFLOW CHECKS PASSED`), Chromium captures saved under `docs/milah/screenshots/inspector-review/`.
- **Next actionable task:** User visual review of the newly packaged canonical `Mila.app` opened via Finder against their real personal library, then continue Workstream B on **Vocabulary**, **Playlists**, **Progress**, **Discover**, **Chat**, and **Settings**.

## Historical handoff · Import finalized, shared UI foundation consolidated & Training reconstructed

- **Branch & status:** `codex/mila-reading-room` (working from verified production baseline `c8dda2b` + Codex safeguards `dc9c100` + Library chapter search `26e122a`). Preserved Codex's separate unapproved Library experiment untouched on `codex/library-reconstruction-paused` (`ccf3a7f`). Pre-existing `docs/milah/screenshots/latest/` diffs, `docs/milah/screenshots/reading-room/`, `docs/milah/screenshots/import-review/`, and local agent files (`.agent/`, `.agents/`, `skills-lock.json`) remain unstaged/untracked.
- **Canonical production bundle:** Unchanged at `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app` (baseline `c8dda2b`, executable SHA-256 `27955734358fc8ca22705cdaf42b732de131a899a1468c155d3b6880d4198d09`). Unreviewed changes remain in development preview only — no full native bundle rebuild yet.
- **Completed in this session:**
  1. **Recovered & finalized Codex's Import dialog (`src/views/ImportSheet.tsx`, `src/views/import/import-sheet.css`):** Preserved Codex's unified intake design (drop/browse well -> `or` -> paste text/URL textarea with auto-link detection & conditional title -> footer `Audio & video` / `Podcast` source chips + primary `Import` / `Open link` button). Fixed two unfinished edge cases: (a) clicking `Back` from a file preview or hitting a file-read error no longer strands the user on the legacy duplicate `Choose files` box — it returns cleanly to the unified intake; (b) added `⌘Enter`/`Ctrl+Enter` paste submission, defensive `!preview` guard, focus ring/reduced-motion polish. Updated `scripts/verify-core-workflow.mjs` for conditional `#imp-title`, `.mila-card-title`, and 3-state status (`Learning`).
  2. **Workstream A — Global Liquid Glass & macOS control consolidation (`src/components/ui.tsx`, `src/styles/mila-system.css`):** Centrally harmonized `.sheet` (Liquid Glass surface, `18px` radius, zero ugly outer `:focus` outline, fast `170ms` ease-out), `.menu` (`130ms` ease-out + `useReducedMotion()`), `.toast` (Liquid Glass pill, `useReducedMotion()`, removed `.toast-glow`), `.btn` / `.icon-btn`, `.segmented` (borderless track + elevated pill matching `.mila-segmented`), native `select:is(.select, .input)` (custom macOS chevron & uniform `30px` height across `Settings`, `Training`, `OnlineSection`, `BackupSection`, `ImportSheet`, `ChatThread`, `PagePreloadMenu`), `.input` / `.textarea`, `.switch` (exact `36×20px` geometry + `16px` knob), `.bar`, `.file-drop`, unified `--mila-accent` focus rings, and `[data-reduce-transparency="1"]` solid fallbacks.
  3. **Workstream B — Training reconstruction (`src/views/Training.tsx`, `src/styles/training.css`):** Rebuilt Training to lead with the practice action (`MilaPageHeader` with live deck/to-review count, `⋯ Tools` menu for Sort/Recheck/Audio settings, and dominant `▶ Start drill · N` primary CTA). Replaced stacked setup panels with one calm scope bar (`MilaFilterPills` for difficulty + `MilaSegmented` for `All | To review | Reviewed` + `Options` popover for Shuffle, Autoplay, Auto-reveal, Audio content). Consolidated per-level maintenance buttons into one `✦ Prepare` menu per level card, quieted per-row reset buttons to subtle icon buttons, and focused the active drill stage (`< Back`, centered `1 / N` + `MilaProgressBar`, `Options`, clean two-tier `Again / Reveal / Known` + utility strip, `134.5px` dock clearance at `980×640`).
- **Verbatim verification results (browser preview against isolated mock DB on `http://127.0.0.1:1481`, dev server stopped afterwards):**
  - `npm run build`: **PASSED** (`tsc -b && vite build`, `✓ built in 607ms`).
  - `npm run test:reader-dictionary`: **2 passed, 0 failed** (`168.3ms`).
  - `node --test scripts/reader-chunks.test.mjs scripts/translation-cache.test.mjs`: **9 passed, 0 failed** (`182.1ms`).
  - `MILA_TEST_PORT=1481 node scripts/verify-core-workflow.mjs`: **`ALL E2E CORE WORKFLOW CHECKS PASSED`** (steps 1–7: Library -> new Import dialog -> Reader -> page `1 / 3 -> 2 / 3` -> floating AI popover -> rapid clicks -> `Learning` status=1 persisted across full reload).
  - Browser visual & drill verification (`/tmp/mila-session-shots/`): inspected `training-dark-1440.png`, `training-light-1440.png`, `training-drill-dark-1440.png`, `training-drill-dark-980.png`, `import-dark-1440.png`, `settings-dark-1440.png`. Verified `980×640` drill clearance (`gradeBottom: 440.7px < dockTop: 575.2px`) and drill grading (`1 / 4 -> 2 / 4`).
- **Next actionable task:** Await user visual review of Import + global controls + Training in development preview (`npm run dev` or native dev preview), then continue Workstream B in order: **Vocabulary** (inline detail drawer / cleaner row status matching 3-state model), **Playlists** & **Progress**, **Discover** & **Chat**, **Settings**, followed by consolidated native verification and canonical `Mila.app` rebuild at milestone acceptance.

## Historical handoff · Library search review (prior Codex checkpoint)

- Branch `codex/mila-reading-room`, implementation `26e122a`, safeguards `dc9c100`. The current checkout contains both. The pre-existing latest screenshot diffs, untracked reading-room captures and local agent tooling remain outside these commits.
- The user identified the dark Spanish composition as the development starting point. The earlier light French design remains separate on `codex/library-reconstruction-paused` at `ccf3a7f`. The investigation below is historical and its pause has been lifted.
- The first resumed Library change exposes direct chapter matches in compact search results. The native test opened chapter 1 from a query while the saved chapter was chapter 2. Compare [before](docs/milah/screenshots/library-search/before.jpg) and [after](docs/milah/screenshots/library-search/after.jpg). The preview awaits visual review. Reader, then Training and the remaining pages, follow the order in UI_MIGRATION.md.
- Development preview uses the repository executable `src-tauri/target/release/mila` with Vite port 1477, the visible Dev preview indicator and `MILA_DATA_DIR=/tmp/mila-baseline-investigation/spanish-fixture`. The verified canonical bundle remains at the path recorded below. No experimental frontend was packaged there.
- `npm run build` reported `✓ built in 527ms`. `npm run test:reader-dictionary` reported `pass 2`, `fail 0`. `node --test scripts/reader-chunks.test.mjs` reported `pass 5`, `fail 0`. `.agent/skills/impeccable/scripts/impeccable detect src/ --json` returned `[]`. Production JS had zero occurrences of the development badge and fixture endpoint strings.
- Native search probe `python3 /tmp/mila-baseline-investigation/query-qa.py after` reported `PASS opened matching chapter`. Verified light and dark at 1280 × 800 and 980 × 640. macOS constrained the largest requested window to 1384 × 870. The Chromium query probe exercised exact 1440 × 900 in both appearances along with 1280 × 800, 980 × 640 and the empty state. Later agents should review the compact search composition before canonical delivery.

## Authoritative baseline investigation · 2 December 2026

UI reconstruction is suspended. The authoritative checkout and original working directory are both `/Users/benjaminlevy/Documents/Mila` on `codex/mila-reading-room`. Both Git inspections returned one worktree. The starting production revision was `c8dda2b`. The top bar came from `18e3983`, following the gallery reconstruction in `6f71ff4` and component checkpoint `2425202`. Antigravity's last Reader changes are committed in `c8dda2b`. At takeover, uncommitted paths consisted of screenshots, a comparison HTML file and local agent tooling.

Codex launched a standalone Tauri dev executable (PID 79080) with Vite on port 1465 and an explicit disposable French SQLite profile. Its initial source included the Antigravity checkpoints. Codex subsequently changed its live Library layout. The unfinished changes and native before/proposal captures are retained at `codex/library-reconstruction-paused`, commit `ccf3a7f`. The dev process was stopped. After switching back, `git diff --exit-code c8dda2b -- src src-tauri index.html package.json package-lock.json vite.config.ts` exited 0. The source tree IDs are `de420fb715a417c06ef1958c932267ad2c906bb3` (frontend) and `e7eaf1cd9de86fc2966023819b6446ae2183e764` (Tauri), identical at the two revisions. Commit `258d95d` added documentation and verifier changes only.

The Finder package under `src-tauri/target/release/bundle/macos/Mila.app` identifies as `com.raphaelbenjamin.mila`, version 2.0.60. Its executable mtime is 06:57:14 CET, before the final source commit at 06:58:02. It carries the content-addressed asset names `index-D7OA2-FF.js` and `index-BlS9RVrq.css`. The production frontend rebuild generated both names exactly. The signed Finder executable was launched directly with a synthetic Spanish profile. Native capture at 1280 × 800 shows the compact resume card, full-width filter bar, 3:4 containers, missing-audio waveform and bottom dock. Existing Finder executable SHA-256 was `27955734358fc8ca22705cdaf42b732de131a899a1468c155d3b6880d4198d09`. The personal database was never opened during verification.


> Update this file incrementally after **every verified sub-step** so either **Google Antigravity** or **OpenAI Codex** can resume immediately at any usage-limit boundary.
> Milestone 1 setup history is archived in [`docs/milah/HANDOFF.md`](docs/milah/HANDOFF.md).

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
- Visual Capture (`npm run visuals`): **16 / 16 PNGs** in `docs/milah/screenshots/latest/` + `compare.html`; visually inspected Light, Dark, `980×640`, Reader, Hebrew RTL popover, Vocabulary, Playlists, Settings, and Import.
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

## Cohesion review after `37077d7`

The current user brief authorizes the full UI migration in the existing Reading Room system. Track current status and verification in [UI_MIGRATION.md](UI_MIGRATION.md). The worktree started with 17 changed files under `docs/milah/screenshots/latest/`, an untracked `docs/milah/screenshots/reading-room/`, and local agent tooling. Preserve their current contents and stage implementation paths explicitly.

- Ran `npm run sample-data -- --mock-out /tmp/mila-migration.PZ18E5/mock.json --backup-out /tmp/mila-migration.PZ18E5/backup`. The generator reported `"lessons":8,"terms":18`. Launched the packaged app against a disposable SQLite copy. Runtime log was `[mila-glass] backend=liquid-glass reduce_transparency=false`.
- Captured native baseline windows and accessibility trees in `/tmp/mila-migration.PZ18E5/`. The dock was used to navigate through primary and secondary routes. Settings is the first implementation batch.
- The brief references an approved open-book icon, but the supplied attachment is text only. Requested the artwork path or file. Existing app icons predate the redesign.
- Generated the approved open-book icon from the supplied 1254 × 1254 PNG. `node scripts/design.mjs` reported `✓ src-tauri/icons/`, `✓ src-tauri/dmg/background.png`, and `✓ src-tauri/nsis/`. Tauri generated ICNS, ICO, Windows PNGs and the iOS catalog image sizes.
- `npm run build` reported `✓ built in 583ms` for the Settings, Profile and onboarding revision. `.agent/skills/impeccable/scripts/impeccable detect src/ --json` returned `[]` after the Progress, Chat and Discover edits. The initial package command `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` completed with `Finished 1 bundle at:` and `Mila.app (110.18 MiB)`. `plutil` returned `com.raphaelbenjamin.mila` and `icon.icns`, and `cmp` matched the packaged icon to the tracked asset.
- The first revised native bundle opened General in light and dark, accepted a click on the shared Dark segment, resized to 980 × 640, and opened Profile in the compact dark window. Captures under `/tmp/mila-migration.PZ18E5/` use the `settings-` prefix. The next native build must include the subsequent Progress, Chat and Discover changes.
- Native app icon verified in Finder's preview for `src-tauri/target/release/bundle/macos/Mila.app` and in the macOS Dock. The earlier running copies still showed their earlier icons. The packaged bundle showed the new open-book artwork. The app retained `com.raphaelbenjamin.mila` and `canUpdate = false`.
- Native onboarding at 980 × 640 exercised welcome, backup discovery, profile entry, French selection, model guide disclosure, deferred model download and opening the first lesson. The disposable SQLite database reported `backup_on|0`, `lang|fr`, `onboarded|1`, `user_name|Jo`.
- `npm run test:reader-dictionary` reported `ℹ pass 2` / `ℹ fail 0`. `node --test scripts/reader-chunks.test.mjs scripts/translation-cache.test.mjs` reported `ℹ pass 9` / `ℹ fail 0`. Impeccable returned `[]`.
- `MILA_TEST_PORT=1439 node scripts/verify-core-workflow.mjs` initially reported `AssertionError [ERR_ASSERTION]: CDP target ready`. Once Chrome finished starting, the retry reported `ALL E2E CORE WORKFLOW CHECKS PASSED` after importing a book, turning `1 / 5 -> 2 / 5`, resolving the last rapid click, and persisting status and page through reload. This workflow used the preview translation backend.
- `npm run visuals -- --out /tmp/mila-migration.PZ18E5/chromium` captured 16 PNGs and generated `/tmp/mila-migration.PZ18E5/chromium/compare.html`, preserving the existing tracked and untracked screenshot directories.
- Second package build `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 671ms`, `Finished 1 bundle at:` and `Mila.app (110.18 MiB)`. It includes the Reader/Inspector/playback and secondary-route changes. The test profile is `/tmp/mila-migration.PZ18E5/full/`, with silent synthetic audio, a solid-color video and a local Qwen3.5 2B model. Settings data controls and the Guide/News sheet work were prepared after this build and need the final packaging check.
- Native local lookup passed on the second bundle. The disposable book displayed `notebook` and `Translated on your Mac · no data sent` after clicking `carnet` with a cold translation cache. Captured the lookup in both appearances and at 980 × 640, plus the docked inspector and Display. Played and paused a silent audio fixture, changed playback speed to `1.5×`, and played, collapsed and reopened a synthetic video.
- Native Vocabulary filtered to Known. Training advanced to `2 / 4` after reveal and grade. Progress changed to a 20-minute daily goal and the Week view. A compact drill capture exposed overlapping dock/action bounds. The source now gives scrolling routes a dedicated dock clearance and reduces the drill card height. Menu positioning also accounts for the dock.
- `MILA_DATA_DIR=$(mktemp -d /tmp/mila-migration-rust.XXXXXX) cargo test --manifest-path src-tauri/Cargo.toml --lib --offline --locked` reported `test result: ok. 155 passed; 0 failed; 38 ignored; 0 measured; 0 filtered out; finished in 4.75s`.
- Artwork checkpoint `983f114`. Native icon captures are in `docs/milah/screenshots/migration/`. Packaging the final source revision to `src-tauri/target/release/bundle/macos/Mila.app` via `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app`. The final QA uses `/tmp/mila-migration.PZ18E5/final-native/` and the preceding candidate under `/private/tmp/mila-migration.PZ18E5/settings-candidate/` for Settings and help. Direct execution from the candidate's `/tmp` alias failed with `Failed to setup app: error encountered during setup hook: unknown path`. The canonical `/private/tmp` path launched and reported `[mila-glass] backend=liquid-glass reduce_transparency=false`.
- Native Playlists created `QA reading queue`, added the synthetic chapter and toggled Loop. Chat accepted `Translate carnet.` and displayed a local response describing a notebook, diary or journal. All five Import sources rendered in the native window. A native text-entry attempt did not add its fixture. The browser workflow repeatedly passed text import and persistence.
- Final build command `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` reported `✓ built in 827ms`, `Finished 1 bundle at:` and `Mila.app (110.18 MiB)`. `codesign --verify --deep --strict src-tauri/target/release/bundle/macos/Mila.app` exited `0`. `plutil -extract CFBundleIdentifier raw src-tauri/target/release/bundle/macos/Mila.app/Contents/Info.plist` returned `com.raphaelbenjamin.mila`. `cmp` matched the packaged icon to `src-tauri/icons/icon.icns`.
- The final compact Training window showed Reveal and Known at y=481 and the dock buttons at y=611. Pressing Reveal and Known returned `AXPress 0` for each, and the drill advanced to `2 / 4`. The comparison is [native-comparison.jpg](docs/milah/screenshots/migration/native-comparison.jpg).
- `npm run visuals -- --out /tmp/mila-migration.PZ18E5/chromium-final` captured 16 views. The final `MILA_TEST_PORT=1439 node scripts/verify-core-workflow.mjs` retry passed with:

```text
PASS step 1: Immersive shell & Library loaded with sample lessons
PASS step 2-3: Imported book & opened in Immersive Reader
PASS step 4: Navigated page (1 / 5 -> 2 / 5)
PASS step 5: Floating AI popover appeared for "silencieuse" -> "“silencieuse” (preview)"
PASS step 6: Rapid clicks resolved cleanly to "une" -> "“une” (preview)"
PASS step 7: Full reload persisted book, resumed at 2 / 5, and kept word status=1
ALL E2E CORE WORKFLOW CHECKS PASSED
```

- Resume from [UI_MIGRATION.md](UI_MIGRATION.md). Open the source preview from Discover and exercise the guided-tour prompts and backup restore using a disposable profile. Provider sign-in and download paths need test credentials or fixtures. Existing `docs/milah/screenshots/latest/`, `docs/milah/screenshots/reading-room/`, and local agent files retain their starting worktree status.

## Unified Mila Component Architecture & Screen Reconstruction (Antigravity)

Recovered Codex's useful work (`983f114` approved open-book icon across bundles, `e3a31eb` Hebrew niqqud 1.8 leading, `76b7338` dock clearance / focus traps / menu collision) and built Mila's independent component architecture aligned with `ImmersiveDock`:

- **Startup & Typography (`src/main.tsx`, `src/styles/mila-system.css`):** Removed 14 unused Geist/Inter UI web font chunks and the up-to-1.5s render-blocking `fontsReady()` mount delay so UI chrome renders immediately in native `-apple-system` / SF Pro while `Literata`/`Newsreader` remain for Reader literary prose.
- **Shared Component Library (`src/components/mila/index.tsx`, `src/presentation/WindowControls.tsx`):** Added reusable `MilaDragBar`, `MilaPageHeader`, `MilaButton`, `MilaIconButton`, `MilaSearchField` (pill input with clear button), `MilaSelect` (custom frosted Liquid Glass dropdown replacing raw `<select>`), `MilaFilterPills`, `MilaSegmented`, `MilaProgressBar`, and `MilaEmptyState`.
- **Reconstructed Views & Copy:**
  - `src/views/Library.tsx`: Removed redundant top titlebar text and heavy horizontal divider, rebuilt with `MilaDragBar`, `MilaPageHeader` + compact `mila-resume-pill`, `MilaFilterPills`, `MilaSelect` sort menu, `MilaSegmented` gallery density toggle, elevated artwork shelf, concise empty/filter states, and unified selection toolbar/sheets.
  - `src/views/reader/WordFloat.tsx` & `src/views/reader/WordPanel.tsx` + `src/styles/mila-system.css`: Calmer word underlines, cohesive frosted Liquid Glass top capsule and word popover, crisp `140–160ms` exponential ease-out transitions, unified `MilaButton`/`MilaIconButton`, concise status/error copy.
  - `src/views/Vocabulary.tsx`, `src/views/Progress.tsx`, `src/views/Chat.tsx`, `src/views/Training.tsx`, `src/views/training/LightningCards.tsx`, `src/views/Playlists.tsx`, `src/views/Discover.tsx`, `src/views/Settings.tsx`: Eliminated double-headers across all routes, migrated Vocabulary and Progress to `MilaDragBar`/`MilaPageHeader`/`MilaSegmented`/`MilaProgressBar`/`MilaEmptyState`.
- **Verbatim Verification Results:**
  - `npm run build` (`tsc -b && vite build`): **PASSED** (`491ms`, `0` errors).
  - `.agent/skills/impeccable/scripts/impeccable detect src/ --json`: **`[]` (0 findings)**.
  - `npm run test:reader-dictionary`: **2 / 2 passed** (`175.7ms`).
  - `node --test scripts/reader-chunks.test.mjs scripts/translation-cache.test.mjs`: **9 / 9 passed** (`172.9ms`).
  - `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline --locked`: **155 passed; 0 failed; 38 ignored** (`2.21s`).
  - Canonical packaged bundle (`CARGO_NET_OFFLINE=true npm run app:build -- --bundles app`): **`/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app` (`109.68 MiB`)**, `codesign --verify --deep --strict` exited `0`, `CFBundleIdentifier=com.raphaelbenjamin.mila`.
- **Next Actionable Task:** Continue reconstructing remaining secondary views (`Training`, `Playlists`, `Discover`, `ImportSheet`, `Settings` sub-panes) onto `src/components/mila/` primitives and prune redundant legacy CSS in `src/styles/views.css` as views are migrated.

## Library Editorial 3:4 Reconstruction & Visual Verification (Antigravity)

Reconstructed the Library gallery to eliminate title/metadata overlap, jagged aspect ratios, and garish procedural cover gradients, verified across `1440×900` (Light & Dark), `1280×800`, `980×640`, and Empty state via `scripts/verify-library-visuals.mjs`:

- **Root Causes Fixed:**
  - Removed fixed `height: 37px` (with visible overflow) from `src/presentation/collection.css` `.shelf-caption` and moved `-webkit-line-clamp: 2` directly onto `.mila-card-title` inside a fixed 2-line slot (`36.4px`, `overflow: hidden`) above a separate `.mila-card-meta` row. Automated geometry checks dropped from `31.3px` title-to-metadata overlaps to `0` across all viewports.
  - Unified all Library artwork containers to `3:4` (`0.750` ratio) via `.mila-cover-editorial` in `src/components/Cover.tsx` and `src/presentation/ShelfItem.tsx`. Real book covers preserve full proportions via `object-fit: contain` inside a subtle matte frame; coverless audio/video/book/text items render centered waveform, cinema play-frame, book-spine, and typographic-line plates instead of Umbra's procedural gradients.
  - Fixed miniature continue-reading thumbnail padding specificity so the `3:4` cover fills its `30×40px` slot cleanly.
- **Verified Results:**
  - `npm run build`: **PASSED** (`487ms`, `0` errors).
  - `.agent/skills/impeccable/scripts/impeccable detect src/ --json`: **`[]` (0 findings)**.
  - `node scripts/verify-library-visuals.mjs after`: **0 geometry defects** across all 5 scenarios (`1440×900` Dark/Light, `1280×800` Dark, `980×640` Dark, Empty Dark).
  - Canonical `Mila.app` rebuilt: `/Users/benjaminlevy/Documents/Mila/src-tauri/target/release/bundle/macos/Mila.app` (`109.68 MiB`, `com.raphaelbenjamin.mila`, `codesign --verify --deep --strict` passed).
- **Next Actionable Task:** Await user visual review of the reconstructed Library in `Mila.app`, then proceed one screen at a time to **Reader** (Mila-native inspector, readable/non-clipping inline translations, word status system) and **Training** (dominant primary action, consolidated maintenance menus, clean vocabulary rows).

## Library Liquid Glass Bar & Reader Reconstruction (Antigravity)

- **Library Top Bar & Continue Reading (`src/views/Library.tsx`, `src/styles/mila-system.css`):** Rebuilt the Library filter/sort/view/select bar using the exact same `open-glass-ui` `<Dock material="frosted">` framework and `<Glass material="frosted">` continue-reading card as the bottom dock. Verified `0` geometry defects across all 5 Library scenarios.
- **Minimalist Reader & Auto-Hiding Bottom Liquid Glass Pill (`src/components/ImmersiveDock.tsx`, `src/views/reader/Player.tsx`, `src/views/reader/Reader.tsx`):**
  - Hid the global bottom nav dock in Reader so the Reader owns the bottom edge exclusively for its auto-hiding frosted Liquid Glass playback pill (`−15s`, Play/Pause, `+15s`, timeline scrubber, speed cycle `1×`, page controls) that disappears while reading and reappears when moving the pointer to the bottom edge.
  - Fixed legacy `.player { container-type: inline-size }` collapsing `<Dock>` width to `0px` and raised `.reader-top` / `.look-pop.reader-preferences` z-index so the frosted `Aa` popover floats cleanly above prose.
- **Apple Books 3-Option Reader Customization (`src/main.tsx`, `src/lib/reading.ts`, `src/views/reader/Display.tsx`):**
  - Bundled `Inter Variable` alongside `Literata` and `Newsreader` (3 curated fonts), 3 sizes (`Small 16px`, `Medium 19px`, `Large 23px`), 3 spacings (`Compact 1.55`, `Comfortable 1.8`, `Airy 2.1`), 3 column widths (`Narrow`, `Normal`, `Wide`), 6 paper themes (`Auto`, `Paper`, `Sepia`, `Dusk`, `Night`, `Ink`), and Lantern timing style (`Highlight` vs. `Underline`).
- **Mila-Native Inspector & Readable Inline Translations (`src/views/reader/WordPanel.tsx`, `src/styles/mila-system.css`):**
  - Replaced Lumen's old `Tap a word` + `LEGEND` + giant `SHORTCUTS` sidebar with a calm Mila-native inspector (`Select a word`, compact horizontal 3-pill legend, collapsible `Keyboard shortcuts` disclosure).
  - Fixed `.reader-inline-translation` `line-height: 1` descender clipping (`max(12.5px, 0.74em) / 1.32` with `2px` bottom padding).
- **Next Actionable Task:** After user review of Library + Reader in `Mila.app`, reconstruct **Training** (dominant primary action, consolidated maintenance menus, clean vocabulary rows).

## Reader Polish Pass — Lavender + Warm Gold Palette & Liquid Glass Inspector (Antigravity)

Applied all 7 targeted Reader fixes from user's real-app screenshots:
- **Approved Color System (`src/styles/mila-system.css`):** Lavender (`New`), Warm Gold (`Learning`), and unified Rich Violet (`--mila-tr-color`: `#b794f4` dark / `#6d28d9` light) for BOTH inline translations (`overflow: visible`, `line-height: 1.38`, zero descender clipping) and prominent `20px / 580` Word Inspector AI translations.
- **Simplified 3-State Word Status (`src/views/reader/WordPanel.tsx`):** Replaced `1 / 2 / 3 / Known` + `Ignore / Reset` micro-buttons with a clean 3-state pill (`New · Learning · Known`). Removed Keyboard shortcuts and Mila guide clutter; moved `Copy page text` and `Preload whole lesson` directly into the sidebar (removing the `...` top-bar popup).
- **Centered Bottom Playback Pill (`src/styles/mila-system.css`):** Positioned `.mila-reader-pill-zone` inside `.reader-col` (`position: absolute; left: 50%`) so the bottom Liquid Glass playback pill stays dead-center under the reading prose whether the sidebar is open or closed.
- **Margin-Anchored Floating Word Card (`src/views/reader/WordFloat.tsx`):** When the sidebar is closed, positions the lookup card in the immediate left or right margin beside the prose column so it never covers reading text (falling back cleanly on narrow viewports with `30px` clearance for inline translations).
- **Liquid Glass Inspector, AI Tools, Timeline & Chat (`src/views/reader/{PagePreloadMenu,TimelinePanel,Reader}.tsx`, `src/styles/mila-system.css`):** Stronger frosted blur (`93%` opacity + `36px` blur, `z-index: 65`) on `AI tools` so prose never bleeds through, merged translation engine selection beside `Translations`, upgraded `Timeline` `Short | Medium | Long` to `MilaSegmented`, unified `.pl-strip` top-bar pill with Liquid Glass, and decluttered Reader Chat prompts & composer.
- **Next Actionable Task:** Reconstruct **Training** next once user confirms Reader in `Mila.app`.

## 2026-12-02 · Library takeover, baseline

Ran `node scripts/capture-visuals.mjs --out /tmp/mila-takeover-audit` against c8dda2b. Final output was `generated: /tmp/mila-takeover-audit/compare.html`. The current sample shows the resume action at the far right, three titles below a full-width glass controls bar, and an audio cover forced into the same portrait frame as a book. Training presents configuration before practice. The Reader panel-open capture actually shows a floating lookup; the filename alone does not establish inspector coverage. The legacy Library verifier accepted an unrendered page with zero cards and zero defects. Added readiness and expected-content assertions and captured matched baselines with `MILA_TEST_PORT=1467 node scripts/verify-library-visuals.mjs takeover-before` (seven scenarios, card counts 7, 7, 7, 7, 7, 7, 0). Existing working-tree screenshot edits are separate.

## Verification and permanent safeguards · 2 December 2026

The original investigation above is complete. Native Finder PID 93496 and independently rebuilt bundle PID 95042 both opened the same isolated Spanish SQLite fixture. Their 83-line accessibility trees matched exactly, including labels and positions. The two attached screenshots confirm the dark Antigravity composition and the separate light French experiment. Both verification processes were closed. Launch Services still resolves Mila to the canonical repository bundle. Its executable SHA-256 remained unchanged. The old settings candidate under /tmp/mila-migration.PZ18E5 was inactive. Existing Vite servers on 1429 and 1439 point to the canonical checkout. The development process on 1465 and the temporary test server on 1462 were stopped.

Production was rebuilt using `CARGO_NET_OFFLINE=true node_modules/.bin/tauri build --no-bundle`, then packaged via `CARGO_TARGET_DIR=/private/tmp/mila-baseline-investigation/packaging node_modules/.bin/tauri bundle --bundles app`. Result was `Finished 1 bundle at:` and `Mila.app (110.10 MiB)`. Both signatures verified. All 14 JS/CSS asset filenames matched the original executable.

The permanent protocol now lives in AGENTS.md. DESIGN.md contains the approval register. Run `npm run session` to inspect checkout, worktree, changes and recorded canonical executable. Browser and native dev previews display a Dev preview indicator with accessible branch and revision. The production bootstrap excludes that component and the preview fixture loader. The production bundle remains at the c8dda2b visual baseline. The independent build was for comparison only.

### Import review · investigation

Captured the existing labeled WKWebView and a disposable rendered composition study in docs/milah/screenshots/import-review before implementation. The reference puts file acquisition above pasted content and leaves alternate sources in the footer. Reuse Mila’s Sheet and its focus trap, Lucide icons, native textarea, Tauri dialog picker and window-level native drop listener. Evaluated React Aria DropZone and react-dropzone; both introduce browser file handling alongside the existing native path pipeline. No new dependency is required.

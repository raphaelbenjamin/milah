# Milah — Live Cross-Agent Handoff (Antigravity ↔ Codex)

## Codex · 2.0.61 release candidate

Merged local 8be45c1 with b1de4e0 in an isolated checkout (8b61cba). Canonical Git metadata read-only. Resolved both history entries, audiobook counts and sync description. Initial npm ci failed ENOTFOUND, offline retry ENOTCACHED. Used installed node_modules. Reader 63/63, sync 2/2, pairing 2/2. First Rust run 185 passed, 12 failed, 39 ignored including 10 socket restrictions and 2 stale French assertions. Pairing regression passed.

## Antigravity · 30 December · First-run minimalist tour, easy iPhone QR sync & refreshed Mac + iOS GitHub visuals

Branched from `4397159` onto `feat/first-run-mobile-guide` (remote Linux devbox; macOS `.app` bundle and Cloudflare Worker deploy remain for local Mac build/deploy).

- **Minimalist Liquid Glass Guided Tour & Onboarding (`src/components/{Tour,Guide,ImmersiveDock,milah/index}.tsx`, `src/styles/tour.css`, `src/views/Onboarding.tsx`):** Replaced the 15-step theatrical tour with a calm 8-step interactive Liquid Glass walkthrough (`page`, `word`, `panel`, `display`, `player`, `finish`, `dock`, `settings`) with compositor-only transitions, zero glow halos, calibrated word-color dots, and Reduce Transparency/Reduced Motion support. Added a default-on walkthrough toggle on Onboarding's Ready card, a 5th `Settings & iPhone sync` card in `Guide.tsx`, and `data-tour` anchors on `ImmersiveDock` and `MilahDragBar`.
- **Effortless iPhone Pairing & Settings Clarity (`src/lib/{qr,mobilePairing,api,mock}.ts`, `src-tauri/src/{mobile_sync,commands,lib}.rs`, `src/views/{Settings,BackupSection}.tsx`, `src/mobile/{MobileApp,MobileLibrary}.tsx`, `scripts/setup-mobile-sync.mjs`, `mobile-sync/wrangler.example.toml`, `package.json`, `.gitignore`):** Added zero-dependency ISO/IEC 18004 QR code SVG renderer (`src/lib/qr.ts`) and client-only `#pair=` URL codec (`src/lib/mobilePairing.ts`) + `mobile_sync_pairing_link` Tauri command. Promoted **Sync with your iPhone** in `BackupSection.tsx` with a live scannable QR code, Copy pairing link, 3-step Safari Home Screen instructions, and copyable `npm run mobile:setup` wizard (creates private D1 DB + gitignored `mobile-sync/wrangler.local.toml`). Wired `#pair=` auto-pairing (stripping hash from history) + pairing-link paste + `How Milah works` disclosure + singular/plural chapter fix in `MobileApp`/`MobileLibrary`. Added concise helper descriptions in `Settings.tsx` (`General` & `Learning`).
- **Refreshed GitHub Docs & Mac + iOS Screenshots (`README.md`, `docs/{mobile-sync,ios}.md`, `docs/milah/tour/{mac,ios}-*.webp`):** Captured and visually verified 14 fresh Retina WebP screenshots of the current Liquid Glass Mac app (Library, Paper Reader, OLED Dark Mandarin Reader, Onboarding, Minimalist Tour, Settings iPhone Sync + QR, Settings AI, Training, Progress) and iOS PWA (Library, Paper Reader, OLED Dark Mandarin Reader, Settings + 4-phone `ios-showcase.webp`), and updated `README.md` with first-launch, Settings, and 3-step iPhone sync guides.
- **Checks (verbatim):** `npm run build` → PASS (`tsc -b && vite build`). `npm run mobile:build` → PASS. `npm run test:reader` → `64/64 pass`. `npm run test:mobile-sync` → `1/1 pass`. `node --experimental-strip-types --test scripts/mobile-pairing.test.mjs` → `2/2 pass`. `git diff --check` → clean. Headless Chrome verified `#pair=` auto-pairing hash strip + all 14 Mac & iOS screens visually. Next on Mac: run `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` to package the updated frontend + `mobile_sync_pairing_link` command into `Milah.app` and redeploy `dist-mobile/` if using the hosted PWA.

## Antigravity · Long-chapter iOS tap overhaul, 1–2 word offline glosses & preloads

Packaged `242b4e2`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → Finished 1 bundle at canonical `Milah.app` (127.28 MiB). `codesign --verify --deep --strict --verbose=2 "$app"` → valid on disk, satisfies its Designated Requirement. 85/85 asset names, 41/41 podcast-covers and `index.html` embedded. Executable SHA-256 (`a2cd841b...`) and timestamp (`2026-12-30T23:01:07.103Z`) recorded in `docs/milah/verified-builds.json`. Gracefully closed prior `Milah.app` (`PID 9474`), preloaded Protocols Ch. 2 (`id=2103`, `736/736`), and reopened verified build in background on default profile.

- `src/mobile/MobileReader.tsx`, `src/mobile/MobileApp.tsx`, `src/mobile/syncClient.ts`, `src/mobile/mobile.css`, `mobile-web/public/sw.js`: replaced flaky iOS `pointerup` tap detection (which UIScrollView cancelled via `pointercancel` inside scrollable containers) with a native non-passive `touchstart`/`touchmove`/`touchend` recognizer directly on `scrollRef.current` calling `e.preventDefault()` on verified stationary taps (zero delayed synthetic `click`, zero double-fire, zero 300ms delay), resolving at touchdown coordinates `(start.x, start.y)` with `Text`-node unwrapping, `elementFromPoint` ±9px probes, and underline-lane bias; removed deprecated `-webkit-overflow-scrolling: touch` and `contain: layout` WebKit hit-test freeze bugs; moved ~40k `termsByKey` / `pinsByKey` to stable mutable refs with deferred IndexedDB writes + O(1) `paraVersions` per-paragraph dirtying + scoped `resolveGlossCollisions(dirtyParas)` + incremental sync deltas.
- `src-tauri/src/mobile_sync.rs`: tightened `short_dict_gloss_with_pos()` to 1–2 words (splits `" or "` / `" / "`, trims dangling verb prepositions like `"to innovate in"` → `"to innovate"`, bumps `DICT_GLOSS_VERSION = 4`); plus `dcb6d4d` unopened-preload sync fix & `milah-preload` CLI.
- Live Cloudflare PWA deployment: `npm run mobile:build` → `✓ built in 126ms` (`index-BLIeaqV9.js`, `index-_8KHRoAD.css`). `wrangler deploy --config mobile-sync/wrangler.toml` → `https://milah-mobile.benjaminlevy00.workers.dev`, Version ID `96e5b921-d912-4647-8857-842d25050a57` (`milah-mobile-shell-v17`, `no-cache` on navigate, live `curl` verified).
- Headless Chrome iPhone (`390×844`, `mobile: true`, 10,003 word nodes, 35,000+ terms) CDP touch stress test: 6/6 passed (`dispatchMs: 0.1ms`, zero auto-Known after 1.8s, 3-tap cycle, thumb-roll + below-baseline snap, post-scroll 4/4 hit, iOS `pointercancel` + `Text`-node target resilience, 0 runtime errors).
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline mobile_sync` → 5/5 passed; `npm run test:mobile-sync` → 2/2 passed; `npx tsc -b` → exit 0; `git diff --check` → exit 0.

## Antigravity · Mobile PWA icon, auto-loaded audio & Lantern sync

Packaged `5a5eb92`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → Finished 1 bundle at canonical `Milah.app` (115.71 MiB). `codesign --verify --deep --strict --verbose=2 "$app"` → valid on disk, satisfies its Designated Requirement. 85/85 asset names, 41/41 covers and `index.html` embedded. Executable SHA-256 (`40ead398...`) and timestamp recorded in `docs/milah/verified-builds.json`. Gracefully closed prior `Milah.app` (`PID 3371`) and reopened verified build (`PID 4528`) in background on default profile.

Removed Web Speech robotic AI audiobook reader from `src/mobile/MobileReader.tsx`. Replaced manual "Load recording" + raw `<audio controls>` with automatic audio loading + local Cache Storage (`milah-mobile-audio-v1`, 8-item LRU) inside a 2-tier iOS Liquid Glass audio dock (`-15s` / Play-Pause / `+15s`, universal `playbackRates(true)` speeds `0.75×/1×/1.5×/2×`, Media Session API, saved resume position, play-from-word in Word Card). Synced `timings`, `duration`, `has_audio`, and end-to-end lesson deletions (`deleted`, `/api/sync/lesson-uids`, `deleted_lessons` + R2 cleanup + iPhone IndexedDB/cache removal) through `mobile_sync.rs` / `syncCore.mjs` / `schema.sql`. Wired Mac `LanternSpring` physics + zero-re-render 120Hz scroll/Lantern DOM refs, live Mac-matching new-word counts & clear done badges in `MobileLibrary.tsx`, and fixed offline Wiktionary definitions (`is_meta_gloss`, Italian/Spanish enclitic resolution in `dict.rs`, `pushed_dict_v = 2`). Updated `mobile-web/public/{apple-touch-icon,icon-192,icon-512}.png` to the glass book artwork.

Live Cloudflare deployment: `npm run mobile:build` → `✓ built in 133ms` (`index-Dfrb_hgI.js`, `index-6u7lDUV4.css`). `wrangler deploy --config mobile-sync/wrangler.toml` → `https://milah-mobile.benjaminlevy00.workers.dev`, Version ID `825beddd-f16c-466e-aedc-a7f5501b521d` (`milah-mobile-shell-v13`).
- `npx tsc -b` → exit 0
- `npm run test:mobile-sync` → ℹ tests 2, ℹ pass 2, ℹ fail 0
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline -- mobile_sync romance_enclitics` → test result: ok. 6 passed; 0 failed
- `git diff --check` → exit 0

## Codex · iPhone lesson recordings

Packaged eb772b1. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → Finished 1 bundle at: canonical Milah.app (115.69 MiB). `codesign --verify --deep --strict --verbose=2 "$app"` → valid on disk, satisfies its Designated Requirement. 85/85 asset names, 41/41 covers and index.html embedded. Timestamp and hash in verified-builds.json. Confirmed graceful exit and background reopen with default profile.

Wrangler local D1 + R2 with isolated synthetic lesson, `node /tmp/milah-r2-check.cjs` → PASS D1 + R2 pull/PUT/HEAD/GET, 8044 bytes. Live deployment completed after R2 activation. `npm run mobile:build` → ✓ built in 155ms. `wrangler deploy --config mobile-sync/wrangler.toml` → Deployed milah-mobile triggers (0.62 sec), version a3a2f652-0fa4-4dac-898d-d9e2ecc7eeea. R2 Standard milah-audio, public dev URL disabled. Verified live index-3aWYI_99.js, shell-v7, audio_enabled=true, unauthenticated GET 401, synthetic WAV HEAD PASS / GET PASS (byte equality), test object removed. Mac confirmed successful upload. Mac sends one compatible recording per poll, newest opened first (100 MB/file, 9 GB local ledger, no remote pruning). iPhone Load recording downloads to memory for the current lesson. Native playback untested.

`cargo test --manifest-path src-tauri/Cargo.toml --lib --offline mobile_sync` → test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 228 filtered out; finished in 0.05s
`npx tsc -b` → exit 0. `npm run mobile:build` → ✓ built in 123ms. `wrangler deploy --dry-run --config mobile-sync/wrangler.toml` → env.AUDIO (milah-audio) R2 Bucket, --dry-run: exiting now.

Private R2 route behind sync bearer auth. `npm run test:mobile-sync` → ℹ tests 2, ℹ pass 2, ℹ fail 0 (synthetic bucket).

## Codex · Personal podcast catalog

Packaged e709d14. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → Finished 1 bundle. `codesign --verify --deep --strict --verbose=2 "$app"` → valid on disk, satisfies its Designated Requirement. 85/85 asset names, 41/41 covers and index embedded. Timestamp and SHA-256 recorded in verified-builds.json. Graceful exit confirmed, reopened canonical app in background with default profile. Native UI review pending.

Latest direction supersedes default follows. 244 supplied entries + 26 prior suggestions + 8 targeted additions. Manual favorites, five topics per language, saved PL links and Most viewed for loaded YouTube metadata. See docs/milah/discover-podcasts.md. 18 personal entries flagged for verification. No live media imports.
- `node --test scripts/discover-{shows,feed}.test.mjs` → ℹ tests 8, ℹ pass 8, ℹ fail 0
- `npx tsc -b` → exit 0
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline -- discover captions link::tests` → test result: ok. 25 passed; 0 failed; 6 ignored; 0 measured; 199 filtered out; finished in 0.23s

Baseline fe9652d on codex/pre-personal-catalog-fe9652d. Reconciled supplied grid against Apple Podcasts artwork, publisher data and public YouTube listings. No episode media or transcripts retrieved. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline catalog_audio_metadata` → test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 229 filtered out; finished in 0.00s

## Codex · Discover

Packaged source `3fca352`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → exit 0, Finished 1 bundle. `codesign --verify --deep --strict --verbose=2 "$app"` → valid on disk, satisfies its Designated Requirement. 87/87 assets plus index.html embedded. SHA-256 and executable timestamp in docs/milah/verified-builds.json. Canonical app gracefully quit and reopened via `open -g "$app"` on default profile. Native visual review pending. No mobile deployment.
- `npm run test:reader-dictionary` → ℹ tests 4, ℹ pass 4, ℹ fail 0
- `node --test scripts/reader-chunks.test.mjs` → ℹ tests 5, ℹ pass 5, ℹ fail 0

Desktop shows, source recovery, recommendations and cache are described in docs/milah/discover-podcasts.md. `npx tsc -b` → exit 0. `git diff --check` → exit 0.

Rollback branch codex/pre-discover-545fc55. Public YouTube listings via yt-dlp --ignore-config -J --flat-playlist -I 1:24 --extractor-args youtubetab:approximate_date. 41 usable sources, five unavailable. Stories MFTgf2zlHrE returned it and it-orig JSON3. No personal Library data inspected.
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline -- discover captions link::tests` → test result: ok. 24 passed; 0 failed; 6 ignored; 0 measured; 199 filtered out; finished in 0.36s
- `node --test scripts/discover-{shows,feed}.test.mjs` → ℹ tests 6, ℹ pass 6, ℹ fail 0
- `node /tmp/mvis.mjs --out /tmp/mvis` (temporary variant of capture-visuals, disposable headless Chromium) → PASS queue, deduplication, retry, follow and explicit unfollow. Mocked import command. Light, Paper RTL, Dark, System. No native interaction.
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline stories_live -- --ignored --nocapture` → test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 228 filtered out; finished in 22.17s. Real audio + automatic track (877 words), isolated DB insertion, second listing.
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline discover` → test result: ok. 11 passed; 0 failed; 3 ignored; 0 measured; 214 filtered out; finished in 0.02s

---

_Rolling handoff kept compact for fast session startup (last 2–3 sessions). Full earlier history is archived in [`docs/milah/handoff-archive.md`](docs/milah/handoff-archive.md)._

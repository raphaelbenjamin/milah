# Milah — Live Cross-Agent Handoff (Antigravity ↔ Codex)

## Antigravity · Mobile PWA icon, auto-loaded audio & Lantern sync

Packaged `7a852f6`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → Finished 1 bundle at canonical `Milah.app` (115.65 MiB). `codesign --verify --deep --strict --verbose=2 "$app"` → valid on disk, satisfies its Designated Requirement. 85/85 asset names, 41/41 covers and `index.html` embedded. Executable SHA-256 (`9332d25d...`) and timestamp recorded in `docs/milah/verified-builds.json`. `Milah.app` was closed prior to build and left closed.

Removed Web Speech robotic AI audiobook reader from `src/mobile/MobileReader.tsx`. Replaced manual "Load recording" + raw `<audio controls>` with automatic audio loading + local Cache Storage (`milah-mobile-audio-v1`, 8-item LRU) inside a unified Liquid Glass bottom dock (scrubber, speed cycle, Media Session API, saved resume position, play-from-word in Word Card). Synced `timings`, `duration`, and `has_audio` through `mobile_sync.rs` / `syncCore.mjs` / `schema.sql` (including re-pushing existing podcast lessons via `pushed_timings`) and wired desktop `playbackTiming()` + O(1) DOM-mapped `rAF` loop for mobile Lantern tracking. Updated `mobile-web/public/{apple-touch-icon,icon-192,icon-512}.png` to the glass book artwork, bumped SW to `milah-mobile-shell-v8` with auto-update reload on controller change.

Live Cloudflare deployment: `npm run mobile:build` → `✓ built in 134ms` (`index-C9jtHQ-B.js`, `index-CznJPdcr.css`). `wrangler deploy --config mobile-sync/wrangler.toml` → `https://milah-mobile.benjaminlevy00.workers.dev`, Version ID `fbeb1eb4-a694-4c35-a850-97efd323168c`. Eliminated split-second scroll white-flash (stopped toggling `data-read-along` on touch/browse), moved high-frequency Lantern word updates, audio elapsed time, scrubber progress, and scroll progress to direct DOM refs (zero React re-renders per scroll frame/second/word), removed nested `backdrop-filter` from `.m-reader-topbar`, removed 4,500+ per-token `z-index` stacking contexts + `text-wrap: pretty`, and promoted fixed chrome onto dedicated GPU layers (`milah-mobile-shell-v10`). Canonical `Milah.app` (`PID 1654`, default profile) was launched in background with user authorization and confirmed syncing podcast timings live to Cloudflare D1 (`with_timings` 0 → 10+, `rev` 4211 → 4222+).
- `npx tsc -b` → exit 0
- `npm run test:mobile-sync` → ℹ tests 2, ℹ pass 2, ℹ fail 0
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline mobile_sync` → test result: ok. 4 passed; 0 failed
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

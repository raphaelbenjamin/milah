# Milah — Live Cross-Agent Handoff (Antigravity ↔ Codex)

## Antigravity · Hebrew offline glosses, RTL spacing, BiDi & collision fix

Packaged `7fc6103`. `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → Finished 1 bundle at canonical `Milah.app` (115.71 MiB). `codesign --verify --deep --strict --verbose=2 "$app"` → valid on disk, satisfies its Designated Requirement. 85/85 asset names, 41/41 podcast-covers and `index.html` embedded. Executable SHA-256 (`9eb3ac23...`) and timestamp (`2026-12-30T21:26:48.141Z`) recorded in `docs/milah/verified-builds.json`. Gracefully closed prior `Milah.app` (`PID 4528`) and reopened verified build (`PID 7762`) in background on default profile so auto-sync upgrades remote glosses (`DICT_GLOSS_VERSION = 3`).

Fixed Hebrew offline Wiktionary gloss quality and mobile/desktop under-word layout:
- `src-tauri/src/dict.rs`: expanded `is_meta_gloss()` (`to-infinitive of`, `bare infinitive`, `defective spelling`, `construct state`, `vav-consecutive`, `noun-from-verb`, etc.); promoted lemma entries ahead of meta-only surface entries in `find()` (fixing `לרוץ` → `רץ` / `to run`, `לחשוב` → `to think`, `לקחת` → `to take`, `לעשות` → `to do`); added closed-class Hebrew inflected preposition & unpointed homograph disambiguation (`hebrew_closed_class`: `אליהם` → `to them`, `אלה` → `these`, `אם` → `if`, `כי` → `because`, `לשם`, `ביום`, `נוכל`, `לשבוע`, etc.); added compound prefixes, ktiv male (`יי`→`י`, `וו`→`ו`), and pronominal suffix fallback in `variants("he")`.
- `src-tauri/src/mobile_sync.rs`: upgraded `short_dict_gloss_with_pos()` to strip nested `(...)` / `[...]`, split on `; : , — –`, trim verbose Wiktionary articles (`A height` → `height`), normalize sentence-case, cap inline gloss length, pass sentence `after` context (`lookup_ctx`), and bumped `DICT_GLOSS_VERSION = 3` for automatic re-push of un-preloaded lessons.
- `src/mobile/mobile.css`, `src/styles/reader.css`, `src/mobile/MobileReader.tsx`, `mobile-web/public/sw.js`: scoped `.m-reader-article[dir="rtl"]:not([data-annotated="true"]) .m-para` so RTL annotated lines keep full `--m-read-line-px` clearance; added `direction: ltr; unicode-bidi: isolate;` on `.m-word-gloss` and `.reader-inline-translation`; added post-layout horizontal gloss nudge + collision hiding (`resolveGlossCollisions`) and stale-pin self-healing (`resolveDisplayedPinGloss`, upgrading old bad dict pins automatically when upgraded dict or AI preload arrives).

Live Cloudflare deployment: `npm run mobile:build` → `✓ built in 136ms` (`index-_zYaph9c.js`, `index-L-wTmco5.css`). `wrangler deploy --config mobile-sync/wrangler.toml` → `https://milah-mobile.benjaminlevy00.workers.dev`, Version ID `e6424ca3-bb30-4c06-9c5b-832cb8ceb2ad` (`milah-mobile-shell-v14`).
- `npx tsc -b` → exit 0
- `npm run test:mobile-sync` → ℹ tests 2, ℹ pass 2, ℹ fail 0
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline -- hebrew_offline_lookup short_dict_gloss mobile_sync dict::tests::lookup_real_dictionaries dict::tests::romance_enclitics dict::tests::hebrew_year_context` → test result: ok. 9 passed; 0 failed
- `git diff --check` → exit 0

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

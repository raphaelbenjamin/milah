# Milah — Live Cross-Agent Handoff (Antigravity ↔ Codex)

## GitHub project page

Replaced the old gallery with eight WebP exports. Account and profile regions were excluded before encoding. Generated review captures remain local. English launchers live in scripts. No app or release change. The full earlier handoff remains in commit 5001e74 and prior build receipts remain in docs/milah/verified-builds.json.

Checks passed. `npm run session` reported `Verified production source baseline 78c56337453429c8014641a40522d3f91159aa74`. `node_modules/.bin/tsc -b`, `git diff --cached --check` and `git show HEAD:LICENSE | diff -B - LICENSE` exited 0. `bash -n` passed for all three launchers and mac-env.sh. `node --check` passed for capture-baseline.mjs, build-ios.mjs and milah-session.mjs. `tesseract <image> stdout --psm 11` passed identifying-text checks for 8/8 images. 12 local README targets verified.

## GitHub distribution · Milah 2.0.60
Source 78c5633. Renamed developer environment variables to MILAH_ and removed obsolete guides. Preserve profile exclusions, existing DB and backup formats, stable ID inputs, historical practice parsing, asset URLs, attribution and verification evidence. `node --test scripts/{milah-surfaces,mobile-sync,thumbnail-frame,reader-dictionary,reader-chunks,translation-cache,discover-feed}.test.mjs` → `ℹ tests 21`, `ℹ pass 21`, `ℹ fail 0`. `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline desktop_identity` → `2 passed; 0 failed`. Same command with `backup::tests` → `11 passed; 0 failed; 2 ignored`. `CARGO_NET_OFFLINE=true npm run sidecar` succeeded.
`CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → `Finished 1 bundle at:` canonical Milah.app (111.18 MiB). `codesign --verify --deep --strict --verbose=2` → `valid on disk`, `satisfies its Designated Requirement` for canonical and unpacked builds. Executables match via cmp. Two embedded assets verified, SHA and timestamp in verified-builds.json. Default profile quit gracefully (88409), reopened in background (26805). GitHub package milah-v2.0.60, ZIP SHA-256 ec98df331ef908ebb8a14a2004c9abe4dd7b442f1d4540c5f6d5ae484156e186. Ad hoc signed, no notarization.

## YouTube Library artwork
Wide YouTube shelf images use full width, matching bar detection and a soft backdrop. Display-only fallback retains the full image. `node --test scripts/thumbnail-frame.test.mjs scripts/milah-surfaces.test.mjs` → `ℹ tests 4`, `ℹ pass 4`, `ℹ fail 0`. `node_modules/.bin/tsc -b` and `git diff --cached --check` clean.
Packaged a99db6c with `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → `Finished 1 bundle at:` canonical Milah.app (111.18 MiB). `codesign --verify --deep --strict --verbose=2` → `valid on disk`, `satisfies its Designated Requirement`. 2/2 production assets verified. SHA and timestamp in verified-builds.json. Gracefully quit PID 86991, restored default profile in background. Native review pending.

## macOS search icon
NSWorkspace.shared.icon(forFile:) reproduced the extra white tile on both the canonical bundle and ~/Applications symlink. Verified full-bleed ICNS on temporary bundle via Swift NSWorkspace render. Other platforms and frontend unchanged. Milah closed before packaging.
Packaged 7de39e2 with `CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → `Finished 1 bundle at:` Milah.app (111.18 MiB). `codesign --verify --deep --strict --verbose=2` → `valid on disk`, `satisfies its Designated Requirement`. iconutil extracted 10 sizes, cmp passed, 4/4 production assets embedded. Both final NSWorkspace renders show no white surround. SHA and timestamp in verified-builds.json. Left closed.

## Glass book icon — 8a36870
Original wjtr.jpeg framed for desktop, existing Settings, onboarding and favicon references, plus opaque iOS assets. `iconutil -c iconset` extracted 10 representations. `sips -g hasAlpha` returned `hasAlpha: no` for 18/18 iOS PNGs. Canonical default-profile PID 79530 quit gracefully before packaging.
`CARGO_NET_OFFLINE=true npm run app:build -- --bundles app` → `Finished 1 bundle at:` canonical Milah.app (110.67 MiB) from 8a36870. `codesign --verify --deep --strict --verbose=2` → `valid on disk`, `satisfies its Designated Requirement`. 3/3 icon comparisons passed via cmp, 4/4 embedded asset names verified. SHA and timestamp in docs/milah/verified-builds.json. Reopened default profile in background (85113). Native visual review pending.

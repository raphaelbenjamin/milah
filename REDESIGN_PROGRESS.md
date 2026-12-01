# Mila — Liquid Glass & macOS-Native Redesign Progress

> Living architectural log so both **Google Antigravity** and **OpenAI Codex** sessions can resume cleanly from `AGENTS.md` + `DESIGN.md` + `HANDOFF.md` + `REDESIGN_PROGRESS.md` without re-researching decisions.

---

## 1. Overall Redesign Objective

Mila is a minimalist, macOS-native reimagining of Umbra — preserving **100% of existing functionality, databases, APIs, business logic, and user data** while elevating navigation, visual hierarchy, information density, typography, reading comfort, and native Liquid Glass craft to first-party macOS standards (inspired by Apple Books, Finder, Apple Music, Notes, Dictionary, and Linear's compact efficiency).

### Design Authority Hierarchy
1. User's explicitly approved design decisions and functional requirements.
2. Apple's official Human Interface Guidelines and supported native macOS APIs.
3. Mila's approved `DESIGN.md` and centralized design tokens (Phase 4).
4. Emil Kowalski's design engineering and fluid motion principles.
5. Impeccable and `minimalist-ui`.
6. Relevant desktop-applicable anti-slop rules from `design-taste-frontend` (no marketing website layouts, hero sections, or decorative shaders).

---

## 2. Current Phase & Status

* **Current phase** — Full-app Liquid Glass & Reading Room migration complete across shell, Library, Reader, Lookup, Vocabulary, Training, Progress, Playlists, Discover, Chat, Settings, and ImportSheet. Verified via build, JS/Rust tests, E2E workflow, 16-screen visual inspection, and packaged `Mila.app`.
* **Active branch** — `codex/mila-reading-room`. The preceding functional MVP remains at `85fac42` on `redesign/liquid-glass`.
* **Baseline Commit / Tag on `main`:** `ef5e60f` (`pre-redesign-baseline`)

### Phase Tracker
- [x] **Phase 0** — Baseline, Git preservation, screenshots, tests & benchmarks
- [x] **Phase 1** — Validate native `NSGlassEffectView` (`window-vibrancy`), `open-glass-ui`, `lucide-react`, Reduce Transparency bridge in packaged `Mila.app`
- [x] **Phase 2** — Comprehensive UX & design audit (`docs/mila/ux-audit.md`) + `pick-ui-library` control matrix
- [x] **Phase 3** — Three isolated live interactive Liquid Glass prototypes + picker harness (`?proto=1`) — **User Approved Immersive (Variant 3)**
- [x] **Cross-Agent Workflow** — Configured shared [`AGENTS.md`](AGENTS.md), [`DESIGN.md`](DESIGN.md), [`HANDOFF.md`](HANDOFF.md), and skill compatibility rules for Antigravity & Codex
- [x] **Phase 4** — Permanent [`DESIGN.md`](DESIGN.md), [`src/styles/tokens.css`](src/styles/tokens.css), `data-reduce-transparency` wiring, [`Icon.tsx`](src/components/Icon.tsx) (`lucide-react`), and [`Cover.tsx`](src/components/Cover.tsx)
- [x] **Phase 5 (Core Functional Priority)** — Immersive App Shell & [`ImmersiveDock.tsx`](src/components/ImmersiveDock.tsx), functional [`Library.tsx`](src/views/Library.tsx), functional [`Reader.tsx`](src/views/reader/Reader.tsx) + instant/deduplicated AI [`translationCache.ts`](src/views/reader/translationCache.ts) + [`WordPanel.tsx`](src/views/reader/WordPanel.tsx), 0 Impeccable static findings, verified E2E workflow + `Mila.app` build
- [x] **Phase 5 (Secondary Deep Polish)** — Unified `src/presentation/surfaces.css` + `WindowBar`/`SearchField`/`ToolButton` migration across `Vocabulary`, `Training`, `LightningCards`, `Progress`, `Discover`, `Playlists`, `Chat`, `Settings`, and `ImportSheet`; visually verified across 16 screens and packaged `Mila.app`
- [ ] **Phase 6** — Motion & interaction engineering (8-step Emil Kowalski sequence)
- [ ] **Phase 7** — Performance optimization & packaged `Mila.app` profiling
- [ ] **Phase 8** — Final visual refinement, Impeccable review & `break-ui` stress testing
- [ ] **Phase 9** — Permanently preserve design identity via `learn-taste` in `DESIGN.md` & final `REDESIGN_PROGRESS.md`

---

## 3. Installed Design Skills Inventory (Verified on Disk)

| Skill | Location | Verification & Role |
| :--- | :--- | :--- |
| `apple-design` (`dickwu/apple-design-skill`) | `.agents/skills/apple-design/` | Independent of `emil-apple-design`; 123 Apple HIG pages + `liquid-glass.md` + `cross-platform.md` + `code-audit.md` |
| `emil-apple-design` | `.agents/skills/emil-apple-design/` | Independent of `apple-design`; WWDC fluid interfaces, springs, velocity handoff, materials & typography |
| `emil-design-eng` | `.agents/skills/emil-design-eng/` | UI polish, `Before/After/Why` review table, easing/timing rules, `:active` scale, origin-aware popovers |
| `prototype` | `.agents/skills/prototype/` | Isolated 3-variant exploration + verbatim `PICKER.md` harness |
| `pick-ui-library` | `.agents/skills/pick-ui-library/` | Curated control-by-control library selection (`base-ui`, `Sonner`, `Virtuoso`, `motion`, etc.) |
| `remove-animations`, `find-animation-opportunities`, `improve-animations`, `animate`, `gestures`, `choreograph`, `review-animations`, `animation-performance` | `.agents/skills/*` | 8-step Phase 6 motion pipeline + Phase 7 performance profiling |
| `break-ui` | `.agents/skills/break-ui/` | Phase 8 edge-case & worst-case data stress testing |
| `learn-taste` | `.agents/skills/learn-taste/` | Phase 9 durable preference capture into `DESIGN.md` |
| `design-taste-frontend` | `.agents/skills/design-taste-frontend/` | Anti-slop audit rules (desktop-applicable checks only; marketing rules excluded) |
| `minimalist-ui` | `.agents/skills/minimalist-ui/` | Flat monochrome/hierarchy discipline & anti-SaaS clutter |
| `impeccable` (v4.12.1) | `.agent/skills/impeccable/` | Launcher (`scripts/impeccable context`), `.agent` hook verified active (`enabled`, no unexpected file edits), `reference/audit.md` + `reference/craft-floor.md` |

> **Antigravity vs. Codex Skill Compatibility:** All 23 skills in `.agents/skills/` are auto-discovered natively by both Antigravity and Codex (`codex-cli 0.172.0`). `impeccable` remains in `.agent/skills/impeccable/` (do not duplicate or symlink into `.agents/skills/`): Antigravity auto-loads it and fires `.agents/hooks.json`, whereas Codex reads `.agent/skills/impeccable/SKILL.md` explicitly by path and runs `.agent/skills/impeccable/scripts/impeccable detect src/ --json` manually.

---

## 4. Phase 0 Baseline Benchmarks & Test Results

* **Environment:** `macOS 27.0` (`BuildVersion 26A428`), Apple Silicon (`aarch64-apple-darwin`), Node + Vite `8.3.2`, Tauri `2.12`.
* **Production Frontend Build (`npm run build`):**
  * Elapsed: `8.912s` wall (`vite build` `446ms` after `tsc -b`)
  * CSS bundle (`dist/assets/index-*.css`): `258.18 kB` (`50.02 kB` gzip) across **15,460 lines** in 12 CSS files (`views.css`: 4,575 lines; `reader.css`: 2,482 lines; `app.css`: 1,569 lines; `mobile.css`: 1,332 lines; `discover.css`: 1,240 lines; `chat.css`: 1,152 lines; `onboarding.css`: 992 lines; `preview.css`: 645 lines; `tour.css`: 567 lines; `guide.css`: 506 lines; `news.css`: 286 lines; `training.css`: 114 lines).
  * Main JS bundle (`dist/assets/index-*.js`): `1,336.53 kB` (`431.04 kB` gzip), plus `pdf-Dnt8tLvX.js` (`430.94 kB`), `hls.light-NEOT8oxD.js` (`359.30 kB`), `pdf.worker.min.mjs` (`1,265.41 kB`), and `mock-*.js` (`50.08 kB`).
* **JS Unit Tests:**
  * `npm run test:reader-dictionary`: **2/2 passed** (`194ms`)
  * `node --test scripts/reader-chunks.test.mjs`: **5/5 passed** (`197ms`)
* **Rust Unit Tests (`cargo test --manifest-path src-tauri/Cargo.toml --lib --offline`):**
  * **155 passed; 0 failed; 38 ignored** in `6.40s` (after clearing stale `mila`/`tauri` build-script cache from `src-tauri/target/debug/build`).
* **Visual Baseline Captures:**
  * Original 11 baseline PNGs preserved in `docs/mila/screenshots/baseline/`.
  * Extended 16-screen baseline captured in `docs/mila/screenshots/baseline-extra/` (adding `vocab`, `discover`, `playlists`, `reader-dark`, `library-dark`).

---

## 5. Technical Decisions & Compatibility Notes

* **`macOSPrivateApi: true` (`src-tauri/tauri.conf.json`):** Enables `NSWindow` transparency (`transparent: true`), `WKWebView` transparent backing, and AppKit `windowEffects` / `NSVisualEffectView` / `NSGlassEffectView`. Incompatible with strict Mac App Store sandboxing, acceptable for Mila's independent GPL-3.0 desktop distribution.
* **`window-vibrancy` Issue #229 (`NSGlassEffectView` in packaged Tauri bundles):** Verified clean on macOS 27.0 (`BuildVersion 26A428`) in packaged `Mila.app` (`110.88 MiB`, `CFBundleIdentifier=com.raphaelbenjamin.mila`):
  * Installed `window-vibrancy = "0.8.1"` (`Apache-2.0 OR MIT`), `open-glass-ui@0.5.1` (`MIT`, zero runtime deps, WebKit-safe `-webkit-backdrop-filter`), `lucide-react@1.85.0` (`ISC`), and removed conflicting `windowEffects` from `src-tauri/tauri.conf.json`.
  * `MILA_GLASS_MODE=liquid` (2 launches): stayed alive (`status=ALIVE`), created disposable DB `/tmp/mila-disposable-phase1/lumen.db`, logged `[mila-glass] backend=liquid-glass reduce_transparency=false`, zero `DiagnosticReports` crash logs.
  * `MILA_GLASS_MODE=vibrancy`: stayed alive cleanly (`[mila-glass] backend=vibrancy-sidebar reduce_transparency=false`).
  * `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline`: **155 passed; 0 failed; 38 ignored**.
  * *Deferred to interactive desktop window check:* visual inspection of native `NSGlassEffectView` backdrop refraction against desktop wallpaper during drag/resize and manual toggle of macOS System Settings -> Reduce Transparency.
* **WebKit `prefers-reduced-transparency` Gap:** Solved via `macos_reduce_transparency()` (`NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceTransparency` via `objc2`) exposed on `app_info` (`glass_backend`, `reduce_transparency`) and `macos_accessibility_state` Tauri command.

---

## 6. Approved & Rejected Design Decisions

* **Approved:** **Immersive (Variant 3)** codified in [`DESIGN.md`](DESIGN.md) (full-bleed canvas, zero persistent sidebar, bottom frosted Liquid Glass dock, top-right clear utility capsule, top reading-progress hairline, `68ch` non-glass Reader canvas, trigger-anchored word popover); native `window-vibrancy` + `open-glass-ui` + `lucide-react` + Tauri 2 / React 19 / WKWebView; 100% functional parity with `docs/mila/parity_inventory.md`; sentence-case labels.
* **Rejected:** Standalone throwaway HTML mockups; moving the language switcher into a generic `FR | HE | ZH` top toggle bar; Tailwind migration without benefit; Chromium-only SVG `backdrop-filter: url(#...)` displacement filters; AI-slop glows, radial pastel blobs, duplicated titles inside artwork, and SaaS stat cards.

---

## 7. Next Actionable Task

Inspect the packaged Library, Reader and contextual lookup in both appearances. See [the native comparison](docs/mila/screenshots/reading-room/index.html) and [the handoff](HANDOFF.md) for reproduction and verification. User approval opens the next implementation phase.

### Phase 3 Live Prototype Harness Summary (`src/dev/prototypes/`)
* **Isolated Wiring (`src/dev/DevBootstrap.tsx`):** `?proto=1` (or `/prototypes/redesign`) lazily mounts `PrototypeHarness.tsx` without touching production `src/App.tsx` or production stylesheets.
* **Variant Switcher (`ProtoPicker.tsx`):** Bottom-center dark Liquid Glass pill (`data-position="top"` for Variant 3), keys `1–3` / `←` / `→` / `R` replay, instant zero-transition swap, `?v=1|2|3` URL persistence.
* **Three Divergent Directions Using Real Mila Data (`useProtoData.ts`):**
  1. **Editorial (`EditorialPrototype.tsx`):** Floating inset Liquid Glass source-list sidebar, asymmetric "Continue reading" spotlight, true-aspect bookshelf grid (`2:3`, `1:1`, `16:9`, no overlaid titles), `66ch` serif Reader + paper themes, origin-aware floating word popover, bottom-trailing audio pill.
  2. **Workbench (`WorkbenchPrototype.tsx`):** Dense edge-to-edge sidebar, `44px` Liquid Glass toolbar, pointer-draggable resizable split panes in both Library (sortable Finder table with `↑/↓/Enter` keyboard navigation + inspector) and Reader (reading canvas + docked Word Inspector + keyboard shortcut strip).
  3. **Immersive (`ImmersivePrototype.tsx`):** Zero sidebar, full-bleed gallery & prose canvas, top reading-progress hairline, bottom centered Liquid Glass dock, origin-aware floating dictionary popover.

### Phase 2 Audit Summary (`docs/mila/ux-audit.md`)
* **Impeccable Score:** `11 / 20` (`Acceptable`; 0 P0, 6 P1, 5 P2, 2 P3; `.agent/skills/impeccable/scripts/impeccable detect src/ --json` flagged 9 findings: 6 `gradient-text` warnings, 2 `side-tab` warnings, 1 `bounce-easing` advisory).
* **Key Architectural Directions Evaluated:** Apple HIG Split View / Liquid Glass layer separation, Emil Kowalski physical ease-out + trigger-anchored popovers + authentic cover aspect ratios (`2:3`, `1:1`, `16:9`), and `pick-ui-library` control matrix (`window-vibrancy`, `open-glass-ui`, `@base-ui/react`, `lucide-react`, `sonner`, `motion`).

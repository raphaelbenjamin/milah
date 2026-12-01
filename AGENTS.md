# Mila — Shared Agent Instructions (Antigravity & Codex)

Mila (`Mila.app`, executable `mila`, bundle ID `com.raphaelbenjamin.mila`) is an independent macOS desktop language-learning application derived from Umbra/Lumen. Both **Google Antigravity** and **OpenAI Codex** work sequentially on this same repository at `/Users/benjaminlevy/Documents/Mila`.

---

## 1. Hard Isolation Rules (Always Enforce)

- **NEVER** read, open, edit, quit, replace, reset, or migrate any **Umbra** or **Lumen** checkout, `/Applications/Umbra.app`, `~/Library/Application Support/com.raphaelbenjamin.umbra`, `com.raphaelbenjamin.lumenhebrew`, `app.lumen.reader`, `~/Documents/Umbra`, or `~/Documents/Lumen`.
- **NEVER** push to `upstream` (`raphaelbenjamin/umbra`) or touch unrelated projects (`Sungold`).
- **NEVER** enable an auto-updater (`canUpdate = false`) or publish a release without explicit user approval.
- **Test Data Only:** Use synthetic data (`npm run sample-data` / `scripts/create-sample-data.mjs`) and disposable directories (`MILA_DATA_DIR=/tmp/mila-disposable`).

---

## 2. Permanent Cross-Agent Rules (1–10)

1. **Read shared project docs first:** Before substantial work, read `AGENTS.md`, [`DESIGN.md`](DESIGN.md), [`HANDOFF.md`](HANDOFF.md), and [`REDESIGN_PROGRESS.md`](REDESIGN_PROGRESS.md).
2. **Inspect Git state first:** Run `git status`, `git log -n 5 --oneline`, and review uncommitted changes before editing.
3. **Preserve the previous agent's work:** Treat prior verified edits and doc logs as the starting point.
4. **Never destructively reset or overwrite existing changes:** Never run `git reset --hard`, `git checkout --`, or `git clean -fd` without explicit user permission.
5. **Update `HANDOFF.md` incrementally:** Update [`HANDOFF.md`](HANDOFF.md) after every verified sub-step during substantial tasks, not only at session end — either agent may hit its usage limit mid-task.
6. **Create meaningful Git checkpoints:** Commit verified implementation milestones cleanly (see Git hygiene below).
7. **Record actual build and test results:** Log exact commands, counts, and pass/fail outputs verbatim in [`HANDOFF.md`](HANDOFF.md).
8. **Preserve functionality, user data, and approved design decisions:** Keep 100% of handlers, shortcuts, Tauri commands, and language edge cases in [`docs/mila/parity_inventory.md`](docs/mila/parity_inventory.md) and adhere to [`DESIGN.md`](DESIGN.md).
9. **Do not repeat completed work:** Check [`REDESIGN_PROGRESS.md`](REDESIGN_PROGRESS.md), [`HANDOFF.md`](HANDOFF.md), and [`docs/mila/ux-audit.md`](docs/mila/ux-audit.md) before re-auditing or re-researching.
10. **Isolate concurrent edits with Git worktrees:** If Antigravity and Codex ever edit simultaneously, use `git worktree add` rather than editing one working tree concurrently.

- **Git Hygiene:** Keep local agent directories untracked and **NEVER** stage or commit `.agent/`, `.agents/`, or `skills-lock.json`.

---

## 3. Architecture & Coding Conventions

The active production presentation lives on `codex/mila-reading-room` under `src/presentation/`. The functional MVP is preserved at `85fac42` on `redesign/liquid-glass`. The current review covers the shell, Library, Reader and contextual lookup. Wait for the user’s visual approval before reconstructing secondary screens.

- **Stack:** Tauri `2.12` + Rust + React `19.3` + TypeScript `5.9` + Vite `8.3` + `motion` `14` + `zustand` `5` + `window-vibrancy` `0.8.1` + `open-glass-ui` `0.5.1` + `lucide-react` `1.85.0`.
- **Styling:** Plain modular CSS (no Tailwind migration). Semantic tokens go in `src/styles/tokens.css` (Phase 4+) and shared primitives live in `src/components/{Icon,Cover,ui}.tsx`.
- **Language Edge Cases:** Preserve French elision/conjugations, Hebrew RTL (`dir="rtl"`) + niqqud (`line-height >= 1.8`), and Chinese pinyin/chunking (`src/lib/{tokenize,reading,playlists}.ts`).
- **Prototype Harness:** Keep `src/dev/prototypes/` (`?proto=1`) isolated until Phase 9 cleanup.

---

## 4. Design Constraints (Summary — See `DESIGN.md`)

- **Approved Direction:** **Immersive (Variant 3)** — full-bleed content-first canvas, zero persistent sidebar, bottom-centered floating Liquid Glass dock, top-right floating utility capsule, top reading-progress hairline, `68ch` centered Reader prose, trigger-anchored dictionary popover.
- **Liquid Glass Discipline:** Apply glass strictly on floating navigation, toolbars, popovers, and audio controls — never behind reading prose, artwork, or list/form rows. Wire Rust `macos_reduce_transparency()` onto `<html data-reduce-transparency>`.
- **Traffic-Light Safe Zone:** Keep `(20, 24)` (`78×52px` top-leading) clear at `1440×900` and `980×640`.
- **Non-Negotiables:** Keep the Language dropdown picker (never an `FR | HE | ZH` pill bar), authentic cover ratios (`2:3`, `1:1`, `16:9` with no overlaid `.book-jacket-title`), sentence case, distinct Lucide icons (`1.5px` stroke), zero AI-slop (`gradient-text`, `bounce-easing`, `side-tab` stripes, `.glow-surface`, card-in-card nesting, `LingqCard` promos).
- **Deterministic Checks:** Run [`docs/design-rules.md`](docs/design-rules.md) before finalizing UI passes.

---

## 5. Build, Test & Visual Verification Commands

- **Dev server (`?proto=1` for prototypes):** `npm run dev` (`http://localhost:1429`)
- **Typecheck + build:** `npm run build` (`tsc -b && vite build`)
- **JS unit tests:** `npm run test:reader-dictionary` and `node --test scripts/reader-chunks.test.mjs`
- **Rust unit tests:** `PATH="$HOME/.cargo/bin:$PATH" cargo test --manifest-path src-tauri/Cargo.toml --lib --offline`
- **Synthetic DB & visuals:** `npm run sample-data`, `npm run visuals` (`docs/mila/screenshots/latest/compare.html`), `node scripts/capture-prototypes.mjs`
- **Impeccable static scan:** `.agent/skills/impeccable/scripts/impeccable detect src/ --json`
- **Native WKWebView debug (`tauri dev`):** `curl -s localhost:1428/__remote/run --data '...'` ([`scripts/vite-remote.ts`](scripts/vite-remote.ts))
- **Shell note:** Codex Desktop supplies `rg` in its PATH. In shells without it, use `grep -rn`.

---

## 6. Installed Design Skills & Antigravity vs. Codex Compatibility

Do **NOT** duplicate or symlink `.agent/skills/impeccable/` into `.agents/skills/` (that causes skill collisions in Antigravity and risks breaking `.agents/hooks.json` paths).

- **Shared Auto-Discovered Skills (`.agents/skills/` — 23 skills, auto-discovered by both Antigravity and Codex):**
  - *Core Design & Apple HIG:* `apple-design` (`dickwu/apple-design-skill`), `emil-apple-design` (separate from `apple-design`), `emil-design-eng`, `pick-ui-library`, `prototype`, `break-ui`, `learn-taste`, `ask-emil`, `ask-sonner`
  - *Motion Pipeline (Phase 6/7):* `remove-animations`, `find-animation-opportunities`, `improve-animations`, `animate`, `gestures`, `choreograph`, `review-animations`, `animation-performance`, `animation-vocabulary`
  - *Anti-Slop (desktop checks only; ignore web-marketing/shader rules):* `design-taste-frontend`, `minimalist-ui`
  - *Installed Auxiliary (not primary for macOS webview):* `animate-expo`, `mobile-native`, `write-swift`
- **Impeccable (`.agent/skills/impeccable/` v4.12.1) — Agent Differences:**
  - **Antigravity:** Auto-discovers `.agent/skills/impeccable/SKILL.md` and executes post-edit/stop hooks in `.agents/hooks.json` (`wiring .agent: wired`).
  - **Codex (`codex-cli 0.172.0`):** Auto-discovers root `AGENTS.md` and `.agents/skills/*/SKILL.md`, but **does NOT auto-discover `.agent/skills/`** and **does NOT execute `.agents/hooks.json` tool-matcher hooks**. In Codex, read `.agent/skills/impeccable/SKILL.md` (`reference/audit.md`, `reference/craft-floor.md`) explicitly by path and run `.agent/skills/impeccable/scripts/impeccable detect src/ --json` manually after UI edits.
- **WKWebView Browser Tooling Note:** Tauri `WKWebView` exposes no CDP; both agents use headless Chromium CDP scripts (`npm run visuals`, `scripts/capture-prototypes.mjs`) for automated pixel inspection and packaged `Mila.app` + user review for native window glass verification.

---

## 7. Shared Reference Map

- [`DESIGN.md`](DESIGN.md) — Approved Immersive direction, design tokens, material rules, and taste log
- [`HANDOFF.md`](HANDOFF.md) — Live session state, modified files, verified tests, and next actionable step
- [`REDESIGN_PROGRESS.md`](REDESIGN_PROGRESS.md) — Phase 0–9 tracker, baseline metrics, and skill inventory
- [`docs/design-rules.md`](docs/design-rules.md) — Deterministic De-sloppify checks and calibration log
- [`docs/mila/parity_inventory.md`](docs/mila/parity_inventory.md) — Non-negotiable handlers, shortcuts, and Tauri commands
- [`docs/mila/ux-audit.md`](docs/mila/ux-audit.md) — Phase 2 audit (11/20 baseline) and control decision matrix
- [`docs/mila/HANDOFF.md`](docs/mila/HANDOFF.md) — Archived Milestone 1 identity/isolation setup record
- [`docs/upstream-lumen-notes.md`](docs/upstream-lumen-notes.md) — Archived backend notes (targeted search only)

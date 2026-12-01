# Mila — Agent Context & Design Workflow

Mila is an independent macOS desktop application (Tauri 2.12 + Rust + React 19 + TypeScript 5.9 + Vite 8 + `motion` 14 + `zustand` 5) for daily language learning through reading, listening, and vocabulary building.

---

## 1. Hard Isolation Rules (Always Enforce)

- **Identity:** `Mila` (`Mila.app`, executable `mila`, bundle ID `com.raphaelbenjamin.mila`).
- **NEVER** read, open, edit, quit, replace, reset, or migrate any existing **Umbra** or **Lumen** checkout, `/Applications/Umbra.app`, `~/Library/Application Support/com.raphaelbenjamin.umbra`, `com.raphaelbenjamin.lumenhebrew`, `app.lumen.reader`, `~/Documents/Umbra`, or `~/Documents/Lumen`.
- **NEVER** push to `upstream` (`raphaelbenjamin/umbra`) or touch unrelated projects (`Sungold`).
- **NEVER** enable an auto-updater (`canUpdate = false`) or publish a release without explicit user approval.
- **Test Data:** Use **ONLY** synthetic sample data (`npm run sample-data` / `scripts/create-sample-data.mjs`) and disposable directories (e.g., `MILA_DATA_DIR=/tmp/mila-disposable`).

---

## 2. Visual North Star & Feature Parity

- **Visual References:** Readwise Reader (calm reading surface), Linear (compact desktop nav, hairline borders), shadcn/ui (crisp control anatomy).
- **Work on the Current Live UI:** Refine Mila's actual screens directly — never generate throwaway mockup directions or replace the existing design.
- **Non-Negotiable Feature Parity:** Every handler, shortcut, language edge case (French, Hebrew RTL + niqqud, Chinese pinyin/chunking), and Tauri command listed in [`docs/mila/parity_inventory.md`](docs/mila/parity_inventory.md) must remain intact.
- **Active Roadmap:** See [`docs/mila/HANDOFF.md`](docs/mila/HANDOFF.md).

---

## 3. Core Commands

- **Browser preview (dev studio enabled):** `npm run dev` → `http://localhost:1429`
- **Generate synthetic multilingual sample DB:** `npm run sample-data`
- **Capture visual diff screenshots + `compare.html`:** `npm run visuals` (captures to `docs/mila/screenshots/latest/`)
- **Typecheck + production build:** `npm run build` (`tsc -b && vite build`)
- **JS tests:** `npm run test:reader-dictionary` and `node --test scripts/reader-chunks.test.mjs`
- **Rust tests:** `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline`
- **Live native WKWebView inspection (while `tauri dev` runs):** `curl -s localhost:1428/__remote/run --data '...'` (see [`scripts/vite-remote.ts`](scripts/vite-remote.ts))

---

## 4. Direct UI Iteration Workflow (`Check → Calibrate → Converge`)

Before editing any screen, **inspect the real code and current screenshot first**.

1. **Check (De-sloppify):** Audit the live screen against deterministic checks in [`docs/design-rules.md`](docs/design-rules.md) — single primary CTA, no duplicate toolbars, traffic-light clearance (`1440×900` & `980×640`), hairline borders, RTL/multi-script safety, contrast, keyboard/tooltip parity, and fast purposeful motion.
2. **Calibrate:** Iterate live in `http://localhost:1429` or `tauri dev` using the dev-only **Mila Design Studio** (`⌥⇧A` Visual Annotator to export exact React-tree/selector feedback, `⌥⇧D` Live Token Dials to tune CSS variables and copy CSS diffs). Log every lasting visual preference in [`docs/design-rules.md`](docs/design-rules.md).
3. **Converge & Verify:** Apply refinements cleanly in shared tokens ([`src/styles/app.css`](src/styles/app.css), [`src/styles/reader.css`](src/styles/reader.css)) and primitives ([`src/components/ui.tsx`](src/components/ui.tsx)). Run `npm run build`, JS/Rust tests, and `npm run visuals`, then inspect `compare.html` against [`docs/mila/screenshots/baseline/`](docs/mila/screenshots/baseline/).

---

## 5. Deep Technical Reference (Read On Demand)

- [`docs/design-rules.md`](docs/design-rules.md) — Deterministic De-sloppify rules & calibrated taste log
- [`docs/mila/HANDOFF.md`](docs/mila/HANDOFF.md) — Milestone plan & setup status
- [`docs/mila/parity_inventory.md`](docs/mila/parity_inventory.md) — Screen-by-screen handlers, shortcuts, and Tauri commands
- [`docs/upstream-lumen-notes.md`](docs/upstream-lumen-notes.md) — Archived 178 KB upstream Lumen notes — read targeted sections only when modifying backend subsystems

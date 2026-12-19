# Milah Design Rules & Calibration Log

This document encodes **Part A (deterministic De-sloppify checks)** and **Part B (calibrated taste rules)** so every visual pass stays cohesive without repeating the same visual feedback.

---

## Part A — Deterministic De-sloppify Checks

Run these checks before handing off any UI milestone or view:

### 1. Chrome & CTA Diet
- **Single clear primary CTA:** At most 1 primary filled CTA per screen header or toolbar; secondary actions use ghost/outline or icon buttons.
- **No duplicate toolbars:** Reader must have a **single coherent top toolbar** — never duplicate overflow controls across two stacked header bars.
- **Cut decorative copy:** Remove filler subtitles, redundant stat badges, and explanatory helper banners when the UI itself is self-evident.

### 2. macOS Native Desktop Ergonomics
- **Traffic-light safe zone:** Keep interactive controls and language switchers clear of macOS traffic lights at `(20, 24)` (`78×52px` top-leading zone, `52px` drag-bar height) across both `1440×900` and `980×640` on the Immersive shell.
- **Hairlines over heavy shadows:** Separate persistent panes (`main`, `word-panel`, cards) with crisp `1px` hairline borders (`var(--hairline)`). Reserve elevation shadows and Liquid Glass strictly for floating layers (`ImmersiveDock`, top capsules, `WordFloat`, `Menu`, `Sheet`, `Toasts`) with at most **1 `backdrop-filter` layer per pixel** — never behind prose, artwork, badges, sticky list headers, tables, or forms, and never nested inside another blurred container.
- **Linear-grade density:** Compact vertical rhythm in navigation (`28–32px` row height) and consistent control heights (`28px` / `32px` / `36px`) across all views.

### 3. Typography & Hierarchy
- **Font roles:** Use the system UI font for reconstructed chrome, shelf captions and chapter headings. Honor the selected reading font for prose.
- **Tabular figures:** Apply `font-variant-numeric: tabular-nums` to all word counts, streaks, timers, percentages, and pagination counters so numbers never jitter.
- **Scannable hierarchy:** Every card or row has a clear primary title, concise muted metadata line, and aligned trailing state.

### 4. Multi-Script & RTL Safety
- **Hebrew RTL (`dir="rtl"`):** Verify mirrored alignment, page-turn controls, selection bands, and mixed Hebrew + Latin + numeric runs never clip or invert punctuation awkwardly.
- **Chinese study mode:** Verify inline pinyin and gloss spacing stay aligned across line wraps without colliding with adjacent tokens or status underlines.
- **Cover aspect ratios:** The approved Library baseline places original artwork (`object-fit: contain`) inside uniform `3:4` frames with editorial icon/waveform fallbacks and **zero overlaid titles** across desktop and iOS. Check for cropping or distortion and verify caption alignment.

### 5. Theme & Paper Contrast
- **WCAG AA legibility:** Verify text, muted/tertiary labels (`>= 4.6:1`), borders, and word-status highlights (`s0`, `s1`, `s2`, `s3`, `phrase`, `sel`, dimmed read-along) remain `>= 4.5:1` across all **4 calibrated palettes (`Auto`, `Light`, `Paper`, `Dark`)** on both desktop and iOS.

### 6. Motion, Glass & Accessibility
- **Purposeful speed:** Standard UI transitions `<= 220ms` (`--ease-out: cubic-bezier(0.22, 1, 0.36, 1)`); compositor-only (`transform`, `opacity`, `color` — `scaleX` for progress bars, no `width`/`height`/`box-shadow`/`filter: blur()` tweens). Shared springs: `SPRING_PILL` `{500, 38}`, `SPRING_LANTERN` `{760, 50, 0.5}` (transform-only), `SPRING_SHEET` `{460, 38}`.
- **Reduced motion & transparency:** Wrap root in `<MotionConfig reducedMotion="user">`, guard `layoutId` pills, `CountUp`, and infinite `@keyframes` under `prefers-reduced-motion: reduce`, and keep `[data-reduce-transparency="1"]` / `@media (prefers-reduced-transparency: reduce)` overriding `--glass-*` tokens to solid opaque surfaces.
- **Keyboard, focus & tooltips:** Every icon-only button requires a labeled tooltip (`title`) and `aria-label`. Keep one visible `:focus-visible` ring (`2px solid var(--accent); outline-offset: 2px`), full Tab trap + focus return in dialogs/sheets (`Sheet`, `MobileSheet`, `MoreSheet`, `.chat-float`, `WordFloat`), and every keyboard shortcut in [`milah/parity_inventory.md`](milah/parity_inventory.md) active.

---

## Part B — Calibrated Taste Rules (Living Log)

Append every lasting visual preference discovered during **Design Studio (`⌥⇧A` / `⌥⇧D`)** calibration sessions here so future agents inherit it automatically.

| Date | Surface | Rule | Rationale |
| :--- | :--- | :--- | :--- |
| 2026-12-01 | Global Shell | Favor flat crisp surfaces with 1px borders and clean typography over glowing halos and ambient light veils. | Matches Readwise Reader + Linear + shadcn/ui direction in `HANDOFF.md`. |
| 2026-12-01 | Library | Preserve distinct cover aspect ratios, book grouping, and language switcher clearance from macOS traffic lights. | Prevents cover distortion and titlebar collisions at `980×640` and `1440×900`. |
| 2026-12-01 | Reader | Keep the reading surface dominant with one unified top toolbar and a collapsible right-hand Dictionary/AI/Chat panel. | Eliminates Reader chrome clutter and duplicate overflow headers. |
| 2026-12-19 | System Reconciliation | Reconciled rules to Immersive Variant 3 shell (zero persistent sidebar), uniform `3:4` Library baseline with zero cover overlays, 4 calibrated themes (`Auto`, `Light`, `Paper`, `Dark`), strict 1-blur Liquid Glass rule, and global `<MotionConfig reducedMotion="user">`. | Aligns documentation with shipped architecture and WCAG/performance audit findings. |

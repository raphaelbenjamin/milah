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
- **Traffic-light safe zone:** Keep interactive controls and language switchers clear of macOS traffic lights at `(20, 24)` across both `1440×900` and `980×640` (both when the sidebar is expanded and collapsed).
- **Hairlines over heavy shadows:** Separate persistent panes (`sidebar`, `main`, `word-panel`, cards) with crisp `1px` hairline borders (`var(--border)`). Reserve elevation shadows (`--shadow-m`, `--shadow-l`) strictly for floating layers (`WordFloat`, `Menu`, `Sheet`, `Toasts`).
- **Linear-grade density:** Compact vertical rhythm in navigation (`28–32px` row height) and consistent control heights (`28px` / `32px` / `36px`) across all views.

### 3. Typography & Hierarchy
- **Font roles:** Use the system UI font for reconstructed chrome, shelf captions and chapter headings. Honor the selected reading font for prose.
- **Tabular figures:** Apply `font-variant-numeric: tabular-nums` to all word counts, streaks, timers, percentages, and pagination counters so numbers never jitter.
- **Scannable hierarchy:** Every card or row has a clear primary title, concise muted metadata line, and aligned trailing state.

### 4. Multi-Script & RTL Safety
- **Hebrew RTL (`dir="rtl"`):** Verify mirrored alignment, page-turn controls, selection bands, and mixed Hebrew + Latin + numeric runs never clip or invert punctuation awkwardly.
- **Chinese study mode:** Verify inline pinyin and gloss spacing stay aligned across line wraps without colliding with adjacent tokens or status underlines.
- **Cover aspect ratios:** The current Library contains original artwork inside uniform 3:4 frames. Check for cropping or distortion and verify the waveform fallback. Other surfaces can use media-specific outer proportions.

### 5. Theme & Paper Contrast
- **WCAG AA legibility:** Verify text, muted labels, borders, and word-status highlights (`s0`, `s1`, `s2`, `s3`, `phrase`, `sel`) remain clearly legible in both app `light` and `dark` themes, and across all 6 Reader paper themes (`auto`, `paper`, `sepia`, `dusk`, `night`, `ink`).

### 6. Motion & Accessibility
- **Purposeful speed:** Standard UI transitions ≤ `220ms` (`--ease-out`); springs stay crisp with minimal overshoot (`stiffness: 420–500`, `damping: 32–38`).
- **Reduced motion:** Respect `prefers-reduced-motion: reduce` for transitions and animations.
- **Keyboard & tooltips:** Every icon-only button requires a labeled tooltip (`title`) and `aria-label`. Visible `:focus-visible` rings must remain clear on all interactive controls, and every keyboard shortcut in [`milah/parity_inventory.md`](milah/parity_inventory.md) must remain active.

---

## Part B — Calibrated Taste Rules (Living Log)

Append every lasting visual preference discovered during **Design Studio (`⌥⇧A` / `⌥⇧D`)** calibration sessions here so future agents inherit it automatically.

| Date | Surface | Rule | Rationale |
| :--- | :--- | :--- | :--- |
| 2026-12-01 | Global Shell | Favor flat crisp surfaces with 1px borders and clean typography over Lumen's glowing halos and ambient light veils. | Matches Readwise Reader + Linear + shadcn/ui direction in `HANDOFF.md`. |
| 2026-12-01 | Library | Preserve distinct cover aspect ratios, book grouping, and language switcher clearance from macOS traffic lights. | Prevents cover distortion and titlebar collisions at `980×640` and `1440×900`. |
| 2026-12-01 | Reader | Keep the reading surface dominant with one unified top toolbar and a collapsible right-hand Dictionary/AI/Chat panel. | Eliminates Reader chrome clutter and duplicate overflow headers. |

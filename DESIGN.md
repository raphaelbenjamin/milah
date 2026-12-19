# Milah Design System — Approved Immersive Liquid Glass Identity

The user approved the Immersive navigation architecture and asked to extend the dock’s design language across Milah. The shell, Library, Reader and lookup under `src/presentation/` form the production reference. See [UI_MIGRATION.md](UI_MIGRATION.md) for per-surface evidence.

## Current design register · 2 December 2026

This register takes precedence over historical prototype dimensions below. Approval applies at the scope stated.

| Status | Surface | Decision and reference |
| --- | --- | --- |
| Approved architecture | Shell | Full-bleed canvas, streamlined floating bottom dock (`Library`, `Reader`, `Vocabulary`, `Training`, `⋯` [Playlists, Discover, Chat], dropdown language picker, appearance, `+ Import`), persistent top-right `Progress` & `Settings` icons (left of Search when present), and clear traffic-light area. Glass belongs on functional controls. Content and prose stay opaque. |
| User-designated starting baseline | Library | The supplied dark Spanish Library has the heading and compact resume card above a full-width glass filter toolbar, uniform 3:4 containers, contained original artwork, waveform fallbacks and aligned captions. Preserve these while iterating. Compare the [canonical capture](docs/milah/screenshots/verified-baseline/finder-library.jpg) and [independent rebuild](docs/milah/screenshots/verified-baseline/rebuilt-library.jpg). |
| Implemented, pending review | Reader and inspector | Cool-blue New (`#3654a8` light / `#33509e` paper / `#a5b9e0` dark), warm-amber Learning (`#8f570d` / `#8a520c` / `#dfc099`), violet AI translation (`#6b4fa8` / `#664b9e` / `#b9a7ff`), green Known (`#246f40` / `#246f40` / `#63b67a`, zero Reader underline), unified Liquid Glass inspector navigation (`Word · Timeline · Chat`), Timeline length pill, Liquid Glass Chat composer (`9f6d64e`), text-only top-bar page pill & non-overlapping audio/video bottom lane (`46c6598`), and in-text AI Tutor Harness (all-language preloaded Word Tutor Snippets + on-demand Sentence Tutor with in-place spotlight; legacy Chunk Mode removed, `bf63f84`). |
| Implemented, pending review | Import dialog | Unified intake (drop/browse well → `or` → paste text/URL → pill-shaped `Audio & video` / `Podcast` source chips + primary `Import` pill) packaged in canonical `Milah.app` (`9f6d64e`). |
| Implemented, pending review | Library search | A query presents compact results with chapter links next to the thumbnail. Clearing search returns to the original gallery. [Native search comparison](docs/milah/screenshots/library-search/after.jpg). |
| Experimental | Library | The light French proposal moved Library to the title strip and introduced a featured book, recently opened column and mixed-ratio gallery. Preserved at ccf3a7f on codex/library-reconstruction-paused. It has no production approval. |
| Unfinished | Training, Vocabulary, Progress, Playlists, Discover, Import, Chat, Settings and other views | Existing functionality and earlier migration evidence remain. Follow the page order and acceptance workflow in UI_MIGRATION.md. |

## Current production slice

| Surface | Presentation and behavior |
| --- | --- |
| Window and navigation | The window keeps the system traffic lights. A compact title bar holds Library search. The floating bottom dock labels the active destination and gives each other destination an accessible name. On desktop, scrolling views stop above the dock. The Reader reserves its own space for page and media controls. Portaled menus use the space above the dock when their anchors are in the content. |
| Library | Follow the current design register above. |
| Reader | Center the prose on an opaque reading surface. Use system type for the chapter heading and controls, and the reader’s chosen typeface for the text. Reading tools group secondary commands. Paged text gets a page indicator. Media lessons retain their player. |
| Lookup | Open at the selected word. Put the contextual translation first, retain the status control, and disclose dictionary and editing tools. Readers can explicitly pin the inspector. |
| Control materials | The macOS window material comes from the Rust bridge. React renders the dock and contextual controls in WKWebView. Use semantic buttons and search inputs with focus rings, HTML selects for filtering and sorting, grouped pressed buttons for density, and the existing accessible menu and sheet mechanisms. Keep reading text and form rows opaque. |
| Appearance | Use the system UI font, warm white or charcoal paper, and one subdued selection color. Shared variables and component styles for this slice live in `src/presentation/`. Existing paper and writing-system preferences take precedence within prose. |
| Secondary surfaces | Use the shared search field, toolbar controls and segmented controls across routes. Keep tables, forms and list rows opaque. Settings uses a compact category list and grouped rows, with a direct switch between panes. |
| App identity | Use the approved Glass Sunrise Horizon artwork in the macOS bundle, About and onboarding. The original is `design/icon-source.png`. Generate platform exports from the centered, transparent macOS-style crop in `design/icon-1024.png` with `node scripts/design.mjs`. |

The sections below preserve the original Immersive architecture and prototype specifications. The table above describes the newer production composition.

---

## 1. Design Authority Hierarchy

When rules conflict, resolve in strict order:
1. User's explicitly approved design decisions and functional parity requirements.
2. Apple official Human Interface Guidelines & supported native macOS APIs (`apple-design`).
3. This `DESIGN.md` and centralized tokens (`src/styles/tokens.css`).
4. Emil Kowalski's design engineering & fluid motion principles (`emil-apple-design`, `emil-design-eng`).
5. Impeccable (`reference/audit.md`, `reference/craft-floor.md`) and `minimalist-ui`.
6. Desktop-applicable anti-slop rules from `design-taste-frontend` (excluding landing-page heroes, marketing typography, and decorative shaders).

---

## 2. Approved Direction: Immersive (Content-First macOS)

- **Canvas Architecture:** Full-bleed viewport canvas with **zero persistent sidebar**. Reading prose, library artwork, and study views own the window edge-to-edge (`1440×900` and compact `980×640`).
- **Traffic-Light Safe Zone:** `src-tauri/tauri.conf.json` sets `titleBarStyle: "Overlay"`, `transparent: true`, `trafficLightPosition: { x: 20, y: 24 }`. Keep the top-leading `78×52px` clear of all interactive controls in both Light and Dark modes and at `980×640`.
- **Bottom-Centered Floating Liquid Glass Dock:**
  - Floating capsule (`material="frosted"`, `bottom: 18px`, centered `left: 50%`, `max-width: calc(100vw - 24px)`).
  - Houses primary views (`Library`, `Reader`, `Vocabulary`, `Training`, `Progress`), plus clean secondary/utility access for full parity (`Playlists`, `Discover`, `Chat`, `Settings` — overflow/popover menu so no route is dropped), hairline vertical divider (`1px × 18px`), contextual Reader audio toggle, **Language dropdown picker** (`<Menu>` — never `FR | HE | ZH` pill toggles), appearance toggle, and a single primary `+ Import` action.
- **Top-Right Floating Contextual Capsule:**
  - `material="clear"`, `position: fixed`, `top: 12px`, `right: 16px`, `padding: 4px 8px`, `border-radius: 999px`.
  - Collection views: compact Search field (`176px`). Reader view: page navigation + `Aa` Display popover (including chunk/translation/study parity controls).
- **Reader Canvas (`68ch`):**
  - Top full-bleed `2px` reading-progress hairline (`var(--accent)` over `var(--hairline)`).
  - Non-glass, pure paper-tinted surface (`max-width: 68ch`, generous bottom dock clearance `padding: 76px 28px 110px`).
  - **Word Lookup:** Trigger-anchored floating Liquid Glass popover (`transform-origin` flipped automatically on viewport collision) plus full dictionary/AI/notes/status parity (`0`–`5`, lemma, IPA/pinyin, edit).

---

## 3. Liquid Glass Material & WebKit Contract

- **Native Window (`window-vibrancy 0.8.1`):** `NSGlassEffectViewStyle::Regular` with automatic fallback to `NSVisualEffectMaterial::Sidebar` (`MILAH_GLASS_MODE=liquid|vibrancy|off` override). Conflicting `tauri.conf.json` `windowEffects` removed.
- **WebKit Components (`open-glass-ui 0.5.1`):** `<GlassSystemProvider renderer="css" motion={reduceTransparency ? "off" : "system"} theme={{ appearance, theme: { preset: "cobalt", contrast: "standard", glass: "clear" } }}>` — WebKit-safe `-webkit-backdrop-filter` only; **zero** Chromium-only SVG `backdrop-filter: url(#...)`.
- **Strict Layer Separation & 1-Blur Rule:** Liquid Glass belongs **strictly** on floating chrome — max **1 `backdrop-filter` layer per pixel** (`.glass-bar`: `blur(20px) saturate(165%)` for dock, capsules, filter toolbar, bottom lane, page pill; `.glass-popover`: `blur(24px) saturate(170%)` for menus, `Aa` popover, `WordFloat`, queue card, toasts; `.glass-sheet`: `blur(28px) saturate(175%)` for `Sheet`, `MobileSheet`, `.chat-float`). Inner controls inside glass sheets (`.composer`, sheet `.search`) stay flat translucent tints with **zero nested blur**. Reading text, covers/artwork, artwork badges, sticky list headers, vocabulary tables, settings forms, training cards, and empty-state icons stay crisp and opaque.
- **Reduce Transparency Accessibility:** `WKWebView` ignores CSS `@media (prefers-reduced-transparency: reduce)`. Production startup maps `appInfo.reduce_transparency` (`macos_accessibility_state` / `NSWorkspace`) onto `<html data-reduce-transparency="1|0">`. One centralized override (covering both `[data-reduce-transparency="1"]` and `@media (prefers-reduced-transparency: reduce)` on iOS) sets `--glass-bg` / `--glass-bg-strong` to `--surface` and `--glass-blur-sm/md/lg` to `none` across all floating chrome (including `.m-modal-sheet`).
- **Verified `open-glass-ui` Constraints:**
  - `<GlassSystemProvider>` injects an unstyled inner `<div>`: explicitly set `width: 100%; height: 100%` on its direct child wrapper in root layout CSS.
  - Never pass inline `borderBottom`/`borderBottomColor` style props to `<Glass>` (conflicts with internal `borderColor`); apply structural borders via CSS classes.
  - `GlassMotionPreference` accepts `"system" | "on" | "off"` (not `"auto"`).

---

## 4. Visual Tokens (Canonical Seed for `src/styles/tokens.css`)

### Typography
- **UI Chrome:** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter Variable", system-ui, sans-serif` (scale: `11px` badge · `12px` metadata/gloss min · `13px` controls/rows · `14px` body/inputs · `16px` section/empty title · `20px` sheet heading · `28–32px / 650 / -0.03em` page headers; eliminate half-px sprawl).
- **Reader Prose & Lesson Titles:** `"Literata Variable"`, `"Newsreader Variable"`, Georgia, serif (user-selectable; Small `14px` / Medium `17px` / Large `20px`, slider `12–40px`, Inter `425` with `-0.008em` tracking for non-CJK/non-RTL, dynamic pixel `--read-line-px` grid via `annotatedLineHeightPx()`, default `680px` ≈ `68ch` measure).
- **Chinese & Monospace:** `--font-chinese: "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", var(--font-ui)`; `--font-mono: ui-monospace, "SF Mono", Menlo, monospace`.
- **Numerals & Casing:** Apply `font-variant-numeric: tabular-nums` to all counts, percentages, streaks, pagination, and audio timers. Use **sentence case** everywhere.

### Four Calibrated Themes + `Auto` (Unified `[data-theme="light"|"paper"|"dark"]`, WCAG >= 4.5:1)
`Auto` resolves to `light` or `dark` from OS appearance. Legacy theme IDs map transparently in `src/lib/reading.ts` (`sepia → paper`; `dusk` / `night` / `ink → dark`). Chrome, opaque surfaces, and reading canvas share one calibrated palette family:

| Token | Light | Paper | Dark (OLED Reader / Charcoal Chrome) | Role |
| :--- | :--- | :--- | :--- | :--- |
| `--bg` | `#f7f7f5` | `#f6f1e6` | `#181918` | App chrome canvas |
| `--bg-read` | `#ffffff` | `#f6f1e6` | `#000000` | Opaque Reader prose canvas |
| `--surface` | `#ffffff` | `#fbf7ef` | `#222321` | Opaque cards, tables, forms & Reduce Transparency fallback |
| `--surface-sunk` | `#efefe9` | `#ede6d7` | `#111211` | Subtle wells, code & chips |
| `--ink` | `#191a1d` | `#191612` | `#f3f3f3` | Primary text (`>= 14:1`) |
| `--ink-secondary` | `#595b60` | `#534b42` | `#b7b9bf` | Secondary metadata (`>= 6.4:1`) |
| `--ink-tertiary` | `#676b73` | `#6b6258` | `#8f9299` | Subtle hints & inactive glyphs (`>= 4.6:1`) |
| `--hairline` | `rgba(25, 26, 29, 0.09)` | `rgba(25, 22, 18, 0.10)` | `rgba(243, 243, 243, 0.10)` | `1px` borders & dividers |
| `--hairline-strong` | `rgba(25, 26, 29, 0.16)` | `rgba(25, 22, 18, 0.18)` | `rgba(243, 243, 243, 0.18)` | Focus & input borders |
| `--accent` | `#1d4ed8` | `#1d4ed8` | `#78b4ff` | Active focus, progress hairline, highlights |
| `--word-new` | `#3654a8` | `#33509e` | `#a5b9e0` | Status `0` unseen word (`>= 5.2:1`) |
| `--word-learning` | `#8f570d` | `#8a520c` | `#dfc099` | Status `1–3` learning word (`>= 4.7:1`) |
| `--word-translation` | `#6b4fa8` | `#664b9e` | `#b9a7ff` | AI translation / gloss (`>= 5.4:1`) |
| `--word-known` | `#246f40` | `#246f40` | `#63b67a` | Status `4` known word (`>= 5.5:1`; zero Reader underline) |
| `--er-controls` | `#ffffff` | `#f6f1e6` | `#202122` | Reader header/control ground matching active palette |
| `--glass-bg` / `--glass-bg-strong` | `rgba(252,252,250,0.80 / 0.92)` | `rgba(246,241,230,0.84 / 0.94)` | `rgba(34,35,33,0.80 / 0.92)` | Translucent floating chrome base |
| `--read-along-dim` / `new-dim` / `learn-dim` | `#6b6e75` / `#4e68a8` / `#8d6428` | `#756b60` / `#49619e` / `#855d26` | `#77787c` / `#8195b8` / `#b59b76` | Dimmed upcoming read-along ink (`>= 4.5:1`) |

### Spacing, Radius & Elevation Tokens
- **Spacing:** `4, 8, 12, 16, 20, 24, 32, 48px` · `--titlebar-h: 52px` · `--dock-h: 52px` · `--dock-clearance: 88px` (single bottom-clearance source for scroll views, selection bars, toasts, and scroll-top controls).
- **Radii:** `--radius-xs: 6px` · `--radius-sm: 8px` · `--radius-md: 12px` · `--radius-lg: 16px` · `--radius-xl: 20px` · `--radius-pill: 999px`.
- **Focus & Elevation:** Single focus ring `2px solid var(--accent); outline-offset: 2px`. Hairline borders on persistent panes; shadows strictly on floating layers.

---

## 5. Layout, Artwork, Iconography & Control Anatomy

- **Library Gallery (Approved Baseline):** Heading and compact resume card above a full-width glass filter toolbar and uniform **3:4** cover containers (`border-radius: 10px`, `1px solid var(--hairline)`, `object-fit: contain` for original artwork, editorial icon/waveform fallbacks, **zero overlaid titles**, aligned captions). Preserve this baseline across desktop and iOS `MobileLibrary`.
- **Icons (`src/components/Icon.tsx`):** Backed by `lucide-react` (`1.5px` stroke default), preserving Milah's `<Icon>` API with distinct icons for every route and view toggle (`bigcards`: `LayoutGrid`, `smallcards`: `Grid3x3`, `vocab`: `BookMarked`, `training`: `Layers`).
- **Controls (`docs/milah/ux-audit.md` Matrix):** Use `open-glass-ui` (`Dock`, `Glass`, `Button`, `IconButton`, `SearchField`, `Menu`, `Popover`, `Slider`), `@base-ui/react` where unstyled accessibility primitives are needed, `sonner` (or compact glass toast) for transient feedback, `motion` 14 selectively, and plain semantic `<span>` tokens inside `Reader` for zero popover virtualization overhead. Evaluate list virtualization (`react-virtuoso` or `@tanstack/react-table`) for large Vocabulary lists in Phase 5 Pass 3.

---

## 6. Motion, Multi-Script Safety & Anti-Slop Rules

- **Motion:** Compositor-only (`transform`, `opacity`, `color` — use `scaleX` for progress bars; never animate `width`, `height`, `box-shadow`, or `filter: blur()`). Wrap root in `<MotionConfig reducedMotion="user">`, keep tactile press `:active { transform: scale(0.97) }`, and respect `prefers-reduced-motion: reduce`:

| Token | Value | Use | Reduced Motion |
| :--- | :--- | :--- | :--- |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | Standard UI transitions & enters | — |
| `--ease-sheet` | `cubic-bezier(0.32, 0.72, 0, 1)` | Mobile sheet settle / dismiss | — |
| `--ease-ink` | `cubic-bezier(0.25, 0.1, 0.25, 1)` | Read-along word ink fade only | Keep `120ms` opacity/color |
| `--dur-instant` | `0ms` | Primary view switch, keyboard shortcuts | `0ms` |
| `--dur-fast` | `120ms` | Hover, press, ink fade, tooltips | `0ms` (`120ms` ink) |
| `--dur-ui` | `160ms` | Menus, popovers, toasts, `WordFloat`, `Sheet` | `0ms` / `120ms` fade |
| `--dur-panel` | `200ms` | Control / panel states (cap `<= 220ms`) | `0ms` |
| `SPRING_PILL` | `{ stiffness: 500, damping: 38 }` | All `layoutId` segmented & nav pills | `duration: 0` |
| `SPRING_LANTERN` | `{ stiffness: 760, damping: 50, mass: 0.5 }` | Same-line Reader Lantern (transform-only) | `100ms` opacity crossfade |
| `SPRING_SHEET` | `{ stiffness: 460, damping: 38 }` | Mobile gesture sheet settle | `duration: 0` |
- **Multi-Script & RTL:** Use CSS logical properties (`margin-inline`, `padding-inline`, `inset-inline`), explicit `dir="rtl"` scoping on Hebrew lessons/inputs/cards, `line-height >= 1.8` for Hebrew niqqud, and non-colliding Chinese pinyin/chunk layouts.
- **Explicit Bans (Enforced by `impeccable detect src/ --json` & `docs/design-rules.md`):**
  - Zero `gradient-text` (`background-clip: text`), zero `bounce-easing` (`cubic-bezier(0.34, 1.4, ...)`), zero `side-tab` accent stripes, zero `.glow-surface` / halo `.btn.glow` shadows.
  - Zero card-in-card nesting, zero SaaS stat hero grids, zero promotional `LingqCard` clutter in navigation, zero redundant copy/subtitles.

---

### Word inspector

Show the selected word with pinyin when relevant, the contextual translation, and learning status in that order. Treat the contextual translation as authoritative. Keep the Reader sentence on the page and put sentence breakdown (`SentenceTutorCard`) inside the disclosed `Dictionary and tools` (`<details>`) section.

Beneath the status controls, show useful word and gloss pairs with short glosses alongside their words and long glosses directly below. Keep optional usage notes short. Label probable transcription corrections without editing lesson text. Preserve pronunciation and vocabulary save actions. Related words open without moving the Reader selection. The floating view stays compact and offers access to the docked inspector. Exploring with AI prepares an editable question in Reader Chat.


## 7. Calibrated Taste Log (Living Section — Updated in Phase 9 via `learn-taste`)

Baseline taste rules live in [`docs/design-rules.md`](docs/design-rules.md). Append durable Phase 4–9 user visual refinements here during implementation:
- *2026-12-01:* Selected **Immersive (Variant 3)** — full-bleed content canvas, zero persistent sidebar, floating frosted bottom dock, top-right clear utility capsule, authentic cover ratios without title overlays, and strict dropdown Language selector.

- *2026-12-02:* Extend the dock’s system typography, line icons, selected fill and press feedback to shared controls. Keep the reading and content layers opaque. Use compact labels and keep privacy, recovery and availability information next to the relevant action.
- *2026-12-02:* Reserve `--dock-clearance` below desktop scrolling views. At 980 × 640, verify that the dock leaves the drill grading buttons, last settings row and bottom menu choices reachable.

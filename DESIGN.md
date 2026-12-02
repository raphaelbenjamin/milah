# Mila Design System — Approved Immersive Liquid Glass Identity

The user approved the Immersive navigation architecture and asked to extend the dock’s design language across Mila. The shell, Library, Reader and lookup under `src/presentation/` form the production reference. See [UI_MIGRATION.md](UI_MIGRATION.md) for per-surface evidence.

## Current design register · 2 December 2026

This register takes precedence over historical prototype dimensions below. Approval applies at the scope stated.

| Status | Surface | Decision and reference |
| --- | --- | --- |
| Approved architecture | Shell | Full-bleed canvas, streamlined floating bottom dock (`Library`, `Reader`, `Vocabulary`, `Training`, `⋯` [Playlists, Discover, Chat], dropdown language picker, appearance, `+ Import`), persistent top-right `Progress` & `Settings` icons (left of Search when present), and clear traffic-light area. Glass belongs on functional controls. Content and prose stay opaque. |
| User-designated starting baseline | Library | The supplied dark Spanish Library has the heading and compact resume card above a full-width glass filter toolbar, uniform 3:4 containers, contained original artwork, waveform fallbacks and aligned captions. Preserve these while iterating. Compare the [canonical capture](docs/mila/screenshots/verified-baseline/finder-library.jpg) and [independent rebuild](docs/mila/screenshots/verified-baseline/rebuilt-library.jpg). |
| Implemented, pending review | Reader and inspector | Cool-blue New (`#8FA8FF` dark / `#536AC8` light), warm-gold Learning (`#E2A23A` / `#A66D10`), violet AI translation (`#B9A7FF` / `#7457BF`), green Known (`#63B67A` / `#287D48`, zero Reader underline), unified Liquid Glass inspector navigation (`Word · Timeline · Chat`), Timeline length pill, Liquid Glass Chat composer (`9f6d64e`), text-only top-bar page pill & non-overlapping audio/video bottom lane (`46c6598`), and in-text AI Tutor Harness (all-language preloaded Word Tutor Snippets + on-demand Sentence Tutor with in-place spotlight; legacy Chunk Mode removed, `bf63f84`). |
| Implemented, pending review | Import dialog | Unified intake (drop/browse well → `or` → paste text/URL → pill-shaped `Audio & video` / `Podcast` source chips + primary `Import` pill) packaged in canonical `Mila.app` (`9f6d64e`). |
| Implemented, pending review | Library search | A query presents compact results with chapter links next to the thumbnail. Clearing search returns to the original gallery. [Native search comparison](docs/mila/screenshots/library-search/after.jpg). |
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
| App identity | Use the approved glass open-book artwork in the macOS bundle, About and onboarding. The original is `design/icon-source.png`. Generate platform exports from the transparent `design/icon-1024.png` with `node scripts/design.mjs`. |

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

- **Native Window (`window-vibrancy 0.8.1`):** `NSGlassEffectViewStyle::Regular` with automatic fallback to `NSVisualEffectMaterial::Sidebar` (`MILA_GLASS_MODE=liquid|vibrancy|off` override). Conflicting `tauri.conf.json` `windowEffects` removed.
- **WebKit Components (`open-glass-ui 0.5.1`):** `<GlassSystemProvider renderer="css" motion={reduceTransparency ? "off" : "system"} theme={{ appearance, theme: { preset: "cobalt", contrast: "standard", glass: "clear" } }}>` — WebKit-safe `-webkit-backdrop-filter` only; **zero** Chromium-only SVG `backdrop-filter: url(#...)`.
- **Strict Layer Separation:** Liquid Glass belongs **strictly** on floating chrome (bottom dock, top-right capsule, floating word popover, `Aa`/Language menus, audio bar, modal sheets). Reading text, covers/artwork, vocabulary tables, settings forms, and training cards stay crisp and opaque/paper-tinted.
- **Reduce Transparency Accessibility:** `WKWebView` ignores CSS `@media (prefers-reduced-transparency: reduce)`. Production startup must read Phase 1's `appInfo.reduce_transparency` (`macos_accessibility_state` / `NSWorkspace`) onto `<html data-reduce-transparency="1|0">`, disabling blur filters and using solid `--surface-solid` surfaces.
- **Verified `open-glass-ui` Constraints:**
  - `<GlassSystemProvider>` injects an unstyled inner `<div>`: explicitly set `width: 100%; height: 100%` on its direct child wrapper in root layout CSS.
  - Never pass inline `borderBottom`/`borderBottomColor` style props to `<Glass>` (conflicts with internal `borderColor`); apply structural borders via CSS classes.
  - `GlassMotionPreference` accepts `"system" | "on" | "off"` (not `"auto"`).

---

## 4. Visual Tokens (Canonical Seed for `src/styles/tokens.css`)

### Typography
- **UI Chrome:** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Geist Variable", "Inter Variable", system-ui, sans-serif` (`11–13px` controls/metadata, `13–14px` body, `28px / 600 / -0.025em` view headers).
- **Reader Prose & Lesson Titles:** `"Literata Variable"`, `"Newsreader Variable"`, serif (`font-size >= 16px` customizable via `Aa`, `line-height >= 1.8` default, Reader title `30px / 500 / 1.22 / -0.02em`).
- **Numerals & Casing:** Apply `font-variant-numeric: tabular-nums` to all counts, percentages, streaks, pagination, and audio timers. Use **sentence case** everywhere.

### Color & Surface Tokens

| Token | Light | Dark | Role |
| :--- | :--- | :--- | :--- |
| `--bg` | `#f7f7f9` | `#0d0e11` | Immersive canvas background |
| `--canvas` | `#ffffff` | `#16181c` | Primary elevated content canvas |
| `--surface` | `rgba(255, 255, 255, 0.78)` | `rgba(30, 32, 38, 0.78)` | Translucent chrome base |
| `--surface-solid` | `#ffffff` | `#1c1e23` | Solid fallback & Reduce Transparency |
| `--surface-subtle` | `rgba(15, 23, 42, 0.04)` | `rgba(255, 255, 255, 0.055)` | Placeholder cover/control fill |
| `--fg` | `#141518` | `#f3f4f6` | Primary text |
| `--fg-muted` | `#5e636e` | `#a1a7b3` | Secondary metadata |
| `--fg-subtle` | `#8b919d` | `#6e7480` | Subtle hints & inactive glyphs |
| `--hairline` | `rgba(15, 23, 42, 0.085)` | `rgba(255, 255, 255, 0.09)` | `1px` borders & dividers |
| `--hairline-strong` | `rgba(15, 23, 42, 0.14)` | `rgba(255, 255, 255, 0.16)` | Interactive borders & scrollbars |
| `--accent` | `#1d4ed8` | `#60a5fa` | Active focus, progress hairline, highlights |
| `--accent-soft` | `rgba(29, 78, 216, 0.10)` | `rgba(96, 165, 250, 0.16)` | Word selection/hover highlight |
| `--word-new` (bg / line) | `rgba(37, 99, 235, 0.12)` / `0.38` | `rgba(96, 165, 250, 0.18)` / `0.50` | Status `0` unseen word tint & underline |
| `--word-learn` (bg / line) | `rgba(217, 119, 6, 0.14)` / `0.48` | `rgba(245, 158, 11, 0.18)` / `0.52` | Status `1–3` learning tint & underline |

### Six Reader Paper Themes (Opaque/Non-Glass)
- `auto`: resolves to `paper` in Light, `night` in Dark.
- `paper`: `#fcfaf5` bg / `#1f1b16` fg
- `sepia`: `#f3e7cf` bg / `#433423` fg
- `dusk`: `#2b2724` bg / `#ebe3d7` fg
- `night`: `#17130f` bg / `#eadfce` fg
- `ink`: `#050505` bg / `#d6d0c6` fg

---

## 5. Layout, Artwork, Iconography & Control Anatomy

- **Library Gallery:** `max-width: 1080px`, `grid-template-columns: repeat(auto-fill, minmax(196px, 1fr))`, `gap: 28px 24px`, `align-items: end` so titles align across varying cover heights.
- **Cover Aspect Ratios (`src/components/Cover.tsx`):** Preserve authentic ratios with `10px` radius, `1px solid var(--hairline)`, and **zero overlaid titles** (`.book-jacket-title` removed):
  - Books / EPUB / PDF: `2 / 3` (`BookOpen` fallback icon)
  - Podcasts / Audio / Songs: `1 / 1` (`Headphones` fallback icon)
  - Video / YouTube: `16 / 9` (`Video` fallback icon)
  - Plain articles: `16 / 9` (`FileText` fallback icon)
- **Icons (`src/components/Icon.tsx`):** Backed by `lucide-react` (`1.5px` stroke default), preserving Mila's `<Icon>` API while assigning distinct icons to every route (`Training` vs `Vocabulary` no longer share `cards`).
- **Controls (`docs/mila/ux-audit.md` Matrix):** Use `open-glass-ui` (`Dock`, `Glass`, `Button`, `IconButton`, `SearchField`, `Menu`, `Popover`, `Slider`), `@base-ui/react` where unstyled accessibility primitives are needed, `sonner` (or compact glass toast) for transient feedback, `motion` 14 selectively, and plain semantic `<span>` tokens inside `Reader` for zero popover virtualization overhead. Evaluate list virtualization (`react-virtuoso` or `@tanstack/react-table`) for large Vocabulary lists in Phase 5 Pass 3.

---

## 6. Motion, Multi-Script Safety & Anti-Slop Rules

- **Motion:** Exponential ease-out `cubic-bezier(0.22, 1, 0.36, 1)` (`120–220ms`), tactile press `:active { transform: scale(0.97) }`, `0ms` snap for primary view switching, strict `prefers-reduced-motion: reduce` disablement. Refine via the 8-step Emil Kowalski pipeline in Phase 6.
- **Multi-Script & RTL:** Use CSS logical properties (`margin-inline`, `padding-inline`, `inset-inline`), explicit `dir="rtl"` scoping on Hebrew lessons/inputs/cards, `line-height >= 1.8` for Hebrew niqqud, and non-colliding Chinese pinyin/chunk layouts.
- **Explicit Bans (Enforced by `impeccable detect src/ --json` & `docs/design-rules.md`):**
  - Zero `gradient-text` (`background-clip: text`), zero `bounce-easing` (`cubic-bezier(0.34, 1.4, ...)`), zero `side-tab` accent stripes, zero `.glow-surface` / halo `.btn.glow` shadows.
  - Zero card-in-card nesting, zero SaaS stat hero grids, zero promotional `LingqCard` clutter in navigation, zero redundant copy/subtitles.

---

### Word inspector

The approved vocabulary hierarchy starts with the selected surface form, concise grammar and lemma, contextual meaning, the original sentence and its available translation, and the learning selector. Give the sentence and its usage note one quiet reading surface. In the docked inspector, follow with reusable expressions and their pronunciation and save actions. Reveal forms, lexical relatives and language insights on demand. A related word opens within the same inspector and keeps the Reader selection and page anchored. Use status colors only for actual vocabulary state.

The floating lookup uses the same primary information with a compact disclosure level and an action to open the docked inspector. Keep the existing Word, Timeline and Chat glass navigation. Sentence breakdown stays anchored to the source sentence and appears on demand. Exploring with AI prepares an editable question in Reader Chat.

## 7. Calibrated Taste Log (Living Section — Updated in Phase 9 via `learn-taste`)

Baseline taste rules live in [`docs/design-rules.md`](docs/design-rules.md). Append durable Phase 4–9 user visual refinements here during implementation:
- *2026-12-01:* Selected **Immersive (Variant 3)** — full-bleed content canvas, zero persistent sidebar, floating frosted bottom dock, top-right clear utility capsule, authentic cover ratios without title overlays, and strict dropdown Language selector.

- *2026-12-02:* Extend the dock’s system typography, line icons, selected fill and press feedback to shared controls. Keep the reading and content layers opaque. Use compact labels and keep privacy, recovery and availability information next to the relevant action.
- *2026-12-02:* Reserve `--dock-clearance` below desktop scrolling views. At 980 × 640, verify that the dock leaves the drill grading buttons, last settings row and bottom menu choices reachable.

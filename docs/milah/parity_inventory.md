# Milah — Architecture, Isolation & Feature Parity Inventory

**Baseline commit** `b2f29bf3e1f0a5478dcbc80e2737d31b53c1f710` (v2.0.60)
**Repository:** `https://github.com/raphaelbenjamin/milah` (Private, branch `codex/milah-reading-room`)
**Upstream License & Attribution:** GNU GPL-3.0-or-later; derived from **Umbra** (`raphaelbenjamin/umbra`) and **Lumen** (`LivingTwice/lumen`, © 2026 Ulysse Rives).

---

## 1. Isolation & Identity Verification Matrix

Milah keeps its data, backups and app identity separate from other installations.

| Surface | Milah Independent Configuration | Source Location |
| :--- | :--- | :--- |
| **Product / Bundle Name** | `Milah` (`Milah.app`, binary `milah`) | [tauri.conf.json](../../src-tauri/tauri.conf.json), [Cargo.toml](../../src-tauri/Cargo.toml) |
| **Bundle Identifier** | `com.raphaelbenjamin.milah` | [tauri.conf.json](../../src-tauri/tauri.conf.json) |
| **Desktop Data Directory** | `~/Library/Application Support/com.raphaelbenjamin.milah` or `$MILAH_DATA_DIR` (protected directories rejected) | [lib.rs](../../src-tauri/src/lib.rs#L55-L127) |
| **Backup Folder Root** | `<place>/Milah` (protected roots rejected) | [backup.rs](../../src-tauri/src/backup.rs#L40-L41), [backup.rs](../../src-tauri/src/backup.rs#L232-L261) |
| **Import a library copy** |`backup_import_original` (Settings → Data → Backup & sync) — After confirmation, merge only a selected standalone copy. Protected folders are rejected. | [backup.rs](../../src-tauri/src/backup.rs), [BackupSection.tsx](../../src/views/BackupSection.tsx) |
| **ChatGPT OAuth Vault & Flow** | `<data_dir>/chatgpt.json` inside Milah data root; `AGENT_NAME = "Milah"` (displayed by OpenAI on fresh dynamic registration); Milah-branded local callback HTML; loopback ports `1455..1460` with ephemeral fallback `:0` | [chatgpt.rs](../../src-tauri/src/chatgpt.rs#L45-L55), [chatgpt.rs](../../src-tauri/src/chatgpt.rs#L342-L376) |
| **Online AI / TTS Headers** | `X-Title: Milah`, `HTTP-Referer: https://github.com/raphaelbenjamin/milah`, `User-Agent: Milah` | [online.rs](../../src-tauri/src/online.rs#L355), [commands.rs](../../src-tauri/src/commands.rs#L1960) |
| **Updater & Release CI** | Updater plugin removed, `plugins.updater` removed, `canUpdate = false` | [updater.ts](../../src/lib/updater.ts), [tauri.conf.json](../../src-tauri/tauri.conf.json) |
| **Vite Dev Port & Browser Storage** | `localhost:1429`, `milah-mock-db`, `milah-platform` | [vite.config.ts](../../vite.config.ts), [mock.ts](../../src/lib/mock.ts#L50), [platform.ts](../../src/lib/platform.ts#L20) |
| **Git Remotes** | `origin` → `raphaelbenjamin/milah` (Private); `upstream` push `DISABLED` | Git config |

> [!NOTE]
> **ChatGPT OAuth Provider Behavior:** During fresh registration (`client_id = "dynamic_agent_client"`), [chatgpt.rs](../../src-tauri/src/chatgpt.rs#L313-L315) sends `agent_name_hint=Milah` to `https://auth.openai.com/api/accounts/authorize`. OpenAI returns a Milah-specific `oaiapp_*` client ID and displays **Milah** on the consent screen. Subsequent reconnections reuse that `oaiapp_*` client ID with `id_token_hint`/`login_hint`. Tokens are stored with `0600` permissions in `<data_dir>/chatgpt.json`, excluded from SQLite and backups.

---

## 2. Screen-by-Screen Feature Parity Inventory

### 2.1 Application Shell, Navigation & Language Workspaces
* **Entry Points:** [App.tsx](../../src/App.tsx), [Sidebar.tsx](../../src/components/Sidebar.tsx), [MobileNav.tsx](../../src/components/MobileNav.tsx), [WindowControls.tsx](../../src/components/WindowControls.tsx), [menu.ts](../../src/lib/menu.ts), [store.ts](../../src/lib/store.ts)
* **States & Interactions:**
  * macOS `titleBarStyle: Overlay` with traffic lights at `(20, 24)` (`tauri.conf.json`) and `.sidebar-top.drag` / `.titlebar.drag` clearance.
  * Language selector (`lang-switch`) listing active studied languages (`langs` setting) + `+ Add a language…` (`openSettings("langs")`), displaying live known-word counter (`CountUp`).
  * Switching languages (`switchLang`) leaves any open Reader lesson (`go("library")` or `"discover"`), updates `lang` setting, ensures `lang` is in `langs`, refreshes `knownCount`, and triggers per-language queries (`lessonsList(lang)`, `playlistsList(lang)`, `stats(lang)`, `termsList({ lang })`, `chatsList(lang)`, `discoverList(lang)`).
  * Primary navigation views: `library`, `discover`, `playlists`, `reader` (disabled when `lessonId === null`), `chat` (with active-generation amber ember), `training`, `vocab`, `progress` (with streak flame badge), `settings`.
  * Primary `+ Import` CTA (`openImport()`), `Recently opened` list (up to 4 items, deduped per book collection), `LingqCard`, `BackupCard`, and `ai-card` status summary (online provider, local LLM, ASR writer + Whisper, Natural/System voice, offline dictionary).
  * Global drag-and-drop file import overlay (`useFileDrop` on Tauri desktop).
  * Global modals: `ImportSheet`, `Preview`, `Guide`, `News`, `Tour`, `Shortcuts`, `Toasts`, and floating `ImportQueueCard`.
* **Shortcuts:** `⌘1`–`⌘6` (views), `⌘N` (New lesson), `⌘O` (Open file), `⌘L` (Import link), `⇧⌘N` (New chat), `⌘F` (Focus search or jump to Discover), `⌘R` (Resume last lesson), `⌘S` (Backup now), `⌘,` (Settings), `⌘/` (Shortcuts sheet), `⌃⌘S` (Toggle Inspector panel in Reader), `⌃⌘I` (Toggle word panel mode), `⌃⌘F` (Fullscreen).
* **Tauri Commands:** `app_info`, `settings_get`, `settings_set`, `stats`, `lessons_list`, `dict_status`, `models_list`, `media_codecs`, `app_relaunch`.
* **Verification Plan:** Switch between `fr`, `he`, and `zh` in Library, after returning from Reader, and across relaunch; confirm zero cross-language bleed and stale-request safety; test macOS traffic-light clearance at `1440×900` and `980×640`.
* **Milestone 1 Status:** **Baseline captured** (browser preview); **Native isolation verified** (Rust tests + disposable app launch).

### 2.2 Library & Organization
* **Entry Points:** [Library.tsx](../../src/views/Library.tsx), [LibraryList.tsx](../../src/views/library/LibraryList.tsx), [entries.tsx](../../src/views/library/entries.tsx), [Cover.tsx](../../src/components/Cover.tsx), [AddToPlaylist.tsx](../../src/components/AddToPlaylist.tsx)
* **States & Interactions:**
  * Greeting header + known-word subtitle + Resume banner (`resume` / `resumeBook` showing current chapter or playback position).
  * Search input (`data-find`, matches title, collection, or book chapter titles).
  * Filters: `All`, `Texts`, `Audio & Video`, `Books`, `Read` (`completed`).
  * View switcher (`library_view`): `Large cards` (`BATCH: 24`), `Small cards` (`BATCH: 48`), `List` (`BATCH: 60`, Finder-style sortable columns via `library_sort`).
  * Book grouping (`isBook(p)` playlists): collapses chapters into a single `BookCard` showing aggregate progress bar, chapter count pill (opens book chapters in `Playlists`), and click-to-resume active chapter.
  * Covers: EPUB covers, podcast square artwork (blurred ambient backdrop), video thumbnails, and deterministic `CoverArt` + grain fallback when missing/invalid.
  * Context menu & `...` menu (`EntryMenu`): Open/Resume, Rename (`lesson_update` / `playlist_update`), Group into a book (`book_group`), Add to playlist, Change/Remove cover (`lesson_set_cover`), Mark read/unread (`lessons_set_completed`), Delete (`lessons_delete` + `playlist_delete` for books, preserving learned terms).
  * Multi-select mode (`Select` toggle, `Shift+Click` range select, `⌘A` select all, `Delete`/`⌫` bulk delete, `Esc` exit selection, bulk mark read/unread, bulk group into book, bulk add to playlist).
  * Empty state with starter lesson creation (`addStarter`) and `+ Import` CTA.
* **Tauri Commands:** `lessons_list`, `playlists_list`, `lesson_create`, `lesson_update`, `lessons_delete`, `lessons_set_completed`, `lesson_set_cover`, `book_group`, `playlist_update`, `playlist_delete`.
* **Verification Plan:** Verify book grouping, chapter navigation, cover aspect ratios & fallback art, search, filter, sort, multi-select keyboard actions, and language switch isolation.
* **Milestone 1 Status:** **Baseline captured** (`library-1440x900.png`, `library-980x640.png`, `library-hebrew-1440x900.png`).

### 2.3 Reader, Dictionary, Synchronized Media & Chunk Mode
* **Entry Points:** [Reader.tsx](../../src/views/reader/Reader.tsx), [WordPanel.tsx](../../src/views/reader/WordPanel.tsx), [WordFloat.tsx](../../src/views/reader/WordFloat.tsx), [Player.tsx](../../src/views/reader/Player.tsx), [VideoStage.tsx](../../src/views/reader/VideoStage.tsx), [Display.tsx](../../src/views/reader/Display.tsx), [ChunkReading.tsx](../../src/views/reader/ChunkReading.tsx), [ChineseStudy.tsx](../../src/views/reader/ChineseStudy.tsx), [ChinesePageQuiz.tsx](../../src/views/reader/ChinesePageQuiz.tsx), [ReaderChat.tsx](../../src/views/reader/ReaderChat.tsx), [ReaderExplain.tsx](../../src/views/reader/ReaderExplain.tsx), [TimelinePanel.tsx](../../src/views/reader/TimelinePanel.tsx), [PagePreloadMenu.tsx](../../src/views/reader/PagePreloadMenu.tsx), [LessonReview.tsx](../../src/views/reader/LessonReview.tsx), [PlaylistBar.tsx](../../src/views/reader/PlaylistBar.tsx)
* **States & Interactions:**
  * Reader Aa owns Page, Playback and Study. Reader AI tools control preload scope, automatic preload, start and stop. Engine and model links open Settings → AI & models.
  * Two layout modes: `pages` (dynamic pagination via `fitPages`) and `scroll` (continuous scrolling with `ReadingSlice` memoization).
  * `ChunkReading` mode (`chunk_mode`): sentence/clause chunking via ChatGPT/AI breakdown (`ai_chunk_breakdown`), chunk size, optional translated glosses & blur reveal.
  * Token interaction: single-click lookup (`dict_lookup`, `ai_word`, optional `explain_selection` for Chinese/Explain), drag or `Shift+Click` / `Shift+Arrow` multi-word phrase selection (`EXPR_MAX_WORDS`), right-click context menu on words (`onWordContextMenu`: status `1/2/3/4/5/0`, pronounce, save audio clip), known-word blur (`blur_known_words`, `knownRuns`), inline word translations (`reader_inline_translations`).
  * Hebrew RTL (`dir="rtl"`, page-turn flip inversion, niqqud/cantillation stripped on display while preserving stored UTF-16 offsets, maqaf splitting, prefix breakdown in dictionary) and mixed Hebrew + Latin + numeric text.
  * Chinese tokenization (`jieba-rs`), inline pinyin + short gloss (`chinese_annotations`), `ChinesePageQuiz`.
  * Synchronized media (`Player.tsx` + `VideoStage.tsx`): word-level "lantern" highlight synced to audio/video timestamps, click-word-to-seek, speed cycling (`1× → 1.5× → 2× → 0.75×`), 3s arrow seek (`arrow_seek`), 0.2s resume rewind, auto-turn pages (`auto_turn`), "Back to current" `follow-pill`, cinema video mode, hide/restore video (`V`), TTS lesson voicing (`lesson_voice`) and resync (`lesson_resync`, `lesson_resync_pages`).
  * Contextual side panel (docked right or floating `WordFloat`, toggled via `⌃⌘I`): tabs for **Word** (`WordPanel`), **Chat** (`ReaderChat` + Simplify + Quiz), and **Timeline** (`TimelinePanel`).
  * Display menu (`Aa` — `Display.tsx`): fonts (`Literata`, `Newsreader`, `Geist`, system fonts), font size (`SIZE_MIN`–`SIZE_MAX`), line height, line width, 4 calibrated palettes (`Auto`, `Light`, `Paper`, `Dark`; legacy `sepia → paper`, `dusk`/`night`/`ink → dark`), word marking (`tint` vs `underline`), known-word blur, Chunk options, Chinese study options, audio/playback toggles.
  * Page & lesson completion (`finishPage`, `Enter` key): marks unconsulted blue (`status=0`) words on page known if `finish_marks_known !== "0"`, records `activity_add`, opens `LessonReview` / `lesson-complete` celebration card / `UpNext` playlist transition.
* **Shortcuts:** `←`/`→` (word nav or ±3s seek), `A`/`D` (prev/next unknown or learning word), `S` (look up & mark learning), `W` / `K` / `4` (mark known), `1`/`2`/`3` (learning levels), `X` (ignore), `0` (reset to new), `H` (toggle blur), `Shift+←`/`→` (extend selection), `Space` (play/pause), `Enter` (finish page), `fn+↑`/`↓` or `PageUp`/`PageDown` (page turn), `C` (lesson chat), `V` (toggle video), `Esc` (clear selection / exit fullscreen / close floating panel).
* **Tauri Commands:** `lesson_open`, `lesson_audio_source`, `lesson_update`, `term_set`, `terms_mark_known`, `dict_lookup`, `chinese_annotations`, `ai_word`, `preload_word_batch`, `ai_sentence`, `ai_simplify`, `ai_chunk_breakdown`, `explain_selection`, `explain_page_batch`, `lesson_timeline`, `tts_say`, `lesson_voice`, `lesson_resync`, `lesson_resync_pages`, `lesson_fetch_video`, `activity_add`, `chats_list`, `chat_create`, `chat_send`.
* **Verification Plan:** Verify normal & Chunk modes, word lookup + status persistence across reopen, RTL Hebrew mixed text, Chinese pinyin/glosses, audio/video word-sync + speed cycling, single coherent Reader toolbar (no overflow-duplicate header in Milestone 3), collapsible side panel.
* **Milestone 1 Status:** **Baseline captured** (`reader-panel-open-1440x900.png`, `reader-panel-closed-1440x900.png`, `reader-980x640.png`, `reader-hebrew-rtl-1440x900.png`).

### 2.4 Training & Vocabulary
* **Entry Points:** [Training.tsx](../../src/views/Training.tsx), [LightningCards.tsx](../../src/views/training/LightningCards.tsx), [Vocabulary.tsx](../../src/views/Vocabulary.tsx), [training.ts](../../src/lib/training.ts), [reviewQueue.ts](../../src/lib/reviewQueue.ts)
* **States & Interactions:**
  * **Training Deck:** Filter by difficulty (`All`, `Beginner A1–A2`, `Intermediate B1–B2`, `Advanced C1+`, `Misc`) and recall filter (`All`, `Unchecked`, `Checked`); shuffle toggle; card limit; auto-reveal timer (`Off`, `1–5s`); audio content mode (`Word`, `Sentence`, `Both`); autoplay audio; local natural voice vs Azure Speech (`azure_speech_config`, `azure_speech_clip`) vs system voice; batch AI generation (`training_generate` definitions/examples/tiers) & sentence gloss translation (`learning_phrase_glosses`); drill mode with card flip, grading, `LessonClip` audio segment playback, and **Lightning Cards** fast-review mode (`LightningCards.tsx`).
  * **Vocabulary:** Filter segmented control (`Learning`, `Known`, `Phrases`, `Ignored`, `All`), debounced search (`data-find`), paginated list (`PAGE: 60` + `Show more`), pronunciation button per row, inline status `1/2/3/4` radio dots, Anki-compatible CSV export (`export_vocab` via `exportVocabulary`).
* **Tauri Commands:** `terms_list`, `term_set`, `export_vocab`, `training_generate`, `learning_phrase_glosses`, `training_audio_ready`, `azure_speech_config`, `azure_speech_clip`, `tts_say`, `lesson_audio_source`.
* **Verification Plan:** Test deck filtering, drill start/reveal/grade/reset, Lightning Cards, Vocabulary search/filter/status edits, and CSV export.
* **Milestone 1 Status:** **Baseline captured** (`training-1440x900.png`).

### 2.5 Import Sheet & Job Queue
* **Entry Points:** [ImportSheet.tsx](../../src/views/ImportSheet.tsx), [PodcastTab.tsx](../../src/views/import/PodcastTab.tsx), [ImportQueueCard.tsx](../../src/components/ImportQueueCard.tsx), [imports.ts](../../src/lib/imports.ts), [importers.ts](../../src/lib/importers.ts)
* **States & Interactions:**
  * 5 tabs: `Text` (paste + auto-detect lone URL), `Link` (article via `@mozilla/readability`, YouTube video/captions/audio-only + 720p/1080p selector, RSS podcast feed with episode search/sort/batch check), `File` (`.txt`, `.md`, `.epub`, `.pdf`, `.srt`/`.vtt` subtitles + matching folder audio/video), `Audio, video` (local transcription via Whisper/Qwen3-ASR/Parakeet + video compression), `Podcast` (custom AI-written & voiced podcast via Gemini).
  * EPUB TOC extraction, cover extraction (`prepareCover`), long-book splitting (`book_create` vs multi-part lessons).
  * Background `useImports` queue (`ImportQueueCard`): real progress stages (`download`, `transcribe`, `align`, `compress`), cancellation, retries, deduplication (`ext_id`), and ability to keep reading while jobs run.
* **Tauri Commands:** `lesson_create`, `book_create`, `lesson_cover_fetch`, `read_file`, `list_import_folder`, `import_media`, `import_subtitled_media`, `link_probe`, `youtube_dates`, `import_link`, `podcast_create`, `gemini_check`.
* **Verification Plan:** Test text import, EPUB chapter extraction & cover, link probe/YouTube modes, local audio/video queue progress/cancel/retry, and background reading during active job.
* **Milestone 1 Status:** **Baseline captured** (`import-1440x900.png`).

### 2.6 Progress, Discover, Playlists & Standalone Chat
* **Progress (`Progress.tsx`):** Per-language streak hero + flame state (`lit`/`wait`/`out`), daily goal ring + picker (`daily_goal`), period switcher (`Day`, `Week`, `Month`, `All time`), 4 metric cards (`Learning time`, `Words read`, `Listening time`, `New known words`), interactive bar chart (`ActivityChart`), vocabulary breakdown & milestones (`VocabCard`), 26-week heatmap (`LightCalendar`).
* **Discover (`Discover.tsx`, `Search.tsx`, `Preview.tsx`):** Expandable per-language shelves (`Learn`, `News`, `Culture`, `Music`) filtered by CEFR level (`A1`–`C1`), online YouTube/podcast/lyrics search with sort/date/duration/subtitle filters, live `Preview` modal (playback + known-word percentage meter + "Make it a lesson"), hide/dismiss source items (`discover_hide`).
* **Playlists (`Playlists.tsx`):** Book & custom playlist grid, drag-to-reorder chapters/lessons (`Reorder`), loop toggle, `LessonPicker` sheet, mark all read/unread, ungroup book vs delete playlist.
* **Standalone Chat (`Chat.tsx`, `ChatThread.tsx`):** Per-language tutor conversation list, attach active lesson (`/lesson` or `lessonNow`), streaming thoughts + answers, `milah-practice` (including earlier practice formats) interactive typed recall with self-grading, retries and optional clipboard export, double-click rename, delete.
* **Milestone 1 Status:** **Baseline captured** (`progress-1440x900.png`).

### 2.7 Settings, Onboarding, Backups & AI Account Flows
* **Entry Points:** [Settings.tsx](../../src/views/Settings.tsx), [ProfileSection.tsx](../../src/views/ProfileSection.tsx), [OnlineSection.tsx](../../src/views/OnlineSection.tsx), [BackupSection.tsx](../../src/views/BackupSection.tsx), [StorageSection.tsx](../../src/views/StorageSection.tsx), [LingqSection.tsx](../../src/views/LingqSection.tsx), [PodcastSection.tsx](../../src/views/PodcastSection.tsx), [Onboarding.tsx](../../src/views/Onboarding.tsx)
* **Desktop Settings:** Profile, General (including Learning defaults), Languages, Content, AI & models, Data and About. Search and deep links retain all destinations.
* **Tabs (all preserved):** `profile`, `general`, `langs`, `reading`, `voice`, `discover`, `podcasts`, `ai`, `videos`, `backup`, `storage`, `lingq`, `about`.
* **Key Behaviors:**
  * **AI & Models (`OnlineSection.tsx` + `Settings.tsx`):** Local model downloads (`Qwen3.5 0.8B/2B/4B`, `Whisper Small/Large v3 Turbo`, `Qwen3-ASR 1.7B`, `Parakeet V3`, `Supertonic 3`) with progress/cancel/delete, GPU/CPU toggle (`ai_gpu`), per-role online AI (`DeepSeek`, `Gemini`, `NVIDIA`, `Mistral`, `OpenAI`, `ChatGPT`, `Claude`, `OpenRouter`, `Custom`), ChatGPT OAuth browser sign-in/model catalog/usage link/sign-out/errors, separate engine choices for instant translation, translation preload, chat, Tutor Insight and Tutor Explore.
  * **Backups (`BackupSection.tsx`):** Enable/disable auto backup, detect cloud locations (`backup_places`), choose custom folder, audio/video inclusion toggles, cross-device sync toggle & manual sync (`backup_sync`), restore snapshot or daily history (`backup_restore` with `missing_media` warning), manual `Import a library copy` (`backup_import_original`).
  * **About (`Settings.tsx`):** Shows Milah version, disabled updater (`canUpdate = false`), data directory (`info.data_dir`) + "Open the folder", Guide/Tour/News/Shortcuts triggers, GPL-3.0 source link (`raphaelbenjamin/milah`), and third-party/upstream credits.
* **Milestone 1 Status:** **Baseline captured** (`settings-1440x900.png`).

---

## 3. Component Reuse & Refactor Strategy (Milestones 2–4)

| Layer | Action in Milestones 2–4 | Rationale |
| :--- | :--- | :--- |
| **Rust Backend (`src-tauri/src/*`)** | **Keep intact** (only identity/isolation already applied in M1) | All DB migrations, Whisper/llama.cpp/sherpa engines, tokenization (`jieba-rs`, Hebrew normalization), backup/sync, and OAuth flows are the source of truth. |
| **State, Stores & Domain Libs (`src/lib/*`)** | **Keep intact** | `store.ts`, `api.ts`, `tokenize.ts`, `reading.ts`, `training.ts`, `importers.ts`, `imports.ts`, `backup.ts`, `online.ts`, `chat.ts`, `discover.ts`, `playlists.ts`, `pronounce.ts`, `tts.ts` hold all verified business logic. |
| **Design Tokens & Primitives (`src/styles/tokens.css`, `src/components/milah/index.tsx`, `src/components/ui.tsx`)** | **Extract & Unify** | Single token source with CSS `@layer`, 4 calibrated themes (`Auto`, `Light`, `Paper`, `Dark`), WCAG `>= 4.5:1` contrast, 1-blur Liquid Glass rule + Reduce Transparency override, unified motion tokens, distinct Lucide `1.5px` stroke icons (`bigcards`/`smallcards`/`vocab`/`training`), and shared accessible controls. |
| **Shell & Navigation (`App.tsx`, `ImmersiveDock.tsx`, `MobileNav.tsx`)** | **Immersive Variant 3 (Approved)** | Full-bleed canvas with zero persistent sidebar, bottom-centered floating Liquid Glass dock (`Library`, `Reader`, `Vocabulary`, `Training`, `⋯` [Playlists, Discover, Chat], dropdown Language picker, appearance toggle, `+ Import`), persistent top-right `Progress` & `Settings` utility chrome clear of the `78×52px` macOS traffic-light safe zone, and `⌃⌘S` toggling the Reader Inspector panel — preserving 100% of store calls, handlers, and shortcuts. |
| **Library (`Library.tsx`, `LibraryList.tsx`, `Cover.tsx`)** | **Preserve Approved Baseline** | Heading + compact resume card above full-width glass filter toolbar, uniform `3:4` containers with contained original artwork, editorial icon/waveform fallbacks, zero overlaid titles, aligned captions, compact search with chapter links, list mode, sort, and multi-select actions. |
| **Reader (`Reader.tsx`, `WordPanel.tsx`, `Player.tsx`, `Display.tsx`)** | **Restructure visually (Milestone 3)** | Make the reading surface dominant; consolidate into a **single coherent top toolbar** with labeled tooltips (eliminating duplicate overflow header patterns); make the Dictionary + AI + Chat panel smoothly collapsible; keep every playback/token/shortcut/RTL/Chinese/Chunk handler intact. |
| **Training, Vocab, Import, Progress, Settings (Milestone 4)** | **Restyle & Regroup** | Apply unified tokens, row density, side-tray/compact Import queue integration, and consistent Settings layout while keeping every control bound to its exact setting key and API call. |

---

## 4. Third-Party Asset & License Inventory

All third-party dependencies, bundled fonts (`Geist`, `Inter`, `Literata`, `Newsreader` — OFL-1.1), bundled dictionaries (`en-he.db.gz`, `en-zh-kaikki.db.gz`, `*.db.gz` — CC BY-SA 4.0 / EDRDG), JS libraries, and Rust crates (`whisper.cpp` MIT, `llama.cpp` MIT, `jieba-rs` MIT, `rusqlite` MIT) are catalogued in [THIRD_PARTY_LICENSES.md](../../THIRD_PARTY_LICENSES.md). No proprietary assets or paid templates are included.

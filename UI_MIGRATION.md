# Milah UI migration

Baseline `37077d7` on `codex/milah-reading-room`. Antigravity added shared Reading Room tokens, selective glass, and window bars across the secondary routes. This pass reviews the actual controls and layouts beneath that first pass. The dock sets the reference for shape, color, icon weight, spacing, focus and press feedback. Apply Apple's material separation to floating chrome and opaque content. [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/materials)

## Status and evidence

**Not migrated** means this surface retains its inherited presentation. **Partially migrated** means it already uses Milah's primitives while controls or layout still need work. **Implemented** means the revision is in source. **Visually verified** requires inspecting the rendered native window. **Functionally verified** requires exercising the named control or route with synthetic data. Visual and functional evidence applies only to the controls listed in the verification notes.

| Surface | Status | Controls and states to verify |
| --- | --- | --- |
| Application shell and dock | Visually verified | Primary destinations, overflow, language selection, appearance, Import, traffic lights, shortcuts, drop overlay, toast/undo, compact widths, keyboard focus and Reduce Transparency. |
| Library | Functionally verified | Search, filters, sorting, density, grid and table selection, multi-select bar, resume, chapters, context menus, cover editing, rename, delete, export, add to playlist, empty and no results. |
| Reader and reading controls | Functionally verified | Page navigation, progress, keyboard, scrolling, display and study options, paper and fonts, lane/timeline, preload, explain, reading chat, review, Chinese quiz, RTL and pinyin. |
| Dictionary popover | Functionally verified | Anchor and collision, contextual AI, pending/error/retry, dictionary variants, pronunciation, status, edit and pin, rapid selection, cache. |
| Docked word inspector | Functionally verified | Opaque inspector, close, resize, word and phrase lookup, keyboard shortcut, dock clearance, RTL. |
| Audio and video | Functionally verified | Transport, timeline, rate, volume, follow, TTS, repeat, captions, cinema, audio-only and playlist advance. |
| Vocabulary | Functionally verified | Find, status filters and counts, CSV, phrase and context columns, table rows, empty and focus. |
| Training and Lightning cards | Implemented | Reconstructed Training (action-first header, single scope bar, `Tools` & `Options` popovers, per-level `Prepare` menu, focused drill stage with `134.5px` dock clearance at `980×640`, verified `1 / 4 -> 2 / 4` in Chromium preview). Lightning cards populated review remains to exercise. |
| Progress | Functionally verified | Goals, streak, period/metric, activity chart, heatmap, milestones, hover details, empty and loading. |
| Discover | Implemented | Sources/level/media filters, refresh, loading/error/empty states, feed, preview/import, context menus and pagination. |
| Search results | Implemented | Discover query and providers, filters, sort, saved results, source links, empty/error, preview, duplicate import. Library and Vocabulary find are tracked on their routes. |
| Playlists | Functionally verified | Create, name, edit, delete, preview, queue and series, reorder, repeat, shuffle, completion and add-to-playlist sheet. |
| Chat | Functionally verified | Conversations, rename/delete, suggestions, composer, attachments, slash commands, modes, streaming/cancel/retry, copy, export, local/online and unavailable states. |
| Import | Visually verified | Text, link, file, audio/video and podcast tabs, drop, transcription/model selection, link providers, queue, retry/cancel, errors, form focus and disabled actions. |
| Settings navigation and General | Visually verified | Search and category keyboard navigation, appearance, interface language and Library density. |
| Settings Profile | Visually verified | Name, avatar, photo, motivation, interests, grammar and save. |
| Settings Languages | Partially migrated | Add/remove/switch, starter content and dictionary availability. |
| Settings Reading | Partially migrated | Appearance, font, line height, width, layout, highlighting, automatic actions, word inspector, Chinese study and preview. |
| Settings Voice | Partially migrated | Natural/system voices, pronunciation and playback preview. |
| Settings Discover and Podcasts | Partially migrated | Level, content sources and Gemini setup/test. |
| Settings AI and Online videos | Implemented | Local model rows and downloads, online provider/connection and credential state, model routing, GPU settings on Windows, playback preferences. |
| Settings Backup, Storage and LingQ | Partially migrated | Destination, scope, snapshot/restore, sizes, media cleanup, archive/import, connection and error states. |
| Settings About and native About panel | Partially migrated | Version, help, guide, release notes, license, replay and application branding. |
| Onboarding | Functionally verified | Interface language, welcome, profile, study languages, local AI, recovery, navigation, finish and small windows. |
| Guide, release notes and shortcuts | Implemented | Shared modal title, dismissal, Tab order, previous/next, guide examples, release links and shortcut groups. |
| Lesson and source preview | Partially migrated | Preview, native/external open, add as lesson, media transport, load or provider failure, close and Escape. |
| Tour | Partially migrated | Intro replay, each pointer-anchored prompt, keyboard skip, previous/next, exit and completion. |
| Notifications, queue and native dialogs | Partially migrated | Toast and undo, queued import detail, progress/cancel/retry, picker and Save dialogs, confirmation and error states. |
| Application artwork | Visually verified | The packaged icon was inspected in Finder and the macOS Dock. Verify the About surfaces with the final bundle. |

## Native baseline

The bundled `Milah.app` opened on macOS 27.0 with `MILAH_GLASS_MODE=liquid` and a fresh fixture from `npm run sample-data` containing eight lessons and 18 terms. Navigated the Library, Vocabulary, Training, Lightning cards, Progress, Playlists, Discover, Chat, Settings and Import through the rendered dock and controls. Captures and accessibility trees are under `/tmp/milah-migration.PZ18E5/`. Existing repository captures have a separate history. Confirmed inherited illustration tiles in General, a large decorative streak hero, promotional Chat empty-state copy and glow, and lingering decorative treatment in Discover.

## Settings and artwork batch

Inspected General in the packaged WKWebView in light appearance and at 980 × 640 in dark appearance. Switched appearance using the new shared control and opened Profile from the category list. The original walkthrough also opened each Settings subsection. The update replaces decorative category transitions and illustrated theme cards with regular settings rows. Onboarding and the packaged icon have separate native checks in progress.

The full onboarding path reached the first lesson using a synthetic French profile at 980 × 640. Backup discovery opened a synthetic snapshot. Restore completion and model downloading have separate coverage. Finder and the Dock displayed the new artwork.

## Specific interaction coverage

| Surface | Native evidence | Additional states |
| --- | --- | --- |
| Reader and lookup | Opened the synthetic French book, clicked `carnet`, observed `notebook` and `Translated on your Mac`, switched theme, resized to 980 × 640, docked the inspector and opened Display. | The browser workflow covers imported multi-page reading, rapid lookup, saved status and resume through reload. The native local lookup used a cold cache. |
| Audio and video | Started and paused a silent local clip, changed speed, opened the video stage, played synthetic video, closed the stage and restored it. | Network video, live caption availability and external playback have separate service requirements. |
| Vocabulary and drill | Opened Vocabulary, selected Known, started a drill, revealed and graded a card and observed `2 / 4`. Opened the empty Lightning cards state. | The final 980 × 640 build put Reveal and Known above the dock, and pressing both advanced the drill to `2 / 4`. A populated Lightning cards review remains to exercise. |
| Progress | Changed the daily goal to 20 minutes, switched period to Week and changed appearance in a 980 × 640 window. | A menu could extend over the dock in the earlier build. Updated placement reserves the dock area. |
| Playlists | Opened a populated playlist through its row and opened Add lessons. | Created a disposable playlist, added a chapter and toggled repeat. Rename and drag reordering have separate coverage. |
| Settings | Opened every category in the baseline. Exercised appearance, search and Profile in the new native window. | The model and backup providers have sign-in, download, restore and unavailable branches. Check them with disposable fixtures or the required test credentials. |

## Packaged build and captures

The final local bundle is `src-tauri/target/release/bundle/macos/Milah.app`. `codesign --verify --deep --strict` passed. The bundle identifier is `com.raphaelbenjamin.milah` and the packaged ICNS matches the tracked asset.

- [Native before-and-after comparison](docs/milah/screenshots/migration/native-comparison.jpg)
- [Native Reader, lookup and playback](docs/milah/screenshots/migration/native-reader.jpg)
- [Finder icon](docs/milah/screenshots/migration/finder-icon.png) and [Dock icon](docs/milah/screenshots/migration/dock-icon.png)

Native Chat returned a local reply to “Translate carnet.” The Import sheet rendered all five sources in WKWebView. The browser workflow verified creating a text lesson and reopening it at the saved page. The native text-entry automation did not create its fixture, so native creation remains open. The browser preview also captured 16 views on the final source revision. Source preview, the guided tour, completed backup restore, account and provider operations, and the remaining per-control checks are open.

## Reconstruction sequence · 2 December 2026

The fresh synthetic walkthrough starts with Library and follows the learning loop. The proposals below are the next design decisions to verify on each route. The proposed Library implementation was subsequently suspended and preserved on `codex/library-reconstruction-paused` at `ccf3a7f`. The authoritative Library uses the compact resume card, glass filter toolbar and uniform 3:4 containers.

| Order | Surface | Current friction and proposed composition |
| --- | --- | --- |
| 1 | Library | The full-width controls dominate a tiny resume thumbnail. Give the open chapter or listening position a readable title and a direct action. Keep recent titles within reach, then present the complete collection with type-specific artwork. Search and selection should give their space back to the results. |
| 2 | Reader and lookup | Keep the paper, language-aware typography, approved learning colors and media transport. The current short lesson leaves its page controls far away, and the historical panel screenshot exercises a floating card. Test a long annotated lesson, pinned and floating lookup, and viewport edges together before changing the inspector. |
| 3 | Training | Drill settings and per-level maintenance occupy the first screen. Lead with the next practice session, carry its scope into the drill, and disclose voice, examples and batch maintenance alongside the relevant vocabulary. |
| 4 | Vocabulary | The table supports scanning, but examples and individual status actions compete in every row. Keep search and filters immediately available, put full context, audio and editing in the selected term detail. |
| 5 | Playlists | A small play target, queue status and an overflow menu share a flat row. Lead with the current queue and its next lesson. Make reorder, repeat and series controls local to the opened playlist. |
| 6 | Progress | Streak, daily goal, four counters and a chart compete for attention. Pair today's goal with the activity that contributed to it, then use one period control for historical detail. |
| 7 | Discover | Search, sources, result filters and provider loading occupy several horizontal bands. Separate entering a query from refining its results and give provider failures local retry. |
| 8 | Import and preview | Format tabs precede every entry path. Accept the clipboard, dropped file or text at entry, retain the explicit type chooser and reveal only its required settings before review. |
| 9 | Chat | Inspect a conversation with streaming, retry and an attachment before restructuring. Prioritize returning to the thread and composing the next message. Keep provider actions beside the affected response. |
| 10 | Settings and first run | Keep the category list and native file dialogs. Check reading preferences with a live sample and separate setup guidance from maintenance, recovery and model downloads. |

Native material is applied to the window in `src-tauri/src/lib.rs` with `apply_liquid_glass` and a vibrancy fallback. The dock uses WebKit-rendered controls within that window. Collection text, artwork and selection stay in React so the same item, focus and keyboard state serves gallery and list. Native window chrome and file pickers remain appropriate AppKit boundaries.

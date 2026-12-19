# Discover on desktop

Italian, Spanish and Hebrew open on Podcasts. More keeps the existing feed and filters. Other languages start on the existing feed. Search and preview remain available.

The catalog in `src/views/discover/catalog.json` records public YouTube channel or playlist IDs, publisher IDs and up to four initial uploads per source. For each new entry, verify ownership and inspect actual full episodes. Leave the ID absent when only clips or ambiguous matches are available. YouTube can translate titles and the flat listing gives approximate dates. A duration floor and title checks reduce clips but cannot guarantee editorial completeness.

Opening a show requests up to 30 entries. Followed shows refresh on visits after six hours. One older recommendation source rotates per visit when background discovery is enabled. Discover keeps the last successful listing, small artwork when available, source lookups and vocabulary snapshots in the profile’s disposable discover.db. The language setting discover_follows_LANG stores explicit choices separately. A false value prevents automatic refollow.

A successful YouTube media job triggers source recovery. Explicit playlist links and verified episode IDs take precedence over a channel. Library recovery runs when Podcasts opens, with up to eight unresolved YouTube video lookups per visit when background discovery is on. A standalone video outside a playlist’s recent window may only resolve to a channel. Original lessons remain unchanged. Audio-only external feeds are outside this catalog.

The plus button queues one audio import with YouTube captions. There is no automatic transcription fallback. Check vocabulary retrieves the selected language track, counts known word occurrences and distinct unfamiliar keys, and omits ignored words. The estimate is a snapshot. Select it again to refresh after learning more words. Difficulty describes estimated coverage, not a certified language level.

Run `node --test scripts/discover-{shows,feed}.test.mjs` and `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline -- discover captions link::tests`. The ignored stories_live test needs network access and yt-dlp on PATH. It downloads one episode into a disposable directory and removes it afterward.

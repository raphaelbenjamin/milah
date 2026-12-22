# Discover on desktop

Edit [podcasts.json](../../src/catalog/podcasts.json) to change the collection. One show occupies one record per editorial identity. Combine platforms on that record. Multiple shows on a publisher channel need distinct playlists. Keep IDs stable because settings and metadata caches use them.

- Use a YouTube UC channel ID or PL playlist ID as `id` when available. Set `channel` to the publisher UC ID. Verify that uploads are full episodes for the intended series. Store only a small sample in `episodes` with video ID, title, duration in seconds, publication Unix time (0 when unknown) and optional views.
- For audio-only shows use a unique stable key. Add the verified HTTPS `rss` with audio enclosures and any verified `apple`, `spotify` or `official` links. The native feed allowlist compiles from the same file. Rebuild after changes.
- Set `lang` to the listening language, `spoken` for additional languages, `name`, `publisher`, `topic`, approximate CEFR `difficulty`, and `learner` for teaching content. Choose one `category` from language, world, knowledge, stories or life. `personal` records provenance only. Use `review` for uncertain matches. Omit unverified URLs. Use publisher art or a supplied tile in public/podcast-covers. That directory requires explicit Git staging.
- Run `node --test scripts/discover-{shows,feed}.test.mjs` for catalog invariants, ranking and playlist parsing.

## Listening workflow

Select a language and open Discover → Podcasts. Browse stays grouped. Favorites use explicit choices only. Old custom follows remain available in My sources. Add YouTube playlist accepts a public or unlisted HTTPS playlist or video link containing a PL list ID. A matching catalog entry opens directly. Account-only lists and private videos are unsupported. No account sync.

Opening a show reads metadata. Up to two stale cached favorites may refresh with background discovery enabled. YouTube lists request 30 entries initially and up to 200 on archive load. Short clips under three minutes, trailers and unavailable videos are filtered. Most viewed sorts loaded episodes with reported counts first. Counts may be rounded. RSS exposes the publisher’s available archive and has no comparable view count. Platform-only links open externally. Import and caption analysis require explicit episode actions.

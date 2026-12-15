<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="112" alt="Milah glass book icon">
</p>

<h1 align="center">Milah</h1>
<p align="center"><strong>Learn a language with the books, podcasts and videos you already love.</strong></p>
<p align="center">
  <a href="https://github.com/raphaelbenjamin/milah/releases/download/milah-v2.0.60/Milah-2.0.60-macOS-arm64.zip"><strong>Download Milah for Mac</strong></a>
  · <a href="#install-on-your-mac">Installation</a>
  · <a href="https://github.com/raphaelbenjamin/milah/releases/tag/milah-v2.0.60">Release notes</a>
</p>
<p align="center">Apple silicon · macOS 13 or later · Version 2.0.60</p>

You're halfway through a French mystery when you stumble over *carnet*. Click it and the meaning appears right there in the sentence. Mark it for practice, close the definition and get back to the story. When the word turns up in another chapter, Milah remembers it.

![Milah in dark mode showing the meaning of carnet in a French story](docs/milah/tour/reader.png)

## Start with something you want to finish

Paste a paragraph, open an EPUB or PDF, or bring in a web article. Prefer listening? Import a podcast episode, a YouTube link or a recording. Follow the highlighted words as the audio plays, then jump back to hear a difficult line again.

![The Import window showing text, links, files, audio, video and podcasts](docs/milah/tour/import.png)

## Read at your own pace

**See what you know.** Blue marks new words and amber marks words you're learning. Known words blend into the page. Open a word or select a phrase to see how it works in context. Ask the tutor about a verb form or why a particular translation fits.

**Change languages without changing tools.** Read Hebrew from right to left with vowel marks, look up Chinese words with pinyin, or explore a French contraction in the sentence where you found it.

![Hebrew text with a right-to-left word lookup and pronunciation](docs/milah/tour/reader-hebrew-rtl.png)

## Turn a chapter into practice

Find a word in Vocabulary and revisit the sentence where you met it. Practice with typed answers, retry the ones you missed, or pick a topic and level in Training. Progress shows your reading time, listening time and new words over time.

![Training with level filters and vocabulary grouped by difficulty](docs/milah/tour/training.png)

## Choose where the work happens

Milah stores your library and learning progress on your Mac. You can read imported material and use installed dictionaries offline. Download local models for transcription, translation and chat, or connect an online provider such as ChatGPT. Online features send relevant content to the provider you choose and may require an account or paid plan.

## Install on your Mac

1. [Download the Apple silicon ZIP](https://github.com/raphaelbenjamin/milah/releases/download/milah-v2.0.60/Milah-2.0.60-macOS-arm64.zip) and double-click it to unpack it.
2. Drag **Milah.app** into **Applications** and open it. This build is ad hoc signed and has not been notarized by Apple. macOS may block the first launch.
3. Choose a language and open **Import**. For a quick first lesson, paste a few lines from an article and click a word you're curious about.

The [release page](https://github.com/raphaelbenjamin/milah/releases/tag/milah-v2.0.60) includes a SHA-256 checksum. Install updates manually from GitHub.

<details>
<summary>Build from source</summary>

On an Apple silicon Mac, install Node.js, Rust via rustup, CMake and the Xcode Command Line Tools. From the repository root, run

```sh
npm ci
npm run app:build -- --bundles app
```

The build includes the Whisper sidecar and produces `src-tauri/target/release/bundle/macos/Milah.app`. For a browser preview with mock data, run `npm run dev` and open `http://localhost:1429`.

To try the native build with a disposable profile, run

```sh
MILAH_DATA_DIR="$(mktemp -d)" src-tauri/target/release/bundle/macos/Milah.app/Contents/MacOS/milah
```

</details>

## License

Milah is licensed under the [GNU GPL v3.0 or later](LICENSE). See [third-party licenses](THIRD_PARTY_LICENSES.md) for fonts, dictionaries, libraries and models.

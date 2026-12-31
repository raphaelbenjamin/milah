<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="104" alt="Milah icon">
</p>
<h1 align="center">Milah</h1>
<p align="center"><strong>Learn a language with the books you keep meaning to read<br>and the podcasts you already listen to—on Mac and iPhone.</strong></p>
<p align="center">
  <a href="https://github.com/raphaelbenjamin/milah/releases/download/milah-v2.0.60/Milah-2.0.60-macOS-arm64.zip"><strong>↓ Download for Mac</strong></a>
  &nbsp; · &nbsp; <a href="#first-launch--guided-tour">First launch</a>
  &nbsp; · &nbsp; <a href="#read-on-your-iphone">iPhone sync</a>
  &nbsp; · &nbsp; <a href="#settings-explained">Settings guide</a>
  &nbsp; · &nbsp; <a href="#install">Install</a>
</p>
<p align="center"><sub>Apple silicon &nbsp; · &nbsp; macOS 13+ &nbsp; · &nbsp; Installable iPhone PWA &nbsp; · &nbsp; 33 languages &nbsp; · &nbsp; Free and open source</sub></p>

![Milah Library on macOS with Liquid Glass dock, curated book covers, and Continue Reading bar](docs/milah/tour/mac-library.webp)

**Seven minutes to spare?** Open a book, article, or podcast episode and see which words are new before you press play. Tap any word for its exact meaning in the sentence, listen along with synchronized word highlighting, and let Milah remember every word you learn—on your Mac and on your iPhone.

---

## Read with meaning in context

Every word carries a quiet color signal: **blue** for new words, **amber** for words you’re learning, and **plain ink** once you know them. Tap a word for an instant offline dictionary entry plus a contextual AI translation, or drag across several words for an entire expression.

Switch effortlessly between **Light**, warm **Paper**, and true **OLED Dark** themes, with full support for Mandarin pinyin, Hebrew right-to-left vowel marks (niqqud), and European contractions.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/mac-reader-paper.webp"><img src="docs/milah/tour/mac-reader-paper.webp" alt="Milah Reader on macOS in Warm Paper theme with French contextual word lookup"></a>
      <br><strong>Warm Paper Reader</strong><br>
      Distraction-free prose with floating or docked contextual lookup, inline glosses, and one-click Learning/Known tracking.
    </td>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/mac-reader-chinese.webp"><img src="docs/milah/tour/mac-reader-chinese.webp" alt="Milah Reader on macOS in OLED Dark theme reading Mandarin with contextual translation"></a>
      <br><strong>OLED Dark &amp; Mandarin study</strong><br>
      Automatic Chinese word segmentation, contextual pinyin, inline meanings beneath words, and AI Tutor notes.
    </td>
  </tr>
</table>

---

## Read on your iPhone

Take your Mac library anywhere with Milah’s installable **iPhone & mobile web app**—no App Store or Xcode required. Books, preloaded contextual translations, Mandarin pinyin, vocabulary colors, and reading position sync automatically and work **completely offline**.

![Milah on iPhone showing Library, Warm Paper Reader, OLED Dark Mandarin Reader, and Appearance Settings](docs/milah/tour/ios-showcase.webp)

### Connect your iPhone in 3 easy steps

Milah syncs privately through **your own free Cloudflare account** (no third-party servers, no credit card, and your API keys never leave your Mac):

1. **Run the 2-minute setup wizard** from the Milah folder:
   ```sh
   npm run mobile:setup
   ```
   It creates your private database, generates a secret sync token, deploys your personal iPhone web app, and links your Mac automatically.
2. **Scan the QR code in Milah on your Mac:** Open **Settings → Data & About → Backup & sync** and point your **iPhone Camera** at the QR code (or AirDrop the one-tap pairing link). Safari pairs and syncs automatically—zero typing.
3. **Add to Home Screen:** In Safari, tap **Share → Add to Home Screen** for a full-screen offline reading app.

→ Full step-by-step instructions (including local Wi-Fi preview and native Xcode builds): **[iPhone Sync Setup Guide](docs/mobile-sync.md)**

---

## First launch & guided tour

New to Milah? Everything is designed to feel effortless from the very first minute:

1. **Welcome & language picker:** Pick one or more of 33 languages. Each gets its own library, offline dictionary, and starter story.
2. **Choose your AI (or skip for now):** Offline dictionaries work immediately. Sign in with **ChatGPT Plus/Pro** (no API key needed) or download a free local **Qwen3.5** model to run 100% offline.
3. **Minimalist 1-minute interactive tour:** Milah opens your first story and calmly walks you through word colors, tapping a word, `Aa` themes, synced audio, finishing a page, importing content, and Settings. You can replay the tour anytime in **Settings → Data & About → About**.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/mac-onboarding.webp"><img src="docs/milah/tour/mac-onboarding.webp" alt="Milah Welcome onboarding screen"></a>
      <br><strong>Clean first-open welcome</strong><br>
      Pick your languages, choose ChatGPT Plus or free offline AI, or restore an existing backup in seconds.
    </td>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/mac-tutorial.webp"><img src="docs/milah/tour/mac-tutorial.webp" alt="Milah minimalist 8-step Liquid Glass guided tour inside a lesson"></a>
      <br><strong>Minimalist 8-step walkthrough</strong><br>
      Calm Liquid Glass cards highlight each core feature right inside your first story—skip or replay anytime.
    </td>
  </tr>
</table>

---

## Practice & watch your progress grow

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/mac-training.webp"><img src="docs/milah/tour/mac-training.webp" alt="Milah Training view grouping saved vocabulary by CEFR level with example sentences"></a>
      <br><strong>Focused vocabulary drills</strong><br>
      Review words you marked as Learning grouped by level (A1–C1), complete with context sentences and audio.
    </td>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/mac-progress.webp"><img src="docs/milah/tour/mac-progress.webp" alt="Milah Progress view showing streak, daily goal, words read, and listening time"></a>
      <br><strong>Daily momentum</strong><br>
      Track reading time, listening minutes, daily streak goals, and your growing Known word count across each language.
    </td>
  </tr>
</table>

---

## Settings, explained

Click the **Settings** icon in the top-right corner anytime. Every setting is organized into five clean categories:

| Category | What lives here |
| --- | --- |
| **General** | **Appearance & layout** (Auto / Light / Paper / Dark theme, Library gallery or list view), **Learning** (auto-translate sentence, auto-pronounce, Mandarin pinyin rules, auto-mark blue words Known on page completion), and **Profile**. |
| **Languages & Voice** | Add or switch between **33 languages** (each with offline dictionaries), download the offline **Supertonic natural voice**, or choose macOS system voices. |
| **Content & Import** | Configure **Discover** daily feeds and level estimates (A1–C1), custom **AI Podcasts** (Gemini), **Online videos** (YouTube/Dailymotion browser cookies & yt-dlp), and **LingQ** import. |
| **AI & Models** | Connect **ChatGPT Plus/Pro**, **DeepSeek**, **Gemini**, **Claude**, **OpenAI API**, **OpenRouter**, or **Ollama/LM Studio**, or download free offline local models (**Qwen3.5** for translation/chat and **Whisper / Qwen3-ASR / Parakeet** for audio transcription). Route each feature independently. |
| **Data & About** | **Sync with your iPhone** (one-scan QR code & pairing link), **Automatic backup** (iCloud Drive, Dropbox, Google Drive, OneDrive, or local folder), **Storage** media compression, **Guided tour** replay, and keyboard shortcuts (`⌘/`). |

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/mac-settings-sync.webp"><img src="docs/milah/tour/mac-settings-sync.webp" alt="Milah Settings Data & About showing Sync with your iPhone and live QR code"></a>
      <br><strong>iPhone Sync &amp; Backups</strong><br>
      Scan one QR code to connect your iPhone, or turn on automatic iCloud / cloud folder backups.
    </td>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/mac-settings-ai.webp"><img src="docs/milah/tour/mac-settings-ai.webp" alt="Milah Settings AI & Models showing ChatGPT Plus and per-feature model routing"></a>
      <br><strong>Flexible AI &amp; Offline Models</strong><br>
      Use ChatGPT Plus, your own API provider, or 100% private on-device models—mix and match per task.
    </td>
  </tr>
</table>

---

## Install

1. [Download Milah 2.0.60 for Apple silicon](https://github.com/raphaelbenjamin/milah/releases/download/milah-v2.0.60/Milah-2.0.60-macOS-arm64.zip) and unzip the archive.
2. Drag **Milah.app** into **Applications** (requires macOS 13 or later). Because this open-source build is ad-hoc signed and not notarized by Apple, right-click **Milah.app → Open** on the first launch (or allow it in **System Settings → Privacy & Security**).
3. Follow the 30-second welcome flow, read through the minimalist interactive tour, and click **+ Import** (or drop any EPUB, PDF, audio/video file, or YouTube link anywhere in the window).

The [release page](https://github.com/raphaelbenjamin/milah/releases/tag/milah-v2.0.60) includes a SHA-256 checksum.

---

## Questions

<details>
<summary><strong>What can I bring into Milah?</strong></summary>

Import **EPUBs, PDFs, web articles, pasted text, podcast episodes, YouTube links, and local audio or video files**. Whisper transcribes audio and video privately on your Mac and aligns every word with playback.

</details>

<details>
<summary><strong>Can I learn more than one language?</strong></summary>

Yes—Milah supports **33 languages**. Switch languages anytime from the bottom dock. Vocabulary, progress, and libraries are tracked separately per language, with native support for right-to-left Hebrew with vowel marks, Mandarin word segmentation and pinyin, and French/Italian contractions.

</details>

<details>
<summary><strong>Do I need a subscription or an internet connection?</strong></summary>

No. Offline dictionaries work out of the box, and you can download free local models (**Qwen3.5**, **Whisper**, **Supertonic**) to translate, transcribe, chat, and listen completely offline. Connecting ChatGPT Plus/Pro or another online provider is completely optional.

</details>

<details>
<summary><strong>How do I build Milah from source?</strong></summary>

On an Apple silicon Mac with Node.js, Rust, CMake, and Xcode Command Line Tools installed:

```sh
npm ci
npm run app:build -- --bundles app
```

The build produces `src-tauri/target/release/bundle/macos/Milah.app` including the Whisper sidecar. Run `npm run dev` for a quick browser preview with sample data, `npm run mobile:setup` to set up your private iPhone web app, or see the [iOS build guide](docs/ios.md) for native Xcode device installs.

</details>

---

<p align="center"><a href="LICENSE">GPL-3.0-or-later</a> &nbsp; · &nbsp; <a href="THIRD_PARTY_LICENSES.md">Third-party licenses</a> &nbsp; · &nbsp; <a href="docs/mobile-sync.md">iPhone sync guide</a> &nbsp; · &nbsp; <a href="https://github.com/raphaelbenjamin/milah/issues">Report an issue</a></p>

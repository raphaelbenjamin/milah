<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="104" alt="">
</p>
<h1 align="center">Milah</h1>
<p align="center"><strong>Learn a language with the books you keep meaning to read<br>and the podcasts you already listen to.</strong></p>
<p align="center">
  <a href="https://github.com/raphaelbenjamin/milah/releases/download/milah-v2.0.60/Milah-2.0.60-macOS-arm64.zip"><strong>↓ Download for Mac</strong></a>
  &nbsp; · &nbsp; <a href="#install">Install</a>
  &nbsp; · &nbsp; <a href="#questions">FAQ</a>
  &nbsp; · &nbsp; <a href="https://github.com/raphaelbenjamin/milah/releases/latest">Release notes</a>
</p>
<p align="center"><sub>Apple silicon &nbsp; · &nbsp; macOS 13+ &nbsp; · &nbsp; 33 languages &nbsp; · &nbsp; Free and open source</sub></p>

![Milah’s Italian library with books, podcast episodes, video and reading progress](docs/milah/tour/library.webp)

**Seven minutes to spare?** Open a podcast episode and see how many words are new to you before you press play. Follow the transcript, look up a phrase, then hear it again in the speaker’s own voice. The next time you open a book in the same language, Milah remembers the words you’ve learned.

## What does it mean *here*?

In Mandarin, **一定** means “definitely.” Add one character and **不一定** means “not necessarily.” Click a word to see how the whole expression works in the sentence. Keep pronunciation, related phrases and translations beside the page, or hide the panel and keep reading.

![Chinese Reader with inline meanings, pinyin, a contextual explanation of 不一定 and synchronized audio](docs/milah/tour/chinese.webp)

## From a first listen to a familiar word

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/italian.webp"><img src="docs/milah/tour/italian.webp" alt="Looking up granchi in an Italian podcast transcript"></a>
      <br><strong>Listen at your own pace</strong><br>
      Slow down a tricky passage or speed through familiar material. Mark a word as Learning and spot it again in amber.
    </td>
    <td width="50%" valign="top">
      <a href="docs/milah/tour/training.webp"><img src="docs/milah/tour/training.webp" alt="Italian vocabulary grouped by level with example sentences"></a>
      <br><strong>Choose what to practice</strong><br>
      Filter your saved vocabulary by level. Pick individual words, complete sentences or a mix of both for your next drill.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <a href="docs/milah/tour/review.webp"><img src="docs/milah/tour/review.webp" alt="A review card explaining ha nevicato with an example and audio"></a>
      <br><strong>Hear the difference</strong><br>
      Try to recall <em>nevicato</em>. Reveal the answer, hear the sentence and see why <em>ha nevicato</em> means “it snowed.”
    </td>
    <td valign="top">
      <a href="docs/milah/tour/progress.webp"><img src="docs/milah/tour/progress.webp" alt="Progress showing listening time, vocabulary milestones and an activity calendar"></a>
      <br><strong>See what’s changing</strong><br>
      Compare reading and listening time across the month. See how many words you know and how close you are to your next milestone.
    </td>
  </tr>
</table>

## Install

1. [Download Milah 2.0.60 for Apple silicon](https://github.com/raphaelbenjamin/milah/releases/download/milah-v2.0.60/Milah-2.0.60-macOS-arm64.zip) and unzip the archive.
2. Drag **Milah.app** into **Applications**. The app requires macOS 13 or later. This build is ad hoc signed and hasn’t been notarized by Apple, so macOS may block the first launch.
3. Choose a language, select **Import** and paste a paragraph or a YouTube link. Click a word to try your first lookup.

The [release page](https://github.com/raphaelbenjamin/milah/releases/tag/milah-v2.0.60) includes a SHA-256 checksum. Updates are manual.

## Questions

<details>
<summary><strong>What can I bring into Milah?</strong></summary>

Import EPUBs, PDFs, web articles, pasted text, podcast episodes, YouTube links and local audio or video files. Whisper can transcribe recordings on your Mac and align the words with playback.

</details>

<details>
<summary><strong>Can I learn more than one language?</strong></summary>

Yes. Switch languages from the dock. Milah tracks vocabulary separately for each language. The Reader supports right-to-left Hebrew with vowel marks, Chinese word segmentation and pinyin, and French contractions.

<img src="docs/milah/tour/languages.webp" width="580" alt="Language choices and offline dictionary availability">

</details>

<details>
<summary><strong>Do I need a subscription or an internet connection?</strong></summary>

You can read imported material and use installed dictionaries offline without a subscription. Download local models for transcription, translation and chat. Fetching online material and downloading models requires a connection.

If you prefer, connect ChatGPT or another provider for specific tasks. For example, keep word lookups on your Mac and use an online model for longer explanations. Online features send relevant content to your chosen provider and may require a paid plan.

<img src="docs/milah/tour/models.webp" width="640" alt="Choosing local or online models separately for translation, chat and tutor explanations">

</details>

<details>
<summary><strong>How do I build it myself?</strong></summary>

On an Apple silicon Mac with Node.js, Rust, CMake and Xcode Command Line Tools installed, run the following from the repository root.

```sh
npm ci
npm run app:build -- --bundles app
```

The build produces `src-tauri/target/release/bundle/macos/Milah.app` and includes the Whisper sidecar. Run `npm run dev` for a browser preview with mock data. See the [iOS build guide](docs/ios.md) for device testing.

</details>

---

<p align="center"><a href="LICENSE">GPL-3.0-or-later</a> &nbsp; · &nbsp; <a href="THIRD_PARTY_LICENSES.md">Third-party licenses</a> &nbsp; · &nbsp; <a href="https://github.com/raphaelbenjamin/milah/issues">Report an issue</a></p>

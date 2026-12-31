# Connect Milah to Your iPhone

Milah includes an installable **iPhone & mobile web app** that brings your Mac library—books, chapters, preloaded contextual translations, Mandarin pinyin, vocabulary colors, and reading progress—into your pocket for **offline reading** and **Lantern read-aloud**.

Every edit you make on your iPhone (tapping words, marking Learning/Known, pinning glosses, finishing chapters) syncs back to your Mac automatically.

![Milah on iPhone: Library, Paper Reader, OLED Dark Mandarin Reader, and Appearance Settings](milah/tour/ios-showcase.webp)

---

## Option 1: Private Cloud Sync (Recommended — Free, Works Anywhere)

Runs on **your own free Cloudflare account** (Workers + D1 free tier, no credit card or subscription required, no Xcode or App Store needed). Takes about **2 minutes**.

### Privacy guarantees
- **Your data stays yours:** Books, glosses, and vocabulary sync strictly through your own private Cloudflare Worker protected by a 64-character secret token.
- **Keys never leave your Mac:** Your ChatGPT login, API keys, and local AI models stay on your Mac only.
- **Zero-typing QR pairing:** Pairing links use the client-only URL hash (`#pair=...`), which browsers never send to servers or logs, and Milah clears it from the address bar immediately after connecting.

### Step 1 — Run the guided setup on your Mac

Clone or open the Milah repository in Terminal, install dependencies if you haven't already, and run:

```sh
npm ci
npm run mobile:setup
```

The interactive wizard handles everything for you:
1. Signs you in to your free Cloudflare account in your browser.
2. Creates your own private D1 database (`milah-mobile-sync`) and writes a gitignored `mobile-sync/wrangler.local.toml`.
3. Generates a strong random `MILAH_SYNC_TOKEN` and uploads it as a Cloudflare secret.
4. Builds the iPhone web app (`dist-mobile/`) and deploys your personal Worker.
5. Offers to save the connection directly into Milah on your Mac automatically.

### Step 2 — Scan the QR code on your iPhone

1. Open **Milah** on your Mac and go to **Settings → Data & About → Backup & sync**.
2. Under **Sync with your iPhone**, point your **iPhone Camera** at the QR code (or click **Copy pairing link** and AirDrop/send it to your iPhone).
3. Tap the link to open it in **Safari**—Milah pairs automatically and begins syncing your library with zero manual typing.

![Milah Mac Settings showing Sync with your iPhone and live QR code pairing](milah/tour/mac-settings-sync.webp)

### Step 3 — Add to your iPhone Home Screen

In Safari on your iPhone:
1. Tap the **Share** button (square with up arrow).
2. Tap **Add to Home Screen**, then tap **Add**.
3. Open **Milah** from your Home Screen for a full-screen, offline-ready reading experience.

> **Tip:** Open a book on your iPhone and tap **Download next 10 offline** before a flight or commute—your chapters and preloaded translations work with Airplane Mode turned on.

---

## Option 2: Same Wi-Fi Quick Preview (No Cloudflare Account)

If you want to try the mobile reader on your local Wi-Fi without creating a Cloudflare account:

```sh
npm run mobile:build
MILAH_SYNC_TOKEN="replace-with-any-16-plus-char-secret" npm run mobile:local
```

Then find your Mac's local IP (for example `http://192.168.1.42:8787`), enter it in Milah on your Mac under **Settings → Backup & sync → Edit connection**, and scan the QR code from your iPhone on the same Wi-Fi network.

---

## Option 3: Native iOS Build (Xcode + iCloud Drive)

If you prefer compiling the native Tauri iOS app via Xcode and syncing through iCloud Drive, see the [Native iOS Build Guide](ios.md).

---

## Troubleshooting

- **iPhone shows "No synced books yet":** On your Mac, open **Settings → Data & About → Backup & sync**, make sure **Sync with your iPhone** is toggled on, and click **Sync now**.
- **Want to paste the link manually instead of scanning the QR code?** On your iPhone, tap the **Settings** button in the top-right corner, open **Mac & iPhone sync**, and paste the pairing link into **Quick pairing link**—it fills your URL and token and connects in one tap.
- **Updating the iPhone app after pulling new code:** Run `npm run mobile:build && cd mobile-sync && npx wrangler deploy -c wrangler.local.toml`.

# Read on your iPhone

Milah’s iPhone web app keeps your books, prepared translations, vocabulary and reading position in sync with your Mac. Download chapters to read offline. Changes sync back when you reconnect.

**Already set up sync on your Mac?** [Pair your iPhone](#pair-your-iphone). Running setup again for the same connection replaces the private token and you’ll need to pair again.

## Set up sync on your Mac

You’ll need Milah on your Mac, a Cloudflare account to host your library and a few commands in Terminal. You only need to do this once.

1. Install the **LTS** version of [Node.js](https://nodejs.org/en/download).
2. On [Milah’s GitHub page](https://github.com/raphaelbenjamin/milah), choose **Code → Download ZIP**. Open the ZIP in Finder. This folder contains the setup tools, which are separate from the Mac app.
3. Open **Terminal**. Type `cd` followed by a space, drag the unzipped folder into Terminal and press Return.
4. Run these two commands in order. Wait for each one to finish.

```sh
npm ci
npm run mobile:setup
```

Sign in to Cloudflare when prompted. Press Return to accept the suggested name for your sync service. Setup creates a database and publishes the web app in your Cloudflare account. When asked to save the connection to Milah on your Mac, press Return for **Yes**.

**Keep the Terminal output, QR code and pairing link private.** Anyone with the link or QR code can access your synced library. Keep them out of screenshots and support requests.

## Pair your iPhone

1. On your Mac, open **Milah → Settings → Data & About → Backup & sync**. Make sure **Sync with your iPhone** is on.

   ![The Backup & sync tab in Milah’s Mac settings showing Sync with your iPhone](milah/tour/sync.webp)

2. Choose **Show QR**. Scan the code with your iPhone camera and open the link in Safari. You can also use **Copy pairing link** and AirDrop it to your own iPhone.
3. In Safari, tap **Share → Add to Home Screen → Add**. Open Milah from the Home Screen.

## Read offline

Open a book while connected and tap **Download next 10 offline**. The number may be smaller near the end of a book. Open a downloaded chapter before leaving Wi-Fi to check that it’s ready.

You can use the iPhone’s voice to read aloud. Syncing original lesson recordings requires separate Cloudflare R2 storage and works with compatible recordings only.

## If your books don’t appear

- **Milah asks to connect again.** On your Mac, choose **Copy pairing link**. On your iPhone, open Milah from the Home Screen and paste the link into **Settings → Mac & iPhone sync → Quick pairing link**.
- **Your library is empty.** On your Mac, choose **Sync now** under **Backup & sync**. Wait for the lesson count to update, then tap **Sync** on your iPhone.

<details>
<summary><strong>Developer options and updates</strong></summary>

**Update an existing deployment.** From the updated source folder containing your original `mobile-sync/wrangler.local.toml`, run the following to keep your current pairing.

```sh
npm run mobile:build
(cd mobile-sync && npx wrangler deploy -c wrangler.local.toml)
```

**Preview over local Wi-Fi.** Use disposable data on a trusted network. This preview uses unencrypted HTTP. From the source folder after `npm ci`, run the following commands and keep Terminal open.

```sh
npm run mobile:build
MILAH_SYNC_TOKEN="$(openssl rand -hex 32)"
printf '%s\n' "$MILAH_SYNC_TOKEN"
MILAH_SYNC_TOKEN="$MILAH_SYNC_TOKEN" npm run mobile:local
```

Under **Backup & sync → Edit connection**, enter your Mac’s local address with port 8787 (for example, `http://192.168.1.42:8787`) and the token printed above. Choose **Save & Connect** and scan the QR code on the same network. Stop the server with **Control-C** when you’re done.

For the native app, see the [iOS build guide](ios.md).

</details>

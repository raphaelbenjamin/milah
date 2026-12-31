# Milah for iPhone and iPad

There are two ways to read your Milah library on iPhone and iPad:

1. **Installable iPhone Web App (Recommended — no Xcode or App Store needed):** Syncs your books, preloaded translations, vocabulary colors, and reading progress over your own free Cloudflare account with one-scan QR pairing and full offline reading. See the **[iPhone Sync Setup Guide](mobile-sync.md)**.
2. **Native iOS App via Xcode (below):** Compiles the standalone native app directly to a connected device and syncs via iCloud Drive.

---

## Installing the Native iOS Build from Source

The Mac release and native iOS build are separate. To install on a device from source, install Xcode in Applications, sign in with an Apple account in Xcode, and connect your unlocked device. Trust the Mac and enable Developer Mode on the device if prompted.

Run [Install iOS.command](../scripts/Install%20iOS.command) on the Mac. It installs JavaScript dependencies if needed and runs the device installer. Free development signing may require reinstalling after seven days.

### Development Commands

From the repository root, run `npm ci` and choose a target:

| Command | Purpose |
| --- | --- |
| `node scripts/build-ios.mjs --check` | Check compilation without launching the app |
| `node scripts/build-ios.mjs --sim` | Develop in Simulator |
| `node scripts/build-ios.mjs --device` | Develop on a connected device |
| `node scripts/build-ios.mjs --install` | Install the standalone build |

The checked-in [Apple project](../src-tauri/gen/apple) includes custom native integration. Preserve its build settings and Swift bridge when updating Tauri—regenerating the project from scratch can overwrite them.

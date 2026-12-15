# Milah for iPhone and iPad

The Mac release and iOS build are separate. To install on a device from source, install Xcode in Applications, sign in with an Apple account in Xcode and connect your unlocked device. Trust the Mac and enable Developer Mode on the device if prompted.

Run [Install iOS.command](../scripts/Install%20iOS.command) on the Mac. It installs JavaScript dependencies if needed and runs the device installer. Free development signing may require reinstalling after seven days.

## Development

From the repository root, run `npm ci` and choose a target.

| Command | Purpose |
| --- | --- |
| `node scripts/build-ios.mjs --check` | Check compilation without launching the app |
| `node scripts/build-ios.mjs --sim` | Develop in Simulator |
| `node scripts/build-ios.mjs --device` | Develop on a connected device |
| `node scripts/build-ios.mjs --install` | Install the standalone build |

The checked-in [Apple project](../src-tauri/gen/apple) includes custom native integration. Preserve its build settings and Swift bridge when updating Tauri. Regenerating the project from scratch can overwrite them.

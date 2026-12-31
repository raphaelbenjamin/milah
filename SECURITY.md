# Sharing Milah safely

A pairing QR code or pairing link gives access to a sync account. Treat it as a password. Keep it out of screenshots, issue reports and chat. Share the app download or the repository URL. Keep your data folder, backups, local deployment files and Terminal output private.

If you suspect a credential was published, revoke or rotate it at the provider first. For mobile sync, replace the Worker secret and reconnect only your devices. Deleting the latest copy of a file leaves older commits and downloads accessible. Follow [GitHub’s sensitive data removal guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).

## Before publishing a Mac build

1. Review the staged changes, author and committer identities. Use a [GitHub no-reply address](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address) if you want to keep your personal address private. Check the full history with a redacting secret scanner and inspect images separately, including QR codes.
2. Build a clean checkout from a neutral path. Rust dependencies and native libraries can embed absolute paths even in optimized builds. Use a separate Cargo home for downloaded dependencies. On macOS with the default shell, the following example assumes a clean checkout under a temporary directory and the usual build prerequisites.

   ```sh
   npm ci
   (
     export CARGO_HOME="$PWD/.release-cargo"
     export RUSTFLAGS="--remap-path-prefix=$HOME=/build --remap-path-prefix=$PWD=/build"
     export CFLAGS="-ffile-prefix-map=$HOME=/build -ffile-prefix-map=$PWD=/build"
     export CXXFLAGS="$CFLAGS"
     npm run app:build -- --bundles app
   )
   python3 tools/check-public-mac.py src-tauri/target/release/bundle/macos/Milah.app
   ```

3. Package only the intended app and license files. Extract the ZIP to another empty directory and repeat the check on the extracted app. Supply the corresponding source and a SHA-256 checksum. The check covers file inventory, bundled dictionaries, home paths and code signature. It cannot certify the absence of secrets or replace Apple notarization.

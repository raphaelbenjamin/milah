#!/bin/bash
cd "$(dirname "$0")/.." || exit 1
LOG="$(pwd)/compilation-windows.log"
exec > >(tee "$LOG") 2>&1
source scripts/mac-env.sh

step "Build Milah for Windows"
node scripts/build-windows.mjs || fail "Windows build failed."
VERSION="$(node -p 'require("./package.json").version')"
SETUP="src-tauri/target/windows/x86_64-pc-windows-msvc/release/bundle/nsis/Milah_${VERSION}_x64-setup.exe"
mkdir -p Distribution
cp "$SETUP" Distribution/ || fail "Installer missing."
echo "Installer saved to Distribution/Milah_${VERSION}_x64-setup.exe"
open Distribution
read -n 1 -s -r -t 30 -p "You can close this window."

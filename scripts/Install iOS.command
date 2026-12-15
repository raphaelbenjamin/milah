#!/bin/bash
cd "$(dirname "$0")/.." || exit 1
LOG="$(pwd)/installation-iphone.log"
exec > >(tee "$LOG") 2>&1
echo "Installing Milah on your connected iPhone or iPad"
[ -d node_modules ] || npm install
node scripts/build-ios.mjs --install
read -n 1 -s -r -p "You can close this window."

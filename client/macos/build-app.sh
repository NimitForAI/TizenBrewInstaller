#!/bin/bash
# TBINSTALLER-1: wrap the pkg-built macOS binary into "TizenBrew Installer.app".
# Usage (from client/):  bash macos/build-app.sh dist/TizenBrewInstaller-macos-arm64 arm64
# Output: release/TizenBrew-Installer-macos-<arch>.zip  (contains the .app)
set -euo pipefail

BIN="${1:?path to the pkg macOS binary}"
ARCH="${2:?arm64 or x64}"
HERE="$(cd "$(dirname "$0")" && pwd)"
CLIENT="$(cd "$HERE/.." && pwd)"
VERSION="$(sed -n 's/.*version="\([0-9.]*\)".*/\1/p' "$CLIENT/config.xml" | awk 'NR==1')"
OUT="$CLIENT/release"
APP="$OUT/TizenBrew Installer.app"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

cp "$BIN" "$APP/Contents/MacOS/tizenbrew-installer"
chmod +x "$APP/Contents/MacOS/tizenbrew-installer"
cp "$HERE/launcher.sh" "$APP/Contents/MacOS/TizenBrewInstaller"
chmod +x "$APP/Contents/MacOS/TizenBrewInstaller"
sed "s/__VERSION__/${VERSION:-1.0.0}/g" "$HERE/Info.plist" > "$APP/Contents/Info.plist"

# App icon from client/icon.png (needs sips + iconutil, present on every macOS runner).
if command -v iconutil >/dev/null 2>&1; then
    SET="$OUT/AppIcon.iconset"
    rm -rf "$SET" && mkdir -p "$SET"
    for s in 16 32 128 256 512; do
        sips -z $s $s "$CLIENT/icon.png" --out "$SET/icon_${s}x${s}.png" >/dev/null
        sips -z $((s*2)) $((s*2)) "$CLIENT/icon.png" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
    done
    iconutil -c icns "$SET" -o "$APP/Contents/Resources/AppIcon.icns"
    rm -rf "$SET"
fi

# Ad-hoc signature so Apple Silicon will run it (not notarised: first open is right-click > Open).
codesign --force --deep --sign - "$APP"

(cd "$OUT" && ditto -c -k --keepParent "TizenBrew Installer.app" "TizenBrew-Installer-macos-${ARCH}.zip")
rm -rf "$APP"
echo "Built $OUT/TizenBrew-Installer-macos-${ARCH}.zip"

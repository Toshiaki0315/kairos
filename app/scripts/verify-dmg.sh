#!/bin/bash
# Mounts a KaiRos disk image read-only and checks that the app inside carries a valid ad-hoc
# signature, the KaiRos icon, and the ROS 2 resources the app needs on first start.
# Usage: scripts/verify-dmg.sh <path to .dmg>
set -euo pipefail

dmg="${1:?usage: verify-dmg.sh <path to .dmg>}"
mountpoint="$(mktemp -d)"
cleanup() {
  hdiutil detach "$mountpoint" -quiet || true
  rmdir "$mountpoint" 2>/dev/null || true
}
trap cleanup EXIT

hdiutil attach "$dmg" -readonly -nobrowse -mountpoint "$mountpoint" -quiet
app="$mountpoint/KaiRos.app"

[ -d "$app" ] || { echo "KaiRos.app is missing from $dmg" >&2; exit 1; }
[ -L "$mountpoint/Applications" ] || { echo "The Applications link is missing from $dmg" >&2; exit 1; }

codesign --verify --deep --strict "$app"
signature="$(codesign -dv "$app" 2>&1 | grep '^Signature=' || true)"
[ "$signature" = "Signature=adhoc" ] || { echo "Expected an ad-hoc signature, got: ${signature:-none}" >&2; exit 1; }

for resource in docker/docker-compose.yml docker/Dockerfile ros2_ws/src .dockerignore; do
  [ -e "$app/Contents/Resources/$resource" ] || { echo "Resource $resource is missing from KaiRos.app" >&2; exit 1; }
done

# The fuses (package.json: build.electronFuses) keep other programs from running their own code as
# KaiRos.app; a build that silently left them as Electron ships them must not be released.
fuses="$("$(dirname "$0")/../node_modules/.bin/electron-fuses" read --app "$app")"
for fuse in RunAsNode EnableNodeOptionsEnvironmentVariable EnableNodeCliInspectArguments; do
  grep -q "$fuse is Disabled" <<<"$fuses" || { echo "The fuse $fuse is not switched off in KaiRos.app" >&2; exit 1; }
done
for fuse in OnlyLoadAppFromAsar EnableEmbeddedAsarIntegrityValidation; do
  grep -q "$fuse is Enabled" <<<"$fuses" || { echo "The fuse $fuse is not switched on in KaiRos.app" >&2; exit 1; }
done

# electron-builder falls back to Electron's own icon (electron.icns) when build/icon.png is missing.
icon="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIconFile' "$app/Contents/Info.plist" 2>/dev/null || true)"
[ -n "$icon" ] && [ "$icon" != "electron.icns" ] || { echo "KaiRos.app uses the default Electron icon (${icon:-none})" >&2; exit 1; }
[ -f "$app/Contents/Resources/$icon" ] || { echo "The icon $icon is missing from KaiRos.app" >&2; exit 1; }

echo "OK: $(basename "$dmg") contains an ad-hoc signed KaiRos.app with its fuses set, its KaiRos icon and ROS 2 resources"

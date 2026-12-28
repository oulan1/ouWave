#!/usr/bin/env bash
set -euo pipefail

REPO="oulan1/ouWave"
API="https://api.github.com/repos/${REPO}/releases/latest"
TARGET="${OUWAVE_DIR:-$HOME/.local/share/ouWave}"

echo "ouWave updater -> checking ${REPO}..."
JSON="$(curl -fsSL -H "Accept: application/vnd.github+json" "$API")"
TAG="$(printf '%s' "$JSON" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
URL="$(printf '%s' "$JSON" | sed -n 's/.*"browser_download_url"[[:space:]]*:[[:space:]]*"\([^"]*\.zip\)".*/\1/p' | head -n1)"

if [[ -z "${URL}" ]]; then
  echo "No .zip asset found in latest release (${TAG})." >&2
  exit 1
fi

TMP_ZIP="$(mktemp /tmp/ouwave-XXXXXX.zip)"
TMP_DIR="$(mktemp -d /tmp/ouwave-XXXXXX)"
trap 'rm -f "$TMP_ZIP"; rm -rf "$TMP_DIR"' EXIT

echo "Installing ${TAG} into ${TARGET}..."
curl -fsSL "$URL" -o "$TMP_ZIP"
unzip -qo "$TMP_ZIP" -d "$TMP_DIR"
mkdir -p "$TARGET"
cp -Rf "$TMP_DIR"/. "$TARGET"/

echo "OK! ouWave updated to ${TAG} in ${TARGET}"
echo "Open chrome://extensions and click Reload on ouWave."

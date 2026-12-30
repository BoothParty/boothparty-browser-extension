#!/usr/bin/env bash
# Crée dist/boothparty-browser-extension-<version>.zip avec les seuls fichiers de l'extension.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(node -p 'JSON.parse(require("fs").readFileSync("manifest.json", "utf8")).version')
zip_path="dist/boothparty-browser-extension-$version.zip"

mkdir -p dist
rm -f "$zip_path"
zip -qr "$zip_path" manifest.json background.js options.html icons features -x '*.DS_Store'
echo "$zip_path"

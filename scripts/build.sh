#!/usr/bin/env bash
# Crée dist/boothparty-browser-extension-<version>.zip avec les seuls fichiers de l'extension.
# Usage : build.sh [version] (par défaut, celle de manifest.json)
set -euo pipefail
cd "$(dirname "$0")/.."

export VERSION="${1:-$(node -p 'JSON.parse(require("fs").readFileSync("manifest.json", "utf8")).version')}"
zip_path="$PWD/dist/boothparty-browser-extension-$VERSION.zip"
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT

cp -R manifest.json background.js options.html icons features "$staging/"
node -e '
  const fs = require("fs");
  const file = process.argv[1];
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  manifest.version = process.env.VERSION;
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
' "$staging/manifest.json"

mkdir -p dist
rm -f "$zip_path"
(cd "$staging" && zip -qr "$zip_path" . -x '*.DS_Store')
echo "$zip_path"

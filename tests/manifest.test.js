const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("tous les fichiers référencés existent", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const files = [
    manifest.background.service_worker,
    manifest.options_page,
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap((cs) => [...(cs.js || []), ...(cs.css || [])]),
    ...[...read("options.html").matchAll(/src="([^"]+)"/g)].map((m) => m[1]),
    ...[...read("background.js").matchAll(/import "\.\/([^"]+)"/g)].map((m) => m[1]),
  ];
  for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), `${file} est introuvable`);
});

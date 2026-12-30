// Affiche la version de la prochaine release : celle de manifest.json si elle est plus
// récente que le dernier tag, sinon le dernier tag avec son dernier chiffre augmenté de 1.

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const parse = (version) => version.split(".").map(Number);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

function nextVersion(manifestVersion, tags) {
  const latest = tags
    .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
    .map((tag) => parse(tag.slice(1)))
    .sort(compare)
    .at(-1);
  if (!latest || compare(parse(manifestVersion), latest) > 0) return manifestVersion;
  return [latest[0], latest[1], latest[2] + 1].join(".");
}

module.exports = { nextVersion };

if (require.main === module) {
  const root = path.join(__dirname, "..");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const tags = execFileSync("git", ["tag", "--list"], { cwd: root, encoding: "utf8" }).split("\n");
  console.log(nextVersion(manifest.version, tags));
}

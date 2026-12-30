const test = require("node:test");
const assert = require("node:assert/strict");
const { nextVersion } = require("../scripts/next-version.js");

test("version de la prochaine release", () => {
  assert.equal(nextVersion("1.0.0", []), "1.0.0");
  assert.equal(nextVersion("1.0.0", ["v1.0.0"]), "1.0.1");
  assert.equal(nextVersion("1.0.0", ["v1.0.10", "v1.0.9", "autre", ""]), "1.0.11");
  assert.equal(nextVersion("1.1.0", ["v1.0.10"]), "1.1.0");
  assert.equal(nextVersion("1.1.0", ["v1.0.10", "v1.1.0"]), "1.1.1");
});

const fs = require("node:fs");
const path = require("node:path");

const from = path.join(__dirname, "..", "tests", "fixtures");
const to = path.join(__dirname, "..", "dist-test", "tests", "fixtures");
fs.mkdirSync(to, { recursive: true });
for (const name of fs.readdirSync(from)) {
  fs.copyFileSync(path.join(from, name), path.join(to, name));
}

const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const from = path.join(root, "src");
const to = path.join(root, "dist", "src");

fs.mkdirSync(to, { recursive: true });
for (const name of ["index.html", "styles.css"]) {
  fs.copyFileSync(path.join(from, name), path.join(to, name));
}

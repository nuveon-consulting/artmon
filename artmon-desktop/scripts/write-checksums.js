const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const directory = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, "..", "release");
const names = fs
  .readdirSync(directory)
  .filter((name) => name !== "SHA256SUMS" && fs.statSync(path.join(directory, name)).isFile())
  .sort();
const lines = names.map((name) => {
  const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(directory, name))).digest("hex");
  return `${hash}  ${name}`;
});
if (lines.length === 0) {
  throw new Error(`No release files found in ${directory}`);
}
fs.writeFileSync(path.join(directory, "SHA256SUMS"), `${lines.join("\n")}\n`);

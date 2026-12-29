const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const desktopDir = path.join(__dirname, "..");
const repoRoot = path.join(desktopDir, "..");
const packagePath = path.join(desktopDir, "package.json");
const builderArgs = process.argv.slice(2);

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: desktopDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited with code ${result.status ?? "unknown"}`);
  }
}

const originalPackage = fs.readFileSync(packagePath);
try {
  run(process.execPath, [path.join(repoRoot, "scripts", "apply-gitversion.js")]);
  run("npm", ["run", "build"]);
  run(process.execPath, [path.join(__dirname, "write-update-feed.js")]);
  run("npx", ["electron-builder", ...builderArgs, "--publish", "never"]);
} finally {
  fs.writeFileSync(packagePath, originalPackage);
}

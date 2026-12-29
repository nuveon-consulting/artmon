const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const packagePath = path.join(root, "artmon-desktop", "package.json");

function runGitVersion(command, args) {
  return spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
  });
}

function readSemVer() {
  const attempts = [
    ["gitversion", ["--no-fetch", "--output", "json", "--show-variable", "SemVer"]],
    ["dotnet-gitversion", ["--no-fetch", "--output", "json", "--show-variable", "SemVer"]],
    ["dotnet", ["gitversion", "--no-fetch", "--output", "json", "--show-variable", "SemVer"]],
  ];
  const errors = [];
  for (const [command, args] of attempts) {
    const result = runGitVersion(command, args);
    if (result.error && result.error.code === "ENOENT") {
      continue;
    }
    if (result.status === 0) {
      const semVer = (result.stdout || "").trim();
      if (!semVer) {
        throw new Error("GitVersion returned an empty SemVer");
      }
      return semVer;
    }
    errors.push(`${command} exited with code ${result.status ?? "unknown"}`);
  }
  if (errors.length > 0) {
    throw new Error(`GitVersion failed: ${errors.join("; ")}`);
  }
  throw new Error("GitVersion is not available. Run ./scripts/setup-dev.sh");
}

const semVer = readSemVer();
const packageJson = JSON.parse(fs.readFileSync(packagePath, "utf8"));
packageJson.version = semVer;
fs.writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
process.stdout.write(`${semVer}\n`);

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
const packagePath = path.join(root, "artmon-desktop", "package.json");
const gitVersionArgs = ["--no-fetch", "--output", "json", "--show-variable", "SemVer"];

function runGitVersion(command, args) {
  return spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
  });
}

function gitVersionCommands() {
  const localTool = path.join(
    os.homedir(),
    ".dotnet",
    "tools",
    process.platform === "win32" ? "dotnet-gitversion.exe" : "dotnet-gitversion",
  );
  return ["gitversion", "dotnet-gitversion", localTool];
}

function readSemVer() {
  const errors = [];
  for (const command of gitVersionCommands()) {
    const result = runGitVersion(command, gitVersionArgs);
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
  const dotnet = runGitVersion("dotnet", ["gitversion", ...gitVersionArgs]);
  if (!(dotnet.error && dotnet.error.code === "ENOENT")) {
    if (dotnet.status === 0) {
      const semVer = (dotnet.stdout || "").trim();
      if (!semVer) {
        throw new Error("GitVersion returned an empty SemVer");
      }
      return semVer;
    }
    errors.push(`dotnet gitversion exited with code ${dotnet.status ?? "unknown"}`);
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

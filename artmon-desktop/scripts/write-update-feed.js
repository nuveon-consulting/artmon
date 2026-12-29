const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const outputPath = path.join(__dirname, "..", "build", "update-feed.json");

function firstNonEmpty(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

function normalizeServerUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Release server URL must be an https URL");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Release server URL must be an https URL");
  }
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new Error("Release server URL must not include a path");
  }
  return parsed.origin;
}

function normalizeRepository(value) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) {
    throw new Error("Release repository must be owner/repo");
  }
  return value;
}

function parseGitRemote(remote) {
  const trimmed = remote.trim().replace(/\.git$/, "");
  const httpsMatch = trimmed.match(/^https:\/\/([^/]+)\/([^/]+\/[^/]+)$/i);
  if (httpsMatch) {
    return { serverUrl: `https://${httpsMatch[1]}`, repository: httpsMatch[2] };
  }
  const sshMatch = trimmed.match(/^git@([^:]+):([^/]+\/[^/]+)$/);
  if (sshMatch) {
    return { serverUrl: `https://${sshMatch[1]}`, repository: sshMatch[2] };
  }
  const sshUrlMatch = trimmed.match(/^ssh:\/\/git@([^/]+)\/([^/]+\/[^/]+)$/i);
  if (sshUrlMatch) {
    return { serverUrl: `https://${sshUrlMatch[1]}`, repository: sshUrlMatch[2] };
  }
  throw new Error("Could not read the GitHub repository from the origin remote");
}

function readOriginRemote() {
  try {
    return execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: path.join(__dirname, "..", ".."),
      encoding: "utf8",
    });
  } catch {
    throw new Error("Set ARTMON_RELEASE_SERVER_URL and ARTMON_RELEASE_REPOSITORY, or add a git origin remote");
  }
}

function resolveReleaseProperties() {
  const serverUrl = firstNonEmpty(process.env.ARTMON_RELEASE_SERVER_URL);
  const repository = firstNonEmpty(process.env.ARTMON_RELEASE_REPOSITORY);
  if (serverUrl && repository) {
    return { serverUrl, repository };
  }
  if (serverUrl || repository) {
    throw new Error("Set both ARTMON_RELEASE_SERVER_URL and ARTMON_RELEASE_REPOSITORY");
  }
  return parseGitRemote(readOriginRemote());
}

const properties = resolveReleaseProperties();
const serverUrl = normalizeServerUrl(properties.serverUrl);
const repository = normalizeRepository(properties.repository);
const feed = {
  serverUrl,
  repository,
  releasesUrl: `${serverUrl}/${repository}/releases/latest`,
};

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(feed, null, 2)}\n`);

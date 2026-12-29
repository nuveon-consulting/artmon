import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  AppUpdater,
  compareVersions,
  configureUpdateFeed,
  fetchSha256Sums,
  findAvailableUpdate,
  isAllowedDownloadUrl,
  isNewerVersion,
  parseSha256Sums,
  parseUpdateFeed,
  readUpdateFeedFile,
  releaseDownloadUrl,
  releasesPageUrl,
  selectUpdateAsset,
  updateAssetName,
  versionFromReleaseUrl,
  type UpdateFetch,
} from "../electron/update.js";

const checksums = fs.readFileSync(path.join(__dirname, "fixtures", "SHA256SUMS"), "utf8");
const fixtureFeed = readUpdateFeedFile(path.join(__dirname, "fixtures", "update-feed.json"));
configureUpdateFeed(fixtureFeed);

function fixtureFetch(url: string): Promise<{
  ok: boolean;
  status: number;
  url: string;
  headers: { get: (name: string) => string | null };
  text: () => Promise<string>;
  body: null;
}> {
  if (url === fixtureFeed.releasesUrl) {
    return Promise.resolve({
      ok: true,
      status: 200,
      url: `${fixtureFeed.serverUrl}/${fixtureFeed.repository}/releases/tag/v0.2.0-3`,
      headers: { get: () => null },
      text: async () => "artmon 0.2.0-3",
      body: null,
    });
  }
  if (url === `${fixtureFeed.serverUrl}/${fixtureFeed.repository}/releases/download/v0.2.0-3/SHA256SUMS`) {
    return Promise.resolve({
      ok: true,
      status: 200,
      url,
      headers: { get: () => null },
      text: async () => checksums,
      body: null,
    });
  }
  return Promise.resolve({
    ok: false,
    status: 404,
    url,
    headers: { get: () => null },
    text: async () => "",
    body: null,
  });
}

test("reads the packaged GitHub Release feed", () => {
  assert.deepEqual(fixtureFeed, {
    serverUrl: "https://github.com",
    repository: "example-owner/artmon-fixture",
    releasesUrl: "https://github.com/example-owner/artmon-fixture/releases/latest",
  });
  assert.equal(releasesPageUrl(), fixtureFeed.releasesUrl);
  assert.throws(
    () =>
      parseUpdateFeed({
        serverUrl: "https://github.com",
        repository: "example-owner/artmon-fixture",
        releasesUrl: "https://github.com/other-owner/artmon/releases/latest",
      }),
    /does not match/,
  );
});

test("compares GitVersion continuous-delivery versions numerically", () => {
  assert.equal(compareVersions("0.1.0-9", "0.1.0-14") < 0, true);
  assert.equal(compareVersions("0.1.0-14", "0.1.0-15") < 0, true);
  assert.equal(compareVersions("v0.1.0-14", "0.1.0-14"), 0);
  assert.equal(isNewerVersion("0.1.0", "0.1.0-14"), true);
  assert.equal(isNewerVersion("0.1.0-14", "0.1.0"), false);
  assert.equal(isNewerVersion("0.2.0-1", "0.1.0"), true);
});

test("reads the latest version from the GitHub release tag URL", () => {
  assert.equal(
    versionFromReleaseUrl(`${fixtureFeed.serverUrl}/${fixtureFeed.repository}/releases/tag/v0.2.0-3`),
    "0.2.0-3",
  );
  assert.throws(() => versionFromReleaseUrl("https://example.invalid/releases/tag/v0.2.0-3"), /GitHub release page/);
});

test("parses SHA256SUMS and selects the packaged update asset", () => {
  const sums = parseSha256Sums(checksums);
  assert.equal(sums.get("artmon-0.2.0-3-mac-arm64.dmg"), "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
  assert.equal(
    selectUpdateAsset("0.2.0-3", "darwin", "arm64", "/Applications/artmon.app/Contents/MacOS/artmon").name,
    "artmon-0.2.0-3-mac-arm64.dmg",
  );
  assert.equal(
    updateAssetName("0.2.0-3", "win32", "x64", path.join("C:", "artmon", "artmon.exe")),
    "artmon-0.2.0-3-win-x64.exe",
  );
});

test("rejects download URLs that are not artmon GitHub release assets", () => {
  assert.equal(isAllowedDownloadUrl(releaseDownloadUrl("0.2.0-3", "artmon-0.2.0-3-mac-arm64.dmg")), true);
  assert.equal(isAllowedDownloadUrl("https://example.invalid/artmon.dmg"), false);
  assert.throws(() => parseSha256Sums("not-a-checksum"), /SHA256SUMS/);
});

test("finds a newer release from fixture pages without calling GitHub", async () => {
  const target = await findAvailableUpdate(
    "0.2.0-2",
    "darwin",
    "arm64",
    "/Applications/artmon.app/Contents/MacOS/artmon",
    fixtureFetch,
  );
  assert.equal(target?.version, "0.2.0-3");
  assert.equal(target?.asset.name, "artmon-0.2.0-3-mac-arm64.dmg");
  const sums = await fetchSha256Sums("0.2.0-3", fixtureFetch);
  assert.equal(sums.get("artmon-0.2.0-3-mac-arm64.dmg"), "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
});

test("returns no update when the installed version is current", async () => {
  const target = await findAvailableUpdate(
    "0.2.0-3",
    "darwin",
    "arm64",
    "/Applications/artmon.app/Contents/MacOS/artmon",
    fixtureFetch,
  );
  assert.equal(target, null);
});

test("rechecks for a newer release while the packaged app is running", async () => {
  let latest = "0.2.0-2";
  const updater = packagedUpdater({
    currentVersion: "0.2.0-2",
    checkIntervalMs: 25,
    fetchImpl: (url) => versionedFetch(latest, url),
  });
  updater.start();
  try {
    await waitFor(() => updater.status().phase === "current");
    latest = "0.2.0-3";
    await waitFor(() => updater.status().phase === "available" && updater.status().latestVersion === "0.2.0-3");
  } finally {
    updater.stop();
  }
});

test("keeps an available update if a later check fails", async () => {
  let fail = false;
  const updater = packagedUpdater({
    currentVersion: "0.2.0-2",
    fetchImpl: (url) => {
      if (fail) {
        return Promise.resolve({
          ok: false,
          status: 503,
          url,
          headers: { get: () => null },
          text: async () => "",
          body: null,
        });
      }
      return versionedFetch("0.2.0-3", url);
    },
  });
  await updater.check();
  assert.equal(updater.status().phase, "available");
  fail = true;
  await updater.check();
  assert.equal(updater.status().phase, "available");
  assert.equal(updater.status().latestVersion, "0.2.0-3");
});

test("checks again on focus only after the minimum interval", async () => {
  let now = 1_000;
  let fetches = 0;
  const updater = packagedUpdater({
    currentVersion: "0.2.0-3",
    focusCheckMinIntervalMs: 5_000,
    now: () => now,
    fetchImpl: (url) => {
      fetches += 1;
      return versionedFetch("0.2.0-3", url);
    },
  });
  await updater.check();
  assert.equal(fetches, 1);
  await updater.checkIfDue();
  assert.equal(fetches, 1);
  now += 5_000;
  await updater.checkIfDue();
  assert.equal(fetches, 2);
});

function packagedUpdater(overrides: {
  currentVersion: string;
  fetchImpl: UpdateFetch;
  checkIntervalMs?: number;
  focusCheckMinIntervalMs?: number;
  now?: () => number;
}): AppUpdater {
  return new AppUpdater({
    currentVersion: overrides.currentVersion,
    packaged: true,
    platform: "darwin",
    arch: "arm64",
    execPath: "/Applications/artmon.app/Contents/MacOS/artmon",
    pid: 1,
    tempDir: os.tmpdir(),
    fetchImpl: overrides.fetchImpl,
    checkIntervalMs: overrides.checkIntervalMs,
    focusCheckMinIntervalMs: overrides.focusCheckMinIntervalMs,
    now: overrides.now,
    quit: () => undefined,
  });
}

function versionedFetch(version: string, url: string): ReturnType<UpdateFetch> {
  if (url === fixtureFeed.releasesUrl) {
    return Promise.resolve({
      ok: true,
      status: 200,
      url: `${fixtureFeed.serverUrl}/${fixtureFeed.repository}/releases/tag/v${version}`,
      headers: { get: () => null },
      text: async () => `artmon ${version}`,
      body: null,
    });
  }
  return Promise.resolve({
    ok: false,
    status: 404,
    url,
    headers: { get: () => null },
    text: async () => "",
    body: null,
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("Timed out waiting for update status");
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}

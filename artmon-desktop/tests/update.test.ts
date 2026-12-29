import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  compareVersions,
  findAvailableUpdate,
  isAllowedDownloadUrl,
  isNewerVersion,
  parseLatestRelease,
  parseSha256Digest,
  selectUpdateAsset,
  updateAssetName,
} from "../electron/update.js";

const release = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures", "github-latest-release.json"), "utf8"),
) as unknown;

test("compares GitVersion continuous-delivery versions numerically", () => {
  assert.equal(compareVersions("0.1.0-9", "0.1.0-14") < 0, true);
  assert.equal(compareVersions("0.1.0-14", "0.1.0-15") < 0, true);
  assert.equal(compareVersions("v0.1.0-14", "0.1.0-14"), 0);
  assert.equal(isNewerVersion("0.1.0", "0.1.0-14"), true);
  assert.equal(isNewerVersion("0.1.0-14", "0.1.0"), false);
  assert.equal(isNewerVersion("0.2.0-1", "0.1.0"), true);
});

test("parses a GitHub latest release and ignores unexpected assets", () => {
  const parsed = parseLatestRelease(release);
  assert.equal(parsed.version, "0.2.0-3");
  assert.equal(parsed.assets.length, 4);
  assert.equal(parsed.assets[0]?.name, "artmon-0.2.0-3-mac-arm64.zip");
  assert.equal(parsed.assets[0]?.sha256, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
});

test("selects the packaged update asset for macOS and Windows", () => {
  const parsed = parseLatestRelease(release);
  assert.equal(selectUpdateAsset(parsed, "darwin", "arm64", "/Applications/artmon.app/Contents/MacOS/artmon").name, "artmon-0.2.0-3-mac-arm64.zip");
  assert.equal(
    updateAssetName("0.2.0-3", "win32", "x64", path.join("C:", "artmon", "artmon.exe")),
    "artmon-0.2.0-3-win-x64.zip",
  );
  const installDir = fs.mkdtempSync(path.join(os.tmpdir(), "artmon-nsis-"));
  fs.writeFileSync(path.join(installDir, "Uninstall artmon.exe"), "");
  assert.equal(updateAssetName("0.2.0-3", "win32", "x64", path.join(installDir, "artmon.exe")), "artmon-0.2.0-3-win-x64.exe");
});

test("rejects download URLs that are not artmon GitHub release assets", () => {
  assert.equal(
    isAllowedDownloadUrl("https://github.com/nuveon-consulting/artmon/releases/download/v0.2.0-3/artmon-0.2.0-3-mac-arm64.zip"),
    true,
  );
  assert.equal(isAllowedDownloadUrl("https://example.invalid/artmon.zip"), false);
  assert.throws(() => parseSha256Digest("sha1:abcd"), /SHA-256/);
});

test("finds a newer release from fixture JSON without calling GitHub", async () => {
  const target = await findAvailableUpdate("0.2.0-2", "darwin", "arm64", "/Applications/artmon.app/Contents/MacOS/artmon", async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => JSON.stringify(release),
    body: null,
  }));
  assert.equal(target?.version, "0.2.0-3");
  assert.equal(target?.asset.name, "artmon-0.2.0-3-mac-arm64.zip");
});

test("returns no update when the installed version is current", async () => {
  const target = await findAvailableUpdate("0.2.0-3", "darwin", "arm64", "/Applications/artmon.app/Contents/MacOS/artmon", async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => JSON.stringify(release),
    body: null,
  }));
  assert.equal(target, null);
});

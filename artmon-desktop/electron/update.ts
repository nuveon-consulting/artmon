import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { logInfo, logWarn } from "./log.js";
import type { UpdateStatus } from "./types.js";

export const CHECKSUMS_FILE = "SHA256SUMS";
export const UPDATE_FEED_FILE = "update-feed.json";
export const CHECK_INTERVAL_MS = 30 * 60 * 1000;
export const FOCUS_CHECK_MIN_INTERVAL_MS = 5 * 60 * 1000;

const REQUEST_TIMEOUT_MS = 20000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const PRODUCT_NAME = "artmon";

let configuredFeed: UpdateFeed | null = null;

export interface UpdateFeed {
  serverUrl: string;
  repository: string;
  releasesUrl: string;
}

export interface ReleaseAsset {
  name: string;
  downloadUrl: string;
  size: number;
  sha256: string;
}

export interface UpdateTarget {
  version: string;
  asset: ReleaseAsset;
}

export interface UpdateRuntime {
  currentVersion: string;
  packaged: boolean;
  platform: NodeJS.Platform;
  arch: string;
  execPath: string;
  pid: number;
  tempDir: string;
  fetchImpl?: UpdateFetch;
  checkIntervalMs?: number;
  focusCheckMinIntervalMs?: number;
  now?: () => number;
  quit: () => void;
}

export type UpdateFetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<UpdateFetchResponse>;

export interface UpdateFetchResponse {
  ok: boolean;
  status: number;
  url: string;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  body: AsyncIterable<Uint8Array> | null;
}

interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseVersion(value: string): ParsedVersion | null {
  const match = value.trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!match) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

export function compareVersions(left: string, right: string): number {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) {
    throw new Error("Version must be major.minor.patch with an optional pre-release suffix");
  }
  if (a.major !== b.major) {
    return a.major - b.major;
  }
  if (a.minor !== b.minor) {
    return a.minor - b.minor;
  }
  if (a.patch !== b.patch) {
    return a.patch - b.patch;
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) {
    return 0;
  }
  if (a.prerelease.length === 0) {
    return 1;
  }
  if (b.prerelease.length === 0) {
    return -1;
  }
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = a.prerelease[index];
    const rightPart = b.prerelease[index];
    if (leftPart === undefined) {
      return -1;
    }
    if (rightPart === undefined) {
      return 1;
    }
    const compared = comparePrereleasePart(leftPart, rightPart);
    if (compared !== 0) {
      return compared;
    }
  }
  return 0;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

export function parseUpdateFeed(value: unknown): UpdateFeed {
  if (!value || typeof value !== "object") {
    throw new Error("Update feed must be a JSON object");
  }
  const record = value as Record<string, unknown>;
  const serverUrl = normalizeServerUrl(readFeedString(record.serverUrl, "serverUrl"));
  const repository = normalizeRepository(readFeedString(record.repository, "repository"));
  const releasesUrl = `${serverUrl}/${repository}/releases/latest`;
  const configuredReleasesUrl = readFeedString(record.releasesUrl, "releasesUrl");
  if (configuredReleasesUrl !== releasesUrl) {
    throw new Error("Update feed releasesUrl does not match the configured GitHub repository");
  }
  return { serverUrl, repository, releasesUrl };
}

export function configureUpdateFeed(feed: UpdateFeed): void {
  configuredFeed = parseUpdateFeed(feed);
}

export function currentUpdateFeed(): UpdateFeed {
  if (!configuredFeed) {
    throw new Error("Packaged artmon is missing the GitHub Release feed");
  }
  return configuredFeed;
}

export function readUpdateFeedFile(filePath: string): UpdateFeed {
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch {
    throw new Error("Packaged artmon is missing the GitHub Release feed");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error("GitHub Release feed was not valid JSON");
  }
  return parseUpdateFeed(parsed);
}

export function releasesPageUrl(): string {
  return currentUpdateFeed().releasesUrl;
}

export function isAllowedDownloadUrl(url: string): boolean {
  return url.startsWith(downloadPrefix());
}

export function versionFromReleaseUrl(url: string): string {
  const feed = currentUpdateFeed();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Latest release URL was not a GitHub release page");
  }
  const expected = new URL(feed.serverUrl);
  if (parsed.protocol !== "https:" || parsed.hostname !== expected.hostname) {
    throw new Error("Latest release URL was not a GitHub release page");
  }
  const match = parsed.pathname.match(
    new RegExp(`^/${escapeRegExp(feed.repository)}/releases/tag/v?([^/]+)$`),
  );
  if (!match || !parseVersion(match[1])) {
    throw new Error("Latest GitHub release tag was not a version");
  }
  return match[1].replace(/^v/i, "");
}

export function releaseDownloadUrl(version: string, fileName: string): string {
  return `${downloadPrefix()}v${version}/${fileName}`;
}

export function parseSha256Sums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    const match = line.match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (!match) {
      throw new Error("SHA256SUMS contained an invalid line");
    }
    sums.set(match[2], match[1].toLowerCase());
  }
  if (sums.size === 0) {
    throw new Error("SHA256SUMS was empty");
  }
  return sums;
}

export function selectUpdateAsset(
  version: string,
  platform: NodeJS.Platform,
  arch: string,
  execPath: string,
): ReleaseAsset {
  const name = updateAssetName(version, platform, arch, execPath);
  return {
    name,
    downloadUrl: releaseDownloadUrl(version, name),
    size: 0,
    sha256: "",
  };
}

export function updateAssetName(
  version: string,
  platform: NodeJS.Platform,
  arch: string,
  execPath: string,
): string {
  switch (platform) {
    case "darwin":
      if (arch !== "arm64") {
        throw new Error("artmon updates are published for Apple Silicon Macs");
      }
      return `artmon-${version}-mac-arm64.dmg`;
    case "win32":
      if (arch !== "x64") {
        throw new Error("artmon updates are published for Windows x64");
      }
      return `artmon-${version}-win-x64.exe`;
    case "linux":
    case "aix":
    case "android":
    case "freebsd":
    case "haiku":
    case "openbsd":
    case "sunos":
    case "cygwin":
    case "netbsd":
      throw new Error("artmon updates are published for macOS and Windows");
    default: {
      const exhaustive: never = platform;
      throw new Error(`Unhandled platform: ${exhaustive}`);
    }
  }
}

export function macAppBundlePath(execPath: string): string {
  const macosDir = path.dirname(execPath);
  const contentsDir = path.dirname(macosDir);
  const bundle = path.dirname(contentsDir);
  if (path.basename(macosDir) !== "MacOS" || path.basename(contentsDir) !== "Contents" || !bundle.endsWith(".app")) {
    throw new Error("artmon is not running from a macOS app bundle");
  }
  return bundle;
}

export async function fetchLatestVersion(fetchImpl: UpdateFetch = defaultUpdateFetch): Promise<string> {
  const releasesUrl = releasesPageUrl();
  const response = await fetchText(releasesUrl, fetchImpl, "text/html");
  return versionFromReleaseUrl(response.url || releasesUrl);
}

export async function fetchSha256Sums(
  version: string,
  fetchImpl: UpdateFetch = defaultUpdateFetch,
): Promise<Map<string, string>> {
  try {
    const response = await fetchText(releaseDownloadUrl(version, CHECKSUMS_FILE), fetchImpl, "text/plain");
    return parseSha256Sums(response.text);
  } catch (error) {
    if (error instanceof Error && error.message.includes("HTTP 404")) {
      throw new Error(`GitHub release ${version} is missing SHA256SUMS`);
    }
    throw error;
  }
}

export async function findAvailableUpdate(
  currentVersion: string,
  platform: NodeJS.Platform,
  arch: string,
  execPath: string,
  fetchImpl: UpdateFetch = defaultUpdateFetch,
): Promise<UpdateTarget | null> {
  const version = await fetchLatestVersion(fetchImpl);
  if (!isNewerVersion(version, currentVersion)) {
    return null;
  }
  return {
    version,
    asset: selectUpdateAsset(version, platform, arch, execPath),
  };
}

export class AppUpdater {
  private statusValue: UpdateStatus;
  private target: UpdateTarget | null = null;
  private timer: NodeJS.Timeout | null = null;
  private listeners = new Set<(status: UpdateStatus) => void>();
  private installing = false;
  private checkInFlight: Promise<UpdateStatus> | null = null;
  private lastCheckAt = 0;

  constructor(private readonly runtime: UpdateRuntime) {
    this.statusValue = {
      phase: "idle",
      currentVersion: runtime.currentVersion,
      latestVersion: "",
      downloadedBytes: 0,
      totalBytes: 0,
      error: "",
      dismissed: false,
      canInstall: runtime.packaged,
    };
  }

  status(): UpdateStatus {
    return { ...this.statusValue };
  }

  onChange(listener: (status: UpdateStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    if (!this.runtime.packaged) {
      this.setStatus({ phase: "current" });
      return;
    }
    this.stop();
    void this.check();
    this.timer = setInterval(() => {
      void this.check();
    }, this.runtime.checkIntervalMs ?? CHECK_INTERVAL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async checkIfDue(): Promise<UpdateStatus> {
    const minInterval = this.runtime.focusCheckMinIntervalMs ?? FOCUS_CHECK_MIN_INTERVAL_MS;
    if (this.lastCheckAt > 0 && this.now() - this.lastCheckAt < minInterval) {
      return this.status();
    }
    return this.check();
  }

  dismiss(): UpdateStatus {
    if (this.statusValue.phase === "available") {
      this.setStatus({ dismissed: true });
    }
    return this.status();
  }

  async check(): Promise<UpdateStatus> {
    if (this.checkInFlight) {
      return this.checkInFlight;
    }
    this.checkInFlight = this.runCheck().finally(() => {
      this.checkInFlight = null;
    });
    return this.checkInFlight;
  }

  async install(): Promise<UpdateStatus> {
    if (!this.runtime.packaged) {
      throw new Error("Updates can be installed from a packaged artmon build");
    }
    if (this.installing) {
      return this.status();
    }
    const target = this.target;
    if (!target || (this.statusValue.phase !== "available" && this.statusValue.phase !== "error")) {
      throw new Error("No artmon update is ready to install");
    }
    this.installing = true;
    const workDir = fs.mkdtempSync(path.join(this.runtime.tempDir || os.tmpdir(), "artmon-update-"));
    try {
      this.setStatus({
        phase: "downloading",
        latestVersion: target.version,
        downloadedBytes: 0,
        totalBytes: target.asset.size,
        error: "",
        dismissed: false,
      });
      const fetchImpl = this.runtime.fetchImpl ?? defaultUpdateFetch;
      const asset = await withAssetChecksum(target, fetchImpl);
      const packagePath = path.join(workDir, asset.name);
      await downloadAsset(asset, packagePath, fetchImpl, (downloaded, total) => {
        this.setStatus({ downloadedBytes: downloaded, totalBytes: total });
      });
      this.setStatus({ phase: "installing" });
      await installDownloadedUpdate(packagePath, workDir, this.runtime);
      this.runtime.quit();
      return this.status();
    } catch (error) {
      this.setStatus({
        phase: "error",
        error: error instanceof Error ? error.message : "artmon update failed",
      });
      return this.status();
    } finally {
      this.installing = false;
    }
  }

  private async runCheck(): Promise<UpdateStatus> {
    if (!this.runtime.packaged) {
      this.setStatus({ phase: "current", error: "" });
      return this.status();
    }
    if (this.statusValue.phase === "downloading" || this.statusValue.phase === "installing") {
      return this.status();
    }
    const previous = this.status();
    const background =
      previous.phase === "available" || previous.phase === "current" || previous.phase === "error";
    if (!background) {
      this.setStatus({ phase: "checking", error: "" });
    }
    this.lastCheckAt = this.now();
    try {
      const target = await findAvailableUpdate(
        this.runtime.currentVersion,
        this.runtime.platform,
        this.runtime.arch,
        this.runtime.execPath,
        this.runtime.fetchImpl ?? defaultUpdateFetch,
      );
      this.target = target;
      if (!target) {
        this.setStatus({
          phase: "current",
          latestVersion: this.runtime.currentVersion,
          dismissed: false,
        });
        logInfo("update check finished", {
          currentVersion: this.runtime.currentVersion,
          latestVersion: this.runtime.currentVersion,
          updateAvailable: false,
        });
        return this.status();
      }
      this.setStatus({
        phase: "available",
        latestVersion: target.version,
        totalBytes: target.asset.size,
        downloadedBytes: 0,
        dismissed: previous.latestVersion === target.version ? previous.dismissed : false,
      });
      logInfo("update check finished", {
        currentVersion: this.runtime.currentVersion,
        latestVersion: target.version,
        updateAvailable: true,
      });
      return this.status();
    } catch (error) {
      if (background) {
        this.setStatus(previous);
      } else {
        this.target = null;
        this.setStatus({
          phase: "idle",
          error: "",
          latestVersion: "",
        });
      }
      logWarn("update check failed", { errorClass: errorClass(error) });
      return this.status();
    }
  }

  private now(): number {
    return this.runtime.now?.() ?? Date.now();
  }

  private setStatus(patch: Partial<UpdateStatus>): void {
    this.statusValue = { ...this.statusValue, ...patch };
    const snapshot = this.status();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

async function downloadAsset(
  asset: ReleaseAsset,
  destination: string,
  fetchImpl: UpdateFetch,
  onProgress: (downloaded: number, total: number) => void,
): Promise<void> {
  if (!isAllowedDownloadUrl(asset.downloadUrl)) {
    throw new Error("Update download URL was not a GitHub release asset");
  }
  if (!/^[0-9a-f]{64}$/.test(asset.sha256)) {
    throw new Error("Update download is missing a SHA-256 checksum");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetchImpl(asset.downloadUrl, {
      headers: {
        Accept: "application/octet-stream",
        "User-Agent": "artmon-desktop",
      },
      signal: controller.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`Update download failed with HTTP ${response.status}`);
    }
    const headerSize = Number(response.headers.get("content-length") || "0");
    const totalBytes = asset.size || (Number.isFinite(headerSize) ? headerSize : 0);
    const hash = createHash("sha256");
    const file = fs.createWriteStream(destination);
    let downloaded = 0;
    let lastProgress = 0;
    try {
      for await (const chunk of response.body) {
        const buffer = Buffer.from(chunk);
        hash.update(buffer);
        downloaded += buffer.length;
        if (!file.write(buffer)) {
          await onceDrain(file);
        }
        const now = Date.now();
        if (now - lastProgress >= 250) {
          lastProgress = now;
          onProgress(downloaded, totalBytes || downloaded);
        }
      }
    } finally {
      await closeWriteStream(file);
    }
    onProgress(downloaded, totalBytes || downloaded);
    const digest = hash.digest("hex");
    if (digest !== asset.sha256) {
      fs.rmSync(destination, { force: true });
      throw new Error("Downloaded update did not match the GitHub SHA-256 digest");
    }
  } finally {
    clearTimeout(timer);
  }
}

async function installDownloadedUpdate(packagePath: string, workDir: string, runtime: UpdateRuntime): Promise<void> {
  switch (runtime.platform) {
    case "darwin":
      await installMacUpdate(packagePath, workDir, runtime);
      return;
    case "win32":
      await installWindowsUpdate(packagePath);
      return;
    case "linux":
    case "aix":
    case "android":
    case "freebsd":
    case "haiku":
    case "openbsd":
    case "sunos":
    case "cygwin":
    case "netbsd":
      throw new Error("artmon updates are published for macOS and Windows");
    default: {
      const exhaustive: never = runtime.platform;
      throw new Error(`Unhandled platform: ${exhaustive}`);
    }
  }
}

async function installMacUpdate(packagePath: string, workDir: string, runtime: UpdateRuntime): Promise<void> {
  const bundle = macAppBundlePath(runtime.execPath);
  assertWritableDirectory(path.dirname(bundle), "Move artmon to Applications before updating");
  const nextBundle = await extractMacAppFromDmg(packagePath, workDir);
  const scriptPath = path.join(workDir, "install-mac.sh");
  fs.writeFileSync(
    scriptPath,
    `#!/bin/bash
set -euo pipefail
pid="$1"
current="$2"
next="$3"
while kill -0 "$pid" 2>/dev/null; do
  sleep 0.2
done
backup="$current.artmon-backup"
rm -rf "$backup"
if [ -d "$current" ]; then
  mv "$current" "$backup"
fi
if ! ditto "$next" "$current"; then
  rm -rf "$current"
  if [ -d "$backup" ]; then
    mv "$backup" "$current"
  fi
  open "$current"
  exit 1
fi
xattr -dr com.apple.quarantine "$current" >/dev/null 2>&1 || true
rm -rf "$backup"
open "$current"
`,
    { encoding: "utf8", mode: 0o755 },
  );
  spawnDetached("/bin/bash", [scriptPath, String(runtime.pid), bundle, nextBundle]);
}

async function installWindowsUpdate(packagePath: string): Promise<void> {
  spawnDetached(packagePath, ["/S", "--updated", "--force-run"]);
}

async function extractMacAppFromDmg(packagePath: string, workDir: string): Promise<string> {
  const mountDir = path.join(workDir, "dmg");
  fs.mkdirSync(mountDir, { recursive: true });
  await clearQuarantine(packagePath);
  await runCommand("hdiutil", ["attach", packagePath, "-nobrowse", "-readonly", "-mountpoint", mountDir]);
  try {
    const mountedBundle = findMacAppBundle(mountDir);
    const stagedBundle = path.join(workDir, `${PRODUCT_NAME}.app`);
    await runCommand("ditto", [mountedBundle, stagedBundle]);
    return stagedBundle;
  } finally {
    await detachMacDiskImage(mountDir);
  }
}

async function detachMacDiskImage(mountDir: string): Promise<void> {
  try {
    await runCommand("hdiutil", ["detach", mountDir, "-quiet"]);
  } catch {
    await runCommand("hdiutil", ["detach", mountDir, "-force"]);
  }
}

async function clearQuarantine(targetPath: string): Promise<void> {
  try {
    await runCommand("xattr", ["-dr", "com.apple.quarantine", targetPath]);
  } catch {
    // Unsigned downloads may already lack the quarantine attribute.
  }
}

function findMacAppBundle(extractDir: string): string {
  const direct = path.join(extractDir, `${PRODUCT_NAME}.app`);
  if (fs.existsSync(direct)) {
    return direct;
  }
  const match = fs.readdirSync(extractDir).find((name) => name.endsWith(".app"));
  if (!match) {
    throw new Error("The macOS update package did not contain artmon.app");
  }
  return path.join(extractDir, match);
}

function comparePrereleasePart(left: string, right: string): number {
  const leftNumeric = /^\d+$/.test(left);
  const rightNumeric = /^\d+$/.test(right);
  if (leftNumeric && rightNumeric) {
    return Number(left) - Number(right);
  }
  if (leftNumeric) {
    return -1;
  }
  if (rightNumeric) {
    return 1;
  }
  return left.localeCompare(right);
}

async function fetchText(
  url: string,
  fetchImpl: UpdateFetch,
  accept: string,
): Promise<{ url: string; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: {
        Accept: accept,
        "User-Agent": "artmon-desktop",
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`GitHub release check failed with HTTP ${response.status}`);
    }
    return { url: response.url, text: await response.text() };
  } finally {
    clearTimeout(timer);
  }
}

async function withAssetChecksum(target: UpdateTarget, fetchImpl: UpdateFetch): Promise<ReleaseAsset> {
  const sums = await fetchSha256Sums(target.version, fetchImpl);
  const sha256 = sums.get(target.asset.name);
  if (!sha256) {
    throw new Error(`GitHub release ${target.version} has no checksum for ${target.asset.name}`);
  }
  return { ...target.asset, sha256 };
}

async function defaultUpdateFetch(
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
): Promise<UpdateFetchResponse> {
  const response = await fetch(url, init);
  return {
    ok: response.ok,
    status: response.status,
    url: response.url,
    headers: response.headers,
    text: () => response.text(),
    body: response.body,
  };
}

function assertWritableDirectory(directory: string, message: string): void {
  try {
    fs.accessSync(directory, fs.constants.W_OK);
  } catch {
    throw new Error(message);
  }
}

function spawnDetached(command: string, args: string[]): void {
  const child = spawn(command, args, {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}

function runCommand(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "ignore" });
    child.on("error", (error) => {
      reject(error);
    });
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`${command} exited with code ${code ?? "unknown"}`));
    });
  });
}

function onceDrain(file: fs.WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    file.once("drain", resolve);
    file.once("error", reject);
  });
}

function closeWriteStream(file: fs.WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    file.end(() => resolve());
    file.once("error", reject);
  });
}

function errorClass(error: unknown): string {
  return error instanceof Error ? error.name : "Error";
}

function downloadPrefix(): string {
  const feed = currentUpdateFeed();
  return `${feed.serverUrl}/${feed.repository}/releases/download/`;
}

function readFeedString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Update feed ${field} is required`);
  }
  return value.trim();
}

function normalizeServerUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Update feed serverUrl must be an https URL");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Update feed serverUrl must be an https URL");
  }
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new Error("Update feed serverUrl must not include a path");
  }
  return parsed.origin;
}

function normalizeRepository(value: string): string {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) {
    throw new Error("Update feed repository must be owner/repo");
  }
  return value;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

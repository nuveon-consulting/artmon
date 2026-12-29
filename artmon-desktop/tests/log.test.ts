import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  LOG_BACKUP_FILE_NAME,
  LOG_FILE_NAME,
  configureLog,
  logError,
  logInfo,
  redactLogText,
  resetLogForTests,
} from "../electron/log.js";

function tempLogDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "artmon-log-"));
}

test("writes application logs into the configured directory", () => {
  const directory = tempLogDir();
  configureLog(directory);
  logInfo("collection started", { mode: "full", ledgerCount: 0 });
  const text = fs.readFileSync(path.join(directory, LOG_FILE_NAME), "utf8");
  assert.match(text, /info collection started/);
  assert.match(text, /mode=full/);
  assert.match(text, /ledgerCount=0/);
  resetLogForTests();
  fs.rmSync(directory, { recursive: true, force: true });
});

test("redacts emails, tokens, and cookies from log lines", () => {
  const directory = tempLogDir();
  configureLog(directory);
  logError("login failed for owner@example.com", {
    cookie: "iPlanetDirectoryPro=secret-cookie",
    token: "password=hunter2",
  });
  const text = fs.readFileSync(path.join(directory, LOG_FILE_NAME), "utf8");
  assert.equal(text.includes("owner@example.com"), false);
  assert.equal(text.includes("secret-cookie"), false);
  assert.equal(text.includes("hunter2"), false);
  assert.match(text, /\[redacted-email\]/);
  assert.match(redactLogText("__RequestVerificationToken=abc123"), /__RequestVerificationToken=\[redacted\]/);
  resetLogForTests();
  fs.rmSync(directory, { recursive: true, force: true });
});

test("rotates the log after it reaches the size limit", () => {
  const directory = tempLogDir();
  configureLog(directory);
  const file = path.join(directory, LOG_FILE_NAME);
  fs.writeFileSync(file, `${"x".repeat(1_000_000)}\n`, "utf8");
  logInfo("rotated");
  assert.equal(fs.existsSync(path.join(directory, LOG_BACKUP_FILE_NAME)), true);
  assert.match(fs.readFileSync(file, "utf8"), /info rotated/);
  resetLogForTests();
  fs.rmSync(directory, { recursive: true, force: true });
});

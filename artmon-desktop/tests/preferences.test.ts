import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readThemePreference, writeThemePreference } from "../electron/preferences.js";

function tempPreferenceFile(): string {
  return path.join(os.tmpdir(), `artmon-theme-${Date.now()}-${Math.random()}.json`);
}

test("defaults to the system theme when no preference is stored", () => {
  assert.equal(readThemePreference(tempPreferenceFile()), "system");
});

test("stores an explicit light or dark preference", () => {
  const file = tempPreferenceFile();
  writeThemePreference(file, "dark");
  assert.equal(readThemePreference(file), "dark");
  writeThemePreference(file, "light");
  assert.equal(readThemePreference(file), "light");
  fs.unlinkSync(file);
});

test("falls back to the system theme when the stored preference is invalid", () => {
  const file = tempPreferenceFile();
  fs.writeFileSync(file, "{not json", "utf8");
  assert.equal(readThemePreference(file), "system");
  fs.writeFileSync(file, JSON.stringify({ theme: "sepia" }), "utf8");
  assert.equal(readThemePreference(file), "system");
  fs.unlinkSync(file);
});

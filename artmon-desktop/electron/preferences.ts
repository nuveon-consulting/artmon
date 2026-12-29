import fs from "node:fs";
import path from "node:path";
import type { ThemePreference } from "./types.js";

const DEFAULT_THEME: ThemePreference = "system";

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

export function readThemePreference(file: string): ThemePreference {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (parsed && typeof parsed === "object" && "theme" in parsed && isThemePreference(parsed.theme)) {
      return parsed.theme;
    }
  } catch {
    // A missing or unreadable preference file falls back to the system theme.
  }
  return DEFAULT_THEME;
}

export function writeThemePreference(file: string, preference: ThemePreference): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify({ theme: preference }, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, file);
}

import fs from "node:fs";
import path from "node:path";

export const LOG_FILE_NAME = "artmon.log";
export const LOG_BACKUP_FILE_NAME = "artmon.log.1";

const MAX_LOG_BYTES = 1_000_000;

type LogLevel = "info" | "warn" | "error";

let logDirectory = "";

export function configureLog(directory: string): void {
  logDirectory = directory;
  fs.mkdirSync(directory, { recursive: true });
}

export function logFilePath(): string {
  return logDirectory ? path.join(logDirectory, LOG_FILE_NAME) : "";
}

export function resetLogForTests(): void {
  logDirectory = "";
}

export function logInfo(message: string, fields: Record<string, string | number | boolean> = {}): void {
  write("info", message, fields);
}

export function logWarn(message: string, fields: Record<string, string | number | boolean> = {}): void {
  write("warn", message, fields);
}

export function logError(message: string, fields: Record<string, string | number | boolean> = {}): void {
  write("error", message, fields);
}

export function logPathOnly(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "unknown";
  }
}

export function redactLogText(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(
      /\b(__RequestVerificationToken|password|passwd|otp|cookie|authorization|set-cookie)\b\s*[:=]\s*([^\s;]+)/gi,
      "$1=[redacted]",
    )
    .replace(/\b(iPlanetDirectoryPro|reese84|incap_ses_[^=\s]+)=([^;\s]+)/gi, "$1=[redacted]");
}

function write(level: LogLevel, message: string, fields: Record<string, string | number | boolean>): void {
  if (!logDirectory) {
    return;
  }
  const parts = [`${new Date().toISOString()} ${level} ${redactLogText(message)}`];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(`${key}=${redactLogText(String(value))}`);
  }
  const line = `${parts.join(" ")}\n`;
  const file = path.join(logDirectory, LOG_FILE_NAME);
  rotateIfNeeded(file);
  fs.appendFileSync(file, line, "utf8");
}

function rotateIfNeeded(file: string): void {
  try {
    const size = fs.statSync(file).size;
    if (size < MAX_LOG_BYTES) {
      return;
    }
  } catch {
    return;
  }
  const backup = path.join(logDirectory, LOG_BACKUP_FILE_NAME);
  fs.rmSync(backup, { force: true });
  fs.renameSync(file, backup);
}

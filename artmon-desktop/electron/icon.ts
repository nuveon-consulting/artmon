import fs from "node:fs";
import path from "node:path";
import { app, nativeImage } from "electron";

function iconFileName(): string {
  return process.platform === "win32" ? "icon-win.png" : "icon.png";
}

export function appIconPath(): string {
  const fileName = iconFileName();
  const icon = app.isPackaged
    ? path.join(process.resourcesPath, fileName)
    : path.join(__dirname, "..", "..", "build", fileName);
  if (!fs.existsSync(icon)) {
    throw new Error(`artmon icon is missing at ${icon}`);
  }
  return icon;
}

export function applyDockIcon(): void {
  if (process.platform !== "darwin") {
    return;
  }
  const icon = appIconPath();
  const image = nativeImage.createFromPath(icon);
  if (image.isEmpty()) {
    throw new Error(`artmon icon could not be loaded from ${icon}`);
  }
  app.dock?.setIcon(image);
}

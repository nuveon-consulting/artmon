import type { UpdateStatus } from "../../electron/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function UpdateBanner({
  status,
  onInstall,
  onDismiss,
  onOpenReleases,
}: {
  status: UpdateStatus;
  onInstall: () => void;
  onDismiss: () => void;
  onOpenReleases: () => void;
}) {
  if (!shouldShowBanner(status)) {
    return null;
  }

  return (
    <Alert variant={status.phase === "error" ? "destructive" : "default"}>
      <AlertTitle>{bannerTitle(status)}</AlertTitle>
      <AlertDescription className="grid gap-3">
        <p>{bannerDescription(status)}</p>
        {status.phase === "available" || status.phase === "error" ? (
          <div className="flex flex-wrap gap-2">
            {status.canInstall ? (
              <Button size="sm" onClick={onInstall}>
                Update now
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={onOpenReleases}>
                Open releases
              </Button>
            )}
            {status.phase === "available" ? (
              <Button size="sm" variant="ghost" onClick={onDismiss}>
                Later
              </Button>
            ) : null}
          </div>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

export function updateBadgeLabel(status: UpdateStatus): string | null {
  switch (status.phase) {
    case "available":
      return "Update";
    case "downloading":
      return "Updating";
    case "installing":
      return "Installing";
    case "error":
      return "Update failed";
    case "idle":
    case "checking":
    case "current":
      return null;
    default: {
      const exhaustive: never = status.phase;
      throw new Error(`Unhandled update phase: ${exhaustive}`);
    }
  }
}

export function updateBadgeAction(status: UpdateStatus): "install" | "releases" | null {
  switch (status.phase) {
    case "available":
    case "error":
      return status.canInstall ? "install" : "releases";
    case "downloading":
    case "installing":
    case "idle":
    case "checking":
    case "current":
      return null;
    default: {
      const exhaustive: never = status.phase;
      throw new Error(`Unhandled update phase: ${exhaustive}`);
    }
  }
}

function shouldShowBanner(status: UpdateStatus): boolean {
  switch (status.phase) {
    case "available":
      return !status.dismissed;
    case "downloading":
    case "installing":
    case "error":
      return true;
    case "idle":
    case "checking":
    case "current":
      return false;
    default: {
      const exhaustive: never = status.phase;
      throw new Error(`Unhandled update phase: ${exhaustive}`);
    }
  }
}

function bannerTitle(status: UpdateStatus): string {
  switch (status.phase) {
    case "available":
      return `artmon ${status.latestVersion} is available`;
    case "downloading":
      return `Downloading artmon ${status.latestVersion}`;
    case "installing":
      return `Installing artmon ${status.latestVersion}`;
    case "error":
      return "artmon could not update";
    case "idle":
    case "checking":
    case "current":
      return "artmon is up to date";
    default: {
      const exhaustive: never = status.phase;
      throw new Error(`Unhandled update phase: ${exhaustive}`);
    }
  }
}

function bannerDescription(status: UpdateStatus): string {
  switch (status.phase) {
    case "available":
      return `You are running ${status.currentVersion}. Update through the app to install the newer GitHub release.`;
    case "downloading":
      return downloadProgress(status);
    case "installing":
      return "artmon will restart to finish installing the update.";
    case "error":
      return status.error || "The update could not be installed.";
    case "idle":
    case "checking":
    case "current":
      return `You are running ${status.currentVersion}.`;
    default: {
      const exhaustive: never = status.phase;
      throw new Error(`Unhandled update phase: ${exhaustive}`);
    }
  }
}

function downloadProgress(status: UpdateStatus): string {
  if (status.totalBytes <= 0) {
    return "Downloading the GitHub release package.";
  }
  const percent = Math.min(100, Math.round((status.downloadedBytes / status.totalBytes) * 100));
  return `${percent}% downloaded.`;
}

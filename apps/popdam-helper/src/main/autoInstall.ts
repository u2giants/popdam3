/**
 * Install downloaded Helper updates without a tray Quit (#1423).
 *
 * electron-updater only installs a downloaded update when the app quits, and
 * users never quit the tray Helper. Once an update is downloaded and nothing is
 * checked out, restart into it silently. If files are checked out, wait until
 * the last one is checked in (or discarded), then install.
 *
 * If an update cannot go in, the installer reopens this version with
 * UPDATE_FAILED_ARG (build/installer.nsh). The next try then waits, so the
 * Helper stays usable instead of closing again at once (#2313).
 */
export const UPDATE_FAILED_ARG = "--update-failed";
export const UPDATE_RETRY_MS = 30 * 60 * 1000;

export interface CheckoutLike {
  status: string;
}

export function hasOutstandingCheckouts(checkouts: CheckoutLike[]): boolean {
  return checkouts.some((c) => !["complete", "discarded"].includes(c.status));
}

export interface AutoInstallDeps {
  getCheckouts: () => CheckoutLike[];
  install: () => void;
  log: (msg: string) => void;
  /** Wait this long before the first install, because the last one failed. */
  retryDelayMs?: number;
}

export function createAutoInstaller(deps: AutoInstallDeps) {
  let downloadedVersion: string | null = null;
  let installing = false;
  let waitingToRetry = false;

  if (deps.retryDelayMs) {
    waitingToRetry = true;
    setTimeout(() => {
      waitingToRetry = false;
      tryInstall();
    }, deps.retryDelayMs);
  }

  function tryInstall(): boolean {
    if (!downloadedVersion || installing) return false;
    if (waitingToRetry) {
      deps.log(`Update ${downloadedVersion} downloaded; waiting before the next try because the last one failed`);
      return false;
    }
    if (hasOutstandingCheckouts(deps.getCheckouts())) {
      deps.log(`Update ${downloadedVersion} downloaded; waiting for checkouts to finish before installing`);
      return false;
    }
    installing = true;
    deps.log(`Installing update ${downloadedVersion} automatically (no outstanding checkouts)`);
    try {
      deps.install();
    } catch (e) {
      installing = false;
      deps.log(`Automatic install of ${downloadedVersion} failed: ${(e as Error)?.message ?? e}`);
      return false;
    }
    return true;
  }

  return {
    onUpdateDownloaded(version: string): boolean {
      downloadedVersion = version;
      return tryInstall();
    },
    onCheckoutsChanged(): boolean {
      return tryInstall();
    },
    /** The restart was vetoed (e.g. "Stay open"); allow a later retry. */
    onInstallAborted(): void {
      if (!installing) return;
      installing = false;
      deps.log(`Automatic install of ${downloadedVersion} was cancelled; will retry when checkouts finish`);
    },
  };
}

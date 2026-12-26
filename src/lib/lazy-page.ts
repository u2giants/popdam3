import { createElement, lazy, useLayoutEffect, type ComponentType, type ReactElement } from "react";
import { PageSpinner } from "@/components/PageSpinner";

/** A page or panel whose file could not be loaded. Only a reload can bring it back: `lazy` remembers the failure. */
export class PageLoadError extends Error {
  constructor(cause: unknown) {
    super(`Page file could not be loaded: ${cause instanceof Error ? cause.message : "unknown error"}`);
    this.name = "PageLoadError";
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the same bound as React's own `lazy`
type AnyComponent = ComponentType<any>;
type Importer<T extends AnyComponent> = () => Promise<{ default: T }>;

const VERSION_TIMEOUT_MS = 10_000;

/** The released commit, or null when the server gives no clear answer. */
async function releasedCommit(): Promise<string | null> {
  try {
    const response = await fetch("/version.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(VERSION_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const { commit } = await response.json();
    return typeof commit === "string" && /^[0-9a-f]{7,40}$/.test(commit) ? commit : null;
  } catch {
    // Unreachable, or an HTML page in its place. The caller shows the error screen.
    return null;
  }
}

/**
 * Remembers that a reload is being tried for this release. False when one was
 * tried before, or when the browser keeps no storage: without a marker the page
 * could reload forever. One marker per commit, so two servers that answer with
 * different releases during a deployment cannot alternate either.
 */
function claimReload(commit: string): boolean {
  const key = `popdam-reloaded-for-${commit}`;
  try {
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, "1");
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/**
 * `lazy` for a whole page (#2185). Page files are renamed by every release and
 * the server keeps only the newest, so a tab opened before a release asks for
 * files that are gone. Reload once when a different release is live; otherwise
 * throw, and the nearest AppErrorBoundary shows a message.
 */
export function lazyPage<T extends AnyComponent>(importer: Importer<T>) {
  return lazy<T | (() => ReactElement)>(async () => {
    const href = window.location.href;
    const key = window.history.state?.key;
    try {
      return await importer();
    } catch (error) {
      const released = await releasedCommit();
      if (!released || released === __APP_COMMIT__) throw new PageLoadError(error);

      // React can finish a lazy import after its route has been unmounted.
      // Only the still-mounted destination may consume the release marker.
      const ReloadPage = () => {
        useLayoutEffect(() => {
          if (window.location.href !== href || window.history.state?.key !== key || !claimReload(released)) {
            throw new PageLoadError(error);
          }
          window.location.reload();
        }, []);
        return createElement(PageSpinner, { className: "h-screen" });
      };
      return { default: ReloadPage };
    }
  });
}

/** `lazy` for a part inside a page. Never reloads by itself: the page may hold unsaved work. */
export function lazyPart<T extends AnyComponent>(importer: Importer<T>) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (error) {
      throw new PageLoadError(error);
    }
  });
}

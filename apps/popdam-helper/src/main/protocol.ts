/**
 * Handles popdam:// deep links on both Windows and macOS.
 *
 * Windows: the app is registered as the URL protocol handler via electron-builder
 *          NSIS installer; deep links arrive via second-instance event.
 * macOS:   registered via LSSchemes in Info.plist (electron-builder handles this);
 *          deep links arrive via open-url event.
 *
 * All actions are dispatched to the checkout manager after the URL is parsed.
 */

import { app, dialog } from "electron";
import { parseCheckoutBatch, checkoutBatch } from "../shared/checkoutBatch";
import { log } from "./logger";
import { checkout, claimCheckout, completeCheckout, checkin, discard, revealFile, openFile } from "./checkoutManager";
import { showWindow, sendToRenderer, showNotification } from "./tray";

/**
 * Surface a deep-link action failure to the user. A failed checkout/check-in
 * leaves nothing in the tray list (the checkout was never added or was already
 * released), so without this the window just says "no files checked out" and
 * the user has no idea what went wrong. Show a desktop notification with the
 * real reason and also push it to the renderer for the popup to display.
 */
function notifyActionError(action: string, message: string): void {
  const titles: Record<string, string> = {
    checkout: "Check out failed",
    checkin: "Check in failed",
    discard: "Discard failed",
  };
  const title = titles[action] ?? "POP DAM Helper";
  showNotification(title, message);
  sendToRenderer("action-error", { action, message });
}

export interface ParsedLink {
  action: "checkout" | "checkout-batch" | "checkin" | "open" | "reveal" | "discard";
  token: string | null;
  tokens?: string[];
  assetId: string | null;
  checkoutId: string | null;
}

export function parseDeepLink(url: string): ParsedLink | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "popdam:") return null;

    const action = parsed.hostname as ParsedLink["action"];
    if (!["checkout", "checkout-batch", "checkin", "open", "reveal", "discard"].includes(action)) return null;

    const tokens = action === "checkout-batch" ? parseCheckoutBatch(parsed.searchParams.get("tokens") ?? "") : undefined;
    if (action === "checkout-batch" && !tokens) return null;
    return {
      action,
      ...(tokens ? { tokens } : {}),
      token: parsed.searchParams.get("token"),
      assetId: parsed.searchParams.get("assetId"),
      checkoutId: parsed.searchParams.get("checkoutId"),
    };
  } catch {
    return null;
  }
}

/** Redact secret query params (e.g. checkout token) so they never reach logs. */
export function redactDeepLink(url: string): string {
  return url.replace(/([?&](?:tokens|token|access_token)=)[^&#]*/gi, "$1[REDACTED]");
}

export async function handleDeepLink(url: string): Promise<void> {
  log.info("Deep link received:", redactDeepLink(url));
  showWindow();

  const link = parseDeepLink(url);
  if (!link) {
    log.warn("Unrecognized deep link:", redactDeepLink(url));
    return;
  }

  try {
    switch (link.action) {
      case "checkout-batch": {
        await checkoutBatch(link.tokens ?? [], claimCheckout, completeCheckout);
        break;
      }
      case "checkout":
        if (!link.token) throw new Error("checkout link missing token");
        await checkout(link.token, link.assetId ?? undefined);
        break;

      case "checkin":
        if (!link.checkoutId) throw new Error("checkin link missing checkoutId");
        if (!(await confirmDeepLink("Check in this file?", "A link asked PopDAM Helper to check in your local copy."))) break;
        await checkin(link.checkoutId);
        break;

      case "open":
        if (link.checkoutId) openFile(link.checkoutId);
        break;

      case "reveal":
        if (link.checkoutId) revealFile(link.checkoutId);
        break;

      case "discard":
        if (!link.checkoutId) throw new Error("discard link missing checkoutId");
        if (!(await confirmDeepLink("Discard this checkout?", "A link asked PopDAM Helper to discard your local changes. This cannot be undone."))) break;
        await discard(link.checkoutId);
        break;
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    log.error(`Deep link action "${link.action}" failed:`, msg);
    notifyActionError(link.action, msg);
  }
}

/** Check-in and discard change the user's work, and any web page can open a popdam:// link. */
async function confirmDeepLink(message: string, detail: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    type: "question",
    buttons: ["Continue", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    message,
    detail,
  });
  return response === 0;
}

export function registerProtocol(): void {
  // On macOS, handle open-url events
  app.on("open-url", (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  // On Windows, handle second-instance (app already running)
  app.on("second-instance", (_event, argv) => {
    const url = argv.find((arg) => arg.startsWith("popdam://"));
    if (url) handleDeepLink(url);
  });

  // Handle the case where the app is launched directly with a deep link
  // (Windows: first launch with protocol URL in argv)
  const argv = process.argv;
  const deepLinkUrl = argv.find((arg) => arg.startsWith("popdam://"));
  if (deepLinkUrl) {
    // Defer until app is ready
    app.whenReady().then(() => handleDeepLink(deepLinkUrl));
  }
}

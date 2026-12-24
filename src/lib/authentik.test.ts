import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exchangeCode, redirectToAuthentik } from "./authentik";

const VERIFIER_KEY = "authentik_pkce_verifier";
const STATE_KEY = "authentik_pkce_state";
const NONCE_KEY = "authentik_nonce";

class MemoryStorage {
  private items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.has(key) ? (this.items.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, String(value));
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
  clear(): void {
    this.items.clear();
  }
}

function sha256Base64url(input: string): string {
  return createHash("sha256").update(input).digest("base64url");
}

let storage: MemoryStorage;
let fakeLocation: { origin: string; href: string };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal("sessionStorage", storage);
  // Assigning href on this stub captures the authorize URL without navigating.
  fakeLocation = { origin: "http://localhost:3000", href: "" };
  vi.stubGlobal("location", fakeLocation);
  fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => ({ id_token: "header.payload.signature" }),
    text: async () => "",
  }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("redirectToAuthentik", () => {
  it("sends only the SHA-256 hash of the stored nonce to Authentik", async () => {
    await redirectToAuthentik();

    const rawNonce = storage.getItem(NONCE_KEY);
    expect(rawNonce).toBeTruthy();

    const authorize = new URL(fakeLocation.href);
    const sentNonce = authorize.searchParams.get("nonce");
    expect(sentNonce).toBe(sha256Base64url(rawNonce as string));
    expect(sentNonce).not.toBe(rawNonce);
    expect(fakeLocation.href).not.toContain(rawNonce as string);
  });
});

describe("exchangeCode", () => {
  it("returns the id token with the raw nonce and clears all three stored keys", async () => {
    await redirectToAuthentik();
    const rawNonce = storage.getItem(NONCE_KEY) as string;
    const state = new URL(fakeLocation.href).searchParams.get("state") as string;

    const result = await exchangeCode("auth-code", state);

    expect(result).toEqual({ idToken: "header.payload.signature", nonce: rawNonce });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storage.getItem(VERIFIER_KEY)).toBeNull();
    expect(storage.getItem(STATE_KEY)).toBeNull();
    expect(storage.getItem(NONCE_KEY)).toBeNull();
  });

  it("refuses and makes no fetch when the stored nonce is missing", async () => {
    storage.setItem(VERIFIER_KEY, "verifier-value");
    storage.setItem(STATE_KEY, "state-value");

    await expect(exchangeCode("auth-code", "state-value")).rejects.toThrow(
      "Sign-in nonce missing — session may have expired",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses and makes no fetch when the state does not match", async () => {
    await redirectToAuthentik();

    await expect(exchangeCode("auth-code", "not-the-stored-state")).rejects.toThrow(
      "State mismatch — possible CSRF",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

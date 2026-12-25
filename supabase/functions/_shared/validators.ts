/**
 * Shared input validation helpers for edge functions.
 *
 * Single source of truth — imported by agent-api, admin-api, and any
 * other function that parses request bodies.
 */

import { RequestError } from "./request-error.ts";

export function requireString(obj: Record<string, unknown>, key: string): string {
  const v = obj[key];
  if (typeof v !== "string" || v.trim() === "") {
    throw new RequestError(`Missing required string field: ${key}`);
  }
  return v.trim();
}

/**
 * Like requireString but keeps the value byte-for-byte. File names are exact
 * disk names: " x.ai" and "x.ai" are different files (#1233).
 */
export function requireExactString(obj: Record<string, unknown>, key: string): string {
  const v = obj[key];
  if (typeof v !== "string" || v.trim() === "") {
    throw new RequestError(`Missing required string field: ${key}`);
  }
  return v;
}

export function optionalString(
  obj: Record<string, unknown>,
  key: string,
): string | null {
  const v = obj[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw new RequestError(`Field ${key} must be a string`);
  return v.trim() || null;
}

export function requireNumber(obj: Record<string, unknown>, key: string): number {
  const v = obj[key];
  if (typeof v !== "number") throw new RequestError(`Field ${key} must be a number`);
  return v;
}

export function optionalNumber(
  obj: Record<string, unknown>,
  key: string,
): number | null {
  const v = obj[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== "number") throw new RequestError(`Field ${key} must be a number`);
  return v;
}

/** A size or count: a whole number, zero or more. */
export function requireCount(obj: Record<string, unknown>, key: string): number {
  const v = obj[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
    throw new RequestError(`Field ${key} must be a whole number of zero or more`);
  }
  return v;
}

/** A date text the database can store. It is returned unchanged. */
export function requireTimestamp(obj: Record<string, unknown>, key: string): string {
  const v = requireString(obj, key);
  if (Number.isNaN(Date.parse(v))) throw new RequestError(`Field ${key} must be a date`);
  return v;
}

/**
 * Validates and canonicalizes a relative path:
 * - POSIX separators (/)
 * - No leading/trailing slashes
 * - No empty segments (//)
 */
export function requireCanonicalRelativePath(
  obj: Record<string, unknown>,
  key: string,
): string {
  const raw = obj[key];
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new RequestError(`Missing required string field: ${key}`);
  }
  let p = raw.replace(/\\/g, "/");
  p = p.replace(/^\/+/, "").replace(/\/+$/, "");
  if (p === "") {
    throw new RequestError(`${key} cannot be empty after normalization`);
  }
  if (p.includes("//")) {
    throw new RequestError(`${key} contains empty path segments (//)`);
  }
  return p;
}

/** Only thumbnails hosted on our own CDN/Spaces may be stored or fetched. */
export function isAllowedThumbnailUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:") return false;
    if (!url.pathname.startsWith("/thumbnails/")) return false;
    return [
      "popdam.nyc3.digitaloceanspaces.com",
      "popdam.nyc3.cdn.digitaloceanspaces.com",
      "cdn.designflow.app",
    ].includes(url.hostname);
  } catch {
    return false;
  }
}

/** True when a normalized relative path contains a parent-directory segment. */
export function hasParentSegment(p: string): boolean {
  return p.split("/").includes("..");
}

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

/** The same, or null when it is missing. */
export function optionalCount(obj: Record<string, unknown>, key: string): number | null {
  return obj[key] === undefined || obj[key] === null ? null : requireCount(obj, key);
}

export function requireBoolean(obj: Record<string, unknown>, key: string): boolean {
  const v = obj[key];
  if (typeof v !== "boolean") throw new RequestError(`Field ${key} must be true or false`);
  return v;
}

/** Any text, kept exactly as sent. It may be empty. */
export function requireText(obj: Record<string, unknown>, key: string): string {
  const v = obj[key];
  if (typeof v !== "string") throw new RequestError(`Field ${key} must be a string`);
  return v;
}

/** Any text, kept exactly as sent, or null when it is missing or empty. */
export function optionalText(obj: Record<string, unknown>, key: string): string | null {
  return obj[key] === undefined || obj[key] === null ? null : requireText(obj, key) || null;
}

/** Far more than an agent sends in one message. */
export const LIST_LIMIT = 1000;

function checkedList(obj: Record<string, unknown>, key: string, of: string, limit: number, fits: (item: unknown) => boolean): unknown[] {
  const v = obj[key] ?? [];
  if (!Array.isArray(v) || !v.every(fits)) throw new RequestError(`Field ${key} must be a list of ${of}`);
  if (v.length > limit) throw new RequestError(`Field ${key} must hold at most ${limit}`);
  return v;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** An object, or undefined when it is missing. */
export function optionalObject(obj: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const v = obj[key] ?? undefined;
  if (v !== undefined && !isObject(v)) throw new RequestError(`Field ${key} must be an object`);
  return v;
}

/** A list of objects. Missing counts as empty. */
export function objectList(obj: Record<string, unknown>, key: string, limit = LIST_LIMIT): Record<string, unknown>[] {
  return checkedList(obj, key, "objects", limit, isObject) as Record<string, unknown>[];
}

/** A list of texts. Missing counts as empty. */
export function stringList(obj: Record<string, unknown>, key: string, limit = LIST_LIMIT): string[] {
  return checkedList(obj, key, "texts", limit, (item) => typeof item === "string") as string[];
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

/**
 * Only previews in our own Spaces bucket may be stored or fetched:
 * `/thumbnails/` (items) and `/siblings/` (the Alternative Images scan).
 */
export function isAllowedThumbnailUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:") return false;
    if (!/^\/(?:thumbnails|siblings)\//.test(url.pathname)) return false;
    return [
      "popdam.nyc3.digitaloceanspaces.com",
      "popdam.nyc3.cdn.digitaloceanspaces.com",
    ].includes(url.hostname);
  } catch {
    return false;
  }
}

/** True when a normalized relative path contains a parent-directory segment. */
export function hasParentSegment(p: string): boolean {
  return p.split("/").includes("..");
}

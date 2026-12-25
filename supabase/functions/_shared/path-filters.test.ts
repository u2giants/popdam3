/**
 * Unit tests for Deno-compatible path filters
 */

import { isExcludedDirectory, isExcludedRelativePath, isJunkPrefix, JUNK_FILENAMES } from "./path-filters.ts";

describe("JUNK_FILENAMES", () => {
  it("should contain expected junk filenames", () => {
    expect(JUNK_FILENAMES.has(".DS_Store")).toBe(true);
    expect(JUNK_FILENAMES.has("Thumbs.db")).toBe(true);
    expect(JUNK_FILENAMES.has("desktop.ini")).toBe(true);
  });
});

describe("isJunkPrefix", () => {
  it("should return true for macOS resource forks", () => {
    expect(isJunkPrefix("._metadata")).toBe(true);
    expect(isJunkPrefix("._thumb")).toBe(true);
  });

  it("should return true for temp file prefixes", () => {
    expect(isJunkPrefix("~$file")).toBe(true);
    expect(isJunkPrefix("~backup")).toBe(true);
  });

  it("should return false for normal filenames", () => {
    expect(isJunkPrefix("art.psd")).toBe(false);
    expect(isJunkPrefix("photo.jpg")).toBe(false);
  });
});

describe("isExcludedDirectory", () => {
  it("should return true for macOS __MACOSX", () => {
    expect(isExcludedDirectory("__MACOSX")).toBe(true);
    // Matching is case-insensitive: the same folder is spelled differently by
    // Windows, macOS and Synology.
    expect(isExcludedDirectory("__MacOSX")).toBe(true);
  });

  it("should return true for __OLD and ___OLD directories", () => {
    expect(isExcludedDirectory("__OLD")).toBe(true);
    expect(isExcludedDirectory("___OLD")).toBe(true);
    expect(isExcludedDirectory("_OLD")).toBe(false);
  });

  it("should return true for version control directories", () => {
    expect(isExcludedDirectory(".git")).toBe(true);
    expect(isExcludedDirectory(".svn")).toBe(true);
    expect(isExcludedDirectory(".hg")).toBe(true);
  });

  it("should return true for NODE_MODULES", () => {
    expect(isExcludedDirectory("node_modules")).toBe(true);
    expect(isExcludedDirectory("NODE_MODULES")).toBe(true);
  });

  it("should return true for temp directories", () => {
    expect(isExcludedDirectory(".temp")).toBe(true);
    expect(isExcludedDirectory("temp")).toBe(true);
    expect(isExcludedDirectory(".trash")).toBe(true);
  });

  it("should return false for normal directories", () => {
    expect(isExcludedDirectory("Decor")).toBe(false);
    expect(isExcludedDirectory("Projects")).toBe(false);
    expect(isExcludedDirectory("Frozen")).toBe(false);
  });
});

describe("isExcludedRelativePath", () => {
  it("should return true if path contains __MACOSX", () => {
    expect(isExcludedRelativePath("Decor/Projects/__MACOSX/file.psd")).toBe(true);
  });

  it("should return true if path contains __OLD", () => {
    expect(isExcludedRelativePath("Decor/__OLD/file.psd")).toBe(true);
  });

  it("should return true if path contains node_modules", () => {
    expect(isExcludedRelativePath("node_modules/package/file.psd")).toBe(true);
  });

  it("should return false for normal paths", () => {
    expect(isExcludedRelativePath("Decor/Projects/Disney/Frozen/art.psd")).toBe(false);
  });

  it("should check all path segments", () => {
    expect(isExcludedRelativePath("Decor/Projects/.git/config")).toBe(true);
    expect(isExcludedRelativePath("Decor/.svn/backup")).toBe(true);
  });

  it("should not apply directory rules to the filename segment", () => {
    expect(isExcludedRelativePath("Decor/art.psd")).toBe(false);
    expect(isExcludedRelativePath("Decor/TEMP")).toBe(false);
    expect(isExcludedRelativePath("Decor/NODE_MODULES")).toBe(false);
  });
});

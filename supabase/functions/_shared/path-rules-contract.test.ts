import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Counters } from "../../../apps/bridge-agent/src/api-client";
import { shouldSkipFolder, shouldSkipPath } from "../../../packages/path-filters/index";
import { isExcludedDirectory, isExcludedRelativePath, isJunkPrefix, JUNK_FILENAMES } from "./path-filters.ts";
import { EXCLUDED_FOLDERS, explainIngestion, INGEST_REJECTED_FOLDERS } from "./ingestion-rules.ts";
import { PATH_RULES } from "./path-rules.generated.ts";
import { FailingDb } from "./failing-db-harness.ts";
import { handleClearJunkRenderJobs } from "./admin-handlers/agent-handlers.ts";

// The clean-up action reads its database through the service client.
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./http-server.ts", () => ({ serve: vi.fn() }));

type Scanner = typeof import("../../../apps/bridge-agent/src/scanner");
let scanner: Scanner;
const roots: string[] = [];

// Folder names: [name as written, agents skip, server skip].
const FOLDERS: Array<[string, boolean, boolean]> = [
  ["system volume information", true, false], // agents only
  ["recycler", true, false], // agents only
  ["$recycle.bin", true, false], // agents only (also a $ prefix)
  ["#recycle", true, false], // agents only (also a # prefix)
  ["#snapshot", true, false], // agents only
  ["#snapshots", true, false], // agents only
  ["@eaDir", true, false], // agents only (also an @ prefix)
  ["@sharebin", true, false], // agents only
  ["@tmp", true, false], // agents only
  [".synologyworkingdirectory", true, false], // agents only
  ["__MACOSX", true, true],
  [".spotlight-v100", true, false], // agents only
  [".trashes", true, false], // agents only
  [".fseventsd", true, false], // agents only
  [".appledouble", true, false], // agents only
  [".appledb", true, false], // agents only
  [".temporaryitems", true, false], // agents only
  ["node_modules", true, true],
  [".git", true, true],
  [".svn", true, true],
  ["recovered", true, false], // agents only
  ["adobe premiere pro auto-save", true, false], // agents only
  ["_old", true, false], // agents only; the server lists __OLD, not _old
  ["sample", true, false], // agents only
  ["__OLD", false, true], // server only
  ["___OLD", false, true], // server only
  [".HG", true, true],
  ["TEMP", false, true], // server only; agents skip .TEMP but not TEMP
  [".TEMP", true, true],
  [".TRASH", true, true],
  [".RECYCLE.BIN", true, true],
  ["Decor", false, false],
  ["Projects", false, false],
  ["samples", false, false],
  ["temporary", false, false],
  ["my_old", false, false],
  ["#scratch", true, false], // agents only (a # prefix)
  ["$work", true, false], // agents only (a $ prefix)
  ["@proofs", true, false], // agents only (an @ prefix)
  [".cache", true, false], // agents only (a . prefix)
];

// File names: [name, server junk, scanner answer, clean-up junk].
const JUNK_FILES: Array<[string, boolean, string, boolean]> = [
  [".DS_Store", true, "junk", true],
  ["Thumbs.db", true, "junk", true],
  ["desktop.ini", true, "junk", true],
  ["seafile-ignore.txt", true, "junk", true],
  [".localized", false, "junk", true], // server list omits it
  ["~$budget.xlsx", true, "junk", true],
  ["._art.psd", true, "junk", true],
  ["thumbs.db", false, "wrong type", false], // junk names are case-sensitive
  ["Desktop.ini", false, "wrong type", false], // case-sensitive: not junk
  ["SEAFILE-IGNORE.TXT", false, "wrong type", false], // case-sensitive: not junk
  ["budget.xlsx", false, "wrong type", false], // ordinary, unsupported type
  ["art.psd", false, "kept", false],
];

const variants = (name: string) => [
  name.toLowerCase(),
  name.toUpperCase(),
  [...name].map((c, i) => (i % 2 ? c.toUpperCase() : c.toLowerCase())).join(""),
];

const ASSET_ID = "00000000-0000-4000-8000-000000000001";

beforeAll(async () => {
  process.env.POPDAM_SERVER_URL ??= "https://fixture.supabase.co"; // config refuses to load without it; never contacted
  scanner = await import("../../../apps/bridge-agent/src/scanner");
});

afterAll(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeRoot(...paths: string[]): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "path-rules-"));
  roots.push(root);
  for (const rel of paths) {
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await writeFile(join(root, rel), "");
  }
  return root;
}

async function scan(root: string) {
  const counters = {
    files_total_encountered: 0,
    files_checked: 0,
    candidates_found: 0,
    dirs_skipped_excluded: 0,
    files_stat_failed: 0,
    rejected_junk_file: 0,
    rejected_wrong_type: 0,
  } as Counters;
  const found: string[] = [];
  for await (const candidate of scanner.scanFiles(counters, [root], undefined, undefined, root)) found.push(candidate.relativePath);
  return { found, counters };
}

async function scannerAnswer(name: string): Promise<string> {
  const { found, counters } = await scan(await makeRoot(name));
  if (counters.rejected_junk_file) return "junk";
  if (counters.rejected_wrong_type) return "wrong type";
  return found.length ? "kept" : "none";
}

async function cleanupStatus(filename: string): Promise<string> {
  const asset = { id: ASSET_ID, filename, relative_path: "folder/art.ai" };
  state.db = new FailingDb({ assets: [asset], render_queue: [{ id: "job-1", asset_id: ASSET_ID, status: "pending" }] });
  await handleClearJunkRenderJobs();
  return state.db.rows("render_queue")[0].status as string;
}

const serverJunk = (name: string) => isJunkPrefix(name) || JUNK_FILENAMES.has(name);

describe("folder names", () => {
  it("path rules ignore letter case as today", async () => {
    for (const [name, agents, server] of FOLDERS) {
      for (const variant of variants(name)) {
        expect(shouldSkipFolder(variant), variant).toBe(agents);
        expect(isExcludedDirectory(variant), variant).toBe(server);
      }
    }
    expect(shouldSkipFolder("Temp")).toBe(false);
    expect(isExcludedDirectory("Temp")).toBe(true); // the server ignores case, so Temp matches TEMP

    // The scanner must agree with the agents' answer in every case.
    for (let v = 0; v < 3; v++) {
      const names = FOLDERS.map(([name]) => variants(name)[v]);
      const { found } = await scan(await makeRoot(...names.map((name) => `${name}/art.psd`)));
      FOLDERS.forEach(([, agents], i) => {
        expect(found.some((p) => p.startsWith(`${names[i]}/`)), names[i]).toBe(!agents);
      });
    }
  });

  it("the settings tester agrees with the scanner and the server", () => {
    const { everyProgram, agentsOnly, serverOnly } = PATH_RULES.folders;
    const listed = [...everyProgram, ...agentsOnly, ...serverOnly];
    for (const name of [...listed, ...FOLDERS.map(([folder]) => folder)]) {
      for (const variant of variants(name)) {
        const refused = shouldSkipFolder(variant) || isExcludedDirectory(variant);
        expect(explainIngestion(`Decor/${variant}/art.psd`, []).ingested, variant).toBe(!refused);
      }
    }
    // Settings shows both lists; together they must name every folder the server refuses.
    const shown = [...EXCLUDED_FOLDERS, ...INGEST_REJECTED_FOLDERS];
    for (const name of listed.filter(isExcludedDirectory)) expect(shown, name).toContain(name);
    for (const name of INGEST_REJECTED_FOLDERS) expect(isExcludedDirectory(name), name).toBe(true);
  });

  it("an excluded folder is found at any depth", async () => {
    expect(isExcludedRelativePath("a/b/c/d/__MACOSX/x.psd")).toBe(true);
    expect(isExcludedRelativePath("a/b/c/TEMP/x.psd")).toBe(true);
    expect(shouldSkipPath("a/b/c/d/@eaDir/x.psd")).toBe(true);
    expect(shouldSkipPath("a/b/c/d/sample/x.psd")).toBe(true);
    const { found } = await scan(await makeRoot("a/b/c/d/recovered/art.psd", "a/b/c/d/art.psd"));
    expect(found).toEqual(["a/b/c/d/art.psd"]);
  });

  it("a file named TEMP is not an excluded folder", async () => {
    expect(isExcludedRelativePath("Decor/TEMP")).toBe(false);
    expect(shouldSkipPath("Decor/TEMP")).toBe(false);
    expect(shouldSkipFolder("TEMP")).toBe(false);
    expect(await scannerAnswer("TEMP")).toBe("wrong type");
  });

  it("agent path rules accept both separators", () => {
    for (const path of ["Decor/@eaDir/art.psd", "Decor/Sub/_old/art.psd", "Decor/Projects/art.psd"]) {
      expect(shouldSkipPath(path.replace(/\//g, "\\"))).toBe(shouldSkipPath(path));
    }
    expect(shouldSkipPath("Decor\\@eaDir\\art.psd")).toBe(true);
    expect(shouldSkipPath("Decor\\Sub/_old\\art.psd")).toBe(true);
    expect(shouldSkipPath("Decor\\Projects\\art.psd")).toBe(false);
  });
});

describe("file names", () => {
  it("junk file names get today's answer in each program", async () => {
    for (const [name, server, scanned, cleanup] of JUNK_FILES) {
      expect(serverJunk(name), name).toBe(server);
      expect(await scannerAnswer(name), name).toBe(scanned);
      expect(await cleanupStatus(name), name).toBe(cleanup ? "failed" : "pending");
    }
  });

  it("office temporary files stay junk", async () => {
    expect(serverJunk("~$budget.xlsx")).toBe(true);
    expect(await scannerAnswer("~$budget.xlsx")).toBe("junk");
    expect(await cleanupStatus("~$budget.xlsx")).toBe("failed");
  });

  it("the canary file is ignored by every program", async () => {
    expect(serverJunk("seafile-ignore.txt")).toBe(true);
    expect(await scannerAnswer("seafile-ignore.txt")).toBe("junk");
    expect(await cleanupStatus("seafile-ignore.txt")).toBe("failed");
  });
});

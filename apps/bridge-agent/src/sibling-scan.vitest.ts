import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import * as api from "./api-client.js";
import { listSiblingCandidates, processSiblingScanRequests } from "./handlers/sibling-scan.js";

vi.mock("./api-client.js", async (importOriginal) => ({
  ...await importOriginal<typeof api>(),
  claimSiblingScan: vi.fn(),
  completeSiblingScan: vi.fn(),
}));

const claim = vi.mocked(api.claimSiblingScan);
const complete = vi.mocked(api.completeSiblingScan);

beforeEach(() => {
  claim.mockReset().mockResolvedValue(null);
  complete.mockReset().mockResolvedValue(undefined);
});

async function fixture() {
  const root = await mkdtemp(join(process.cwd(), ".sibling-scan-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  return root;
}

it("finds images in subfolders like ART/ and skips Synology @eaDir", async () => {
  const root = await fixture();
  await mkdir(join(root, "ART/@eaDir/x_COMP.jpg"), { recursive: true });
  await writeFile(join(root, "top.png"), "");
  await writeFile(join(root, "ART/x_COMP.jpg"), "");
  await writeFile(join(root, "ART/art.psd"), "");
  const found = await listSiblingCandidates(root, new Set([".jpg", ".png"]));
  expect(found.map((f) => f.rel).sort()).toEqual(["ART/x_COMP.jpg", "top.png"]);
});

it("makes exactly one claim when idle", async () => {
  const mount = vi.fn();
  await processSiblingScanRequests(mount);
  expect(claim).toHaveBeenCalledTimes(1);
  expect(mount).not.toHaveBeenCalled();
});

it.each([1, 10])("processes %i waiting scans in batches of at most four", async (count) => {
  const root = await fixture();
  await mkdir(join(root, "folder"));
  for (let i = 1; i <= count; i++) {
    claim.mockResolvedValueOnce({ request_id: String(i), folder_path: "folder", extensions: [".png"] });
  }
  const claimCountsAtStart: number[] = [];
  await processSiblingScanRequests(() => {
    claimCountsAtStart.push(claim.mock.calls.length);
    return root;
  });
  expect(claim).toHaveBeenCalledTimes(count + 1);
  expect(claimCountsAtStart).toEqual(count === 1 ? [2] : [4, 4, 4, 4, 8, 8, 8, 8, 11, 11]);
  expect(complete.mock.calls.map(([id]) => Number(id)).sort((a, b) => a - b))
    .toEqual(Array.from({ length: count }, (_, i) => i + 1));
  expect(complete.mock.calls.every(([, status]) => status === "completed")).toBe(true);
});

it("finishes the first scan if a later claim fails, then accepts another heartbeat", async () => {
  const root = await fixture();
  await mkdir(join(root, "folder"));
  claim.mockResolvedValueOnce({ request_id: "one", folder_path: "folder", extensions: [".png"] })
    .mockRejectedValueOnce(new Error("stand-in server unavailable"));
  await processSiblingScanRequests(() => root);
  expect(complete).toHaveBeenCalledWith("one", "completed", []);
  await processSiblingScanRequests(() => root);
  expect(claim).toHaveBeenCalledTimes(3);
});

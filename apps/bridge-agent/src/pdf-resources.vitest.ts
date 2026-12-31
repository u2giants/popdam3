import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { aiConfig, asset, enoughText, pdfResourceFixture, pngBytes, probeCases, sampleCases } from "../../windows-agent/src/pdf-resource-fixture";
import { inspectAiPage } from "./ai-sentinel-detect.js";
import { runPdfBackfill } from "./pdf-backfill.js";
import { runPdfTextSample } from "./pdf-text-sampler.js";

const { claim, completeBackfill, completeSample, uploadPage } = vi.hoisted(() => ({
  claim: vi.fn(),
  completeBackfill: vi.fn(async () => ({ remaining: 0 })),
  completeSample: vi.fn(),
  uploadPage: vi.fn(async () => "fixture-preview"),
}));

vi.mock("./api-client.js", () => ({
  claimPdfBackfillBatch: claim,
  completePdfBackfillBatch: completeBackfill,
  completePdfTextSample: completeSample,
  reportPdfBackfillProgress: vi.fn(),
  reportPdfTextSampleProgress: vi.fn(),
}));
vi.mock("./uploader.js", () => ({ uploadPdfPage: uploadPage, uploadThumbnail: vi.fn() }));
vi.mock("./thumbnailer.js", () => ({ isAiWithoutPdfCompat: vi.fn() }));
vi.mock("./common/indra-ocr.js", () => ({
  indraPython: () => fixture.setup.text === enoughText ? null : "fixture-ocr",
  ocrPngWithIndra: async () => enoughText,
  ocrPngsWithIndra: vi.fn(),
}));
vi.mock("mupdf", () => fixture.mupdf);
const fixture = await vi.hoisted(async () => (await import("../../windows-agent/src/pdf-resource-fixture")).pdfResourceFixture());

let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "bridge-pdf-resources-"));
  await writeFile(path.join(directory, asset.filename), "%PDF-synthetic");
});
afterAll(async () => { await rm(directory, { recursive: true, force: true }); });
beforeEach(() => {
  fixture.reset();
  vi.clearAllMocks();
});

describe.each(["sampler", "backfill"] as const)("bridge %s", (entry) => {
  it.each(sampleCases)("$name", async ({ pages, text, fault, expected, rendered }) => {
    Object.assign(fixture.setup, { pages, text, fault });
    const complete = entry === "backfill" ? completeBackfill : completeSample;
    if (entry === "backfill") {
      claim.mockResolvedValueOnce({
        status: "running", assets: [{ ...asset, needs_thumbnail: false }], remaining: 1, total: 1,
      });
      await runPdfBackfill(directory, aiConfig);
    } else {
      await runPdfTextSample([asset], directory, aiConfig);
    }
    expect(complete).toHaveBeenCalledOnce();
    if (rendered) {
      expect(uploadPage).toHaveBeenCalledWith(asset.id, 0, Buffer.from(pngBytes));
      expect(complete).toHaveBeenCalledWith([expect.objectContaining({ extraction_method: "ocr_text", extracted_text: enoughText })]);
    } else {
      expect(uploadPage).not.toHaveBeenCalled();
    }
    if (text === enoughText) {
      expect(complete).toHaveBeenCalledWith([expect.objectContaining({ extraction_method: "pdf_text", extracted_text: enoughText })]);
    }
    fixture.expectReleased(expected);
  });
});

describe("bridge AI sentinel", () => {
  it.each(probeCases)("$name", async ({ pages, text, fault, expected, sentinel }) => {
    Object.assign(fixture.setup, { pages, text, fault });
    const result = inspectAiPage(path.join(directory, asset.filename));
    if (fault === "open" || fault === "draw") {
      await expect(result).rejects.toThrow(fault === "open" ? "damaged fixture" : "draw failed");
    } else {
      await expect(result).resolves.toMatchObject({ isSentinel: sentinel, pageCount: pages, pageText: pages ? text : "" });
    }
    fixture.expectReleased(expected);
  });
});

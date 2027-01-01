import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "mupdf";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api-client.js";
import { PAID_AI_HELD_NO_INDRA } from "./common/indra-first.js";
import { indraPython, ocrPngWithIndra } from "./common/indra-ocr.js";
import { runPdfBackfill } from "./pdf-backfill.js";
import { runPdfTextSample, type AiConfig } from "./pdf-text-sampler.js";

const recognize = vi.hoisted(() => vi.fn());
vi.mock("./common/indra-ocr.js", () => ({
  indraPython: vi.fn(),
  ocrPngWithIndra: vi.fn(),
  ocrPngsWithIndra: vi.fn(),
}));
vi.mock("./common/ocr-worker.js", () => ({
  openOcrWorker: async () => ({ recognize, terminate: async () => {} }),
}));
vi.mock("./uploader.js", () => ({ uploadPdfPage: vi.fn(), uploadThumbnail: vi.fn() }));
vi.mock("./api-client.js", () => ({
  claimPdfBackfillBatch: vi.fn(),
  completePdfBackfillBatch: vi.fn(),
  completePdfTextSample: vi.fn(),
  reportPdfBackfillProgress: vi.fn(),
  reportPdfTextSampleProgress: vi.fn(),
  transcribePdfPage: vi.fn(),
}));

const asset = {
  id: "test-asset",
  filename: "scan.pdf",
  relative_path: "scan.pdf",
  needs_thumbnail: false,
};
const model = "meta-direct/test-model";
const aiConfig: AiConfig = {
  models: [],
  pdf_extraction: null,
  googleApiKey: "",
  anthropicApiKey: "",
  aiTaskModels: { pdf_extraction: model },
};
const shortText = "A few words";
const transcription = "Text from the paid transcription stub";
let mountRoot: string;

beforeAll(async () => {
  mountRoot = await mkdtemp(join(tmpdir(), "pdf-indra-gate-"));
  // A page with only drawing commands has no embedded text.
  const doc = new PDFDocument();
  const page = doc.addPage([0, 0, 36, 36], 0, {}, "0 0 12 12 re f");
  doc.insertPage(-1, page);
  const pdf = doc.saveToBuffer("");
  try {
    await writeFile(join(mountRoot, asset.filename), pdf.asUint8Array());
  } finally {
    pdf.destroy();
    doc.destroy();
  }
});

afterAll(async () => {
  if (mountRoot) await rm(mountRoot, { recursive: true, force: true });
});

beforeEach(() => {
  vi.resetAllMocks();
  recognize.mockResolvedValue({ data: { text: shortText } });
  vi.mocked(api.transcribePdfPage).mockResolvedValue(transcription);
});

describe.each([
  {
    name: "PDF text sampler",
    extract: async () => {
      await runPdfTextSample([asset], mountRoot, aiConfig);
      expect(api.completePdfTextSample).toHaveBeenCalledTimes(1);
      return vi.mocked(api.completePdfTextSample).mock.calls[0][0][0];
    },
  },
  {
    name: "PDF backfill",
    extract: async () => {
      vi.mocked(api.claimPdfBackfillBatch).mockResolvedValueOnce({
        assets: [asset], status: "running", remaining: 1, total: 1,
      });
      vi.mocked(api.completePdfBackfillBatch).mockResolvedValue({ remaining: 0 });
      await runPdfBackfill(mountRoot, aiConfig);
      expect(api.completePdfBackfillBatch).toHaveBeenCalledTimes(1);
      return vi.mocked(api.completePdfBackfillBatch).mock.calls[0][0][0];
    },
  },
])("$name Indra-first gate", ({ extract }) => {
  it.each([
    { indra: "missing", python: null },
    { indra: "failing", python: "fixture-python" },
  ])("holds paid AI when Indra is $indra", async ({ python }) => {
    vi.mocked(indraPython).mockReturnValue(python);
    vi.mocked(ocrPngWithIndra).mockRejectedValue(new Error("Indra runner failed"));

    const result = await extract();

    expect(ocrPngWithIndra).toHaveBeenCalledTimes(python ? 1 : 0);
    expect(recognize).toHaveBeenCalledTimes(1);
    expect(api.transcribePdfPage).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      extraction_method: "likely_scanned",
      ocr_engine: "tesseract",
      extracted_text: shortText,
      extraction_error: expect.stringContaining(PAID_AI_HELD_NO_INDRA),
    });
  });

  it("calls paid AI after Indra succeeds with too little text", async () => {
    vi.mocked(indraPython).mockReturnValue("fixture-python");
    vi.mocked(ocrPngWithIndra).mockResolvedValue(shortText);

    const result = await extract();

    expect(ocrPngWithIndra).toHaveBeenCalledTimes(1);
    expect(recognize).not.toHaveBeenCalled();
    expect(api.transcribePdfPage).toHaveBeenCalledExactlyOnceWith(
      asset.id, vi.mocked(ocrPngWithIndra).mock.calls[0][1], model,
    );
    expect(ocrPngWithIndra).toHaveBeenCalledBefore(vi.mocked(api.transcribePdfPage));
    expect(result).toMatchObject({
      extraction_method: "ai_vision",
      extracted_text: transcription,
      extraction_error: null,
    });
  });
});

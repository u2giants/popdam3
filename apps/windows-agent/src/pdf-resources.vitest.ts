import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { aiConfig, asset, enoughText, pdfResourceFixture, pngBytes, probeCases, sampleCases } from "./pdf-resource-fixture";

const { complete, uploadPage } = vi.hoisted(() => ({
  complete: vi.fn(),
  uploadPage: vi.fn(async () => "fixture-preview"),
}));
vi.mock("./api-client.js", () => ({
  completePdfTextSample: complete,
  reportPdfTextSampleProgress: vi.fn(),
}));
vi.mock("./uploader.js", () => ({ uploadPdfPage: uploadPage }));
vi.mock("./common/indra-ocr.js", () => ({
  indraPython: () => fixture.setup.text === enoughText ? null : "fixture-ocr",
  ocrPngWithIndra: async () => enoughText,
  ocrPngsWithIndra: vi.fn(),
}));
vi.mock("node:child_process", () => ({
  execFileSync: () => { throw new Error("fixture has no render engines"); },
  execFile: (_exe: string, _args: string[], _options: unknown, callback: (error: Error) => void) =>
    callback(new Error("fixture has no render engines")),
}));

const fixture = pdfResourceFixture();
let directory: string;
let moduleUnavailable = false;
let runPdfTextSample: typeof import("./pdf-text-sampler").runPdfTextSample;
let renderFile: typeof import("./renderer").renderFile;

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "windows-pdf-resources-"));
  await writeFile(path.join(directory, asset.filename), "%PDF-synthetic");
  await writeFile(path.join(directory, "fixture.ai"), "%PDF-synthetic");
  // Function-based imports bypass Vitest's resolver. Supply only the optional PDF library.
  const NativeFunction = globalThis.Function;
  vi.stubGlobal("Function", new Proxy(NativeFunction, {
    construct(target, args) {
      if (args[0] === "m" && args[1] === "return import(m)") {
        return async (module: string) => {
          if (module === "mupdf" && !moduleUnavailable) return fixture.mupdf;
          throw new Error(`Fixture module unavailable: ${module}`);
        };
      }
      return Reflect.construct(target, args);
    },
  }));
  try {
    ({ runPdfTextSample } = await import("./pdf-text-sampler"));
    ({ renderFile } = await import("./renderer"));
  } finally {
    vi.unstubAllGlobals();
  }
});
afterAll(async () => { await rm(directory, { recursive: true, force: true }); });
beforeEach(() => {
  fixture.reset();
  moduleUnavailable = false;
  vi.clearAllMocks();
});

describe("Windows sampler", () => {
  it.each(sampleCases)("$name", async ({ pages, text, fault, expected, rendered }) => {
    Object.assign(fixture.setup, { pages, text, fault });
    await runPdfTextSample([asset], directory, aiConfig);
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

  it("completes when optional MuPDF is unavailable", async () => {
    moduleUnavailable = true;
    await runPdfTextSample([asset], directory, aiConfig);
    expect(complete).toHaveBeenCalledOnce();
    expect(uploadPage).not.toHaveBeenCalled();
    fixture.expectReleased([]);
  });
});

describe("Windows AI preflight", () => {
  it.each(probeCases)("$name", async ({ pages, text, fault, expected, sentinel }) => {
    Object.assign(fixture.setup, { pages, text, fault });
    await expect(renderFile(path.join(directory, "fixture.ai"), "ai")).rejects.toThrow(
      sentinel ? "ghostscript: skipped (no pdf compat)" : "ghostscript: fixture has no render engines",
    );
    fixture.expectReleased(expected);
  });
});

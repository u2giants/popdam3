import { afterEach, expect, it, vi } from "vitest";

const steps = vi.hoisted(() => [] as string[]);
vi.mock("./common/logger.js", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock("./common/indra-ocr.js", () => ({ indraPython: () => null, ocrPngsWithIndra: vi.fn() }));
vi.mock("./pdf-backfill", () => ({
  dynamicImport: vi.fn(),
  processOne: vi.fn(async (asset: { id: string }) => {
    steps.push(`cover ${asset.id}`);
    if (asset.id === "bad") throw new Error("cannot open");
    return { extraction_method: "ocr_text", extracted_text: "cover text", page_count: 3, extraction_error: null };
  }),
}));
vi.mock("./api-client", () => ({
  claimStyleGuidePdfText: vi.fn(),
  transcribeStyleGuidePdfPage: vi.fn(),
  completeStyleGuidePdfText: vi.fn(async (results: Array<{ style_guide_file_id: string; status: string }>) => {
    steps.push(`save ${results.map((r) => `${r.style_guide_file_id} ${r.status}`).join(",")}`);
  }),
}));

import * as api from "./api-client";
import type { AiConfig } from "./pdf-text-sampler";
import { PASS_BUDGET_MS, runStyleGuidePdfBackfill } from "./style-guide-pdf-backfill";

const job = (id: string) => ({ style_guide_file_id: id, relative_path: `${id}.pdf`, content_identity: "x" }) as unknown as Awaited<ReturnType<typeof api.claimStyleGuidePdfText>>[number];
const run = () => runStyleGuidePdfBackfill("agent", (p) => p, {} as AiConfig);

afterEach(() => { steps.length = 0; vi.useRealTimers(); vi.mocked(api.claimStyleGuidePdfText).mockReset(); });

it("reads every cover while the claim is fresh, then saves each guide on its own", async () => {
  vi.mocked(api.claimStyleGuidePdfText).mockResolvedValueOnce([job("a"), job("bad"), job("b")]).mockResolvedValue([]);
  await run();
  expect(steps).toEqual(["cover a", "cover bad", "cover b", "save a extracted", "save bad failed", "save b extracted"]);
});

it("claims no further batch once the pass has run its time, so render jobs get a turn", async () => {
  vi.useFakeTimers();
  vi.mocked(api.claimStyleGuidePdfText).mockImplementation(async () => {
    vi.setSystemTime(Date.now() + PASS_BUDGET_MS / 2);
    return [job("a")];
  });
  await run();
  expect(api.claimStyleGuidePdfText).toHaveBeenCalledTimes(2);
});

it("keeps the existing cover without another cover request and marks the inside-page attempt", async () => {
  vi.mocked(api.claimStyleGuidePdfText).mockResolvedValueOnce([{
    ...job("existing"),
    cover: { extraction_method: "ai_vision", extracted_text: "Saved cover", page_count: 3 },
  }]).mockResolvedValue([]);
  await run();
  expect(steps).toEqual(["save existing extracted"]);
  expect(api.completeStyleGuidePdfText).toHaveBeenLastCalledWith([expect.objectContaining({
    extracted_text: "Saved cover",
    extraction_method: "ai_vision+inside: pages 2-3 not read: Indra is not installed",
  })]);
});

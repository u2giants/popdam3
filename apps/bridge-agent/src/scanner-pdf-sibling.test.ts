import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { Counters } from "./api-client.js";

process.env.POPDAM_SERVER_URL ??= "https://fixture.supabase.co";
const { loadAiIgnoreList } = await import("./api-client.js");
const { findEligiblePdfSibling, scanFiles, setIngestionRules } = await import("./scanner.js");

const customPdfRule = { id: "include-proof", kind: "pdf_include", value: "proof", enabled: true };

const cases = [
  { name: "PDF lacks an ingestion keyword", ai: "artwork.ai", pdf: "artwork.pdf", found: ["artwork.ai"] },
  { name: "PDF matches a built-in keyword", ai: "SAMPLE tech pack.AI", pdf: "Sample tech pack.PDF", found: ["Sample tech pack.PDF"], preferPdf: true },
  { name: "PDF matches an enabled include rule", ai: "proof.ai", pdf: "proof.pdf", rules: [customPdfRule], found: ["proof.pdf"], preferPdf: true },
  { name: "PDF matches a disabled include rule", ai: "proof.ai", pdf: "proof.pdf", rules: [{ ...customPdfRule, enabled: false }], found: ["proof.ai"] },
  {
    name: "filename exclusion overrides the PDF keyword",
    ai: "sample tech pack.ai",
    pdf: "sample tech pack.pdf",
    rules: [{ id: "exclude-pdf", kind: "filename_exclude", value: "pack.pdf", enabled: true }],
    found: ["sample tech pack.ai"],
  },
  { name: "the PDF name belongs to a directory", ai: "sample tech pack.ai", pdf: "sample tech pack.pdf", pdfIsDirectory: true, found: ["sample tech pack.ai"] },
  {
    name: "both files are in an excluded folder",
    ai: "sample tech pack.ai",
    pdf: "sample tech pack.pdf",
    rules: [{ id: "exclude-folder", kind: "folder_exclude", value: "art", enabled: true }],
    found: [],
  },
];

async function createPair(t: TestContext, sample: typeof cases[number]) {
  const root = await mkdtemp(join(tmpdir(), "popdam-pdf-sibling-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  setIngestionRules(sample.rules ?? []);
  t.after(() => setIngestionRules([]));

  // This qualifies for the PDF folder exception only when there is no art file.
  const artDir = join(root, "art", "____New Structure", "AA12345");
  await mkdir(artDir, { recursive: true });
  const aiPath = join(artDir, sample.ai);
  const pdfPath = join(artDir, sample.pdf);
  await writeFile(aiPath, "");
  if (sample.pdfIsDirectory) await mkdir(pdfPath);
  else await writeFile(pdfPath, "");
  return { root, aiPath, pdfPath };
}

for (const sample of cases) {
  test(`scan walk: ${sample.name}`, async (t) => {
    const { root } = await createPair(t, sample);
    const counters = { rejected_ai_has_pdf_sibling: 0 } as Counters;
    const found: string[] = [];
    for await (const file of scanFiles(counters, [root], undefined, undefined, root)) {
      found.push(file.filename);
    }
    assert.deepEqual(found, sample.found);
    assert.equal(counters.rejected_ai_has_pdf_sibling, sample.preferPdf ? 1 : 0);
  });

  test(`pre-ingest check: ${sample.name}`, async (t) => {
    const { aiPath, pdfPath } = await createPair(t, sample);
    assert.equal(await findEligiblePdfSibling(aiPath), sample.preferPdf ? pdfPath : undefined);
  });
}

test("pre-ingest rechecks the sibling after discovery and a rule change", async (t) => {
  const { aiPath, pdfPath } = await createPair(t, cases[0]);
  await rm(pdfPath);
  setIngestionRules([{ ...customPdfRule, value: "artwork" }]);
  assert.equal(await findEligiblePdfSibling(aiPath), undefined);
  await writeFile(pdfPath, "");
  assert.equal(await findEligiblePdfSibling(aiPath), pdfPath);
  setIngestionRules([]);
  assert.equal(await findEligiblePdfSibling(aiPath), undefined);
});

test("legacy PDF sibling ignores are rechecked, preserving other permanent ignores", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
    ok: true,
    ignores: [
      { relative_path: "art/sibling.ai", reason: "pdf_sibling" },
      { relative_path: "art/sentinel.ai", reason: "no_pdf_compat" },
      { relative_path: "art/blank.ai", reason: "blank_render" },
    ],
  }));
  assert.deepEqual(await loadAiIgnoreList(), new Set(["art/sentinel.ai", "art/blank.ai"]));
  assert.equal(fetch.mock.callCount(), 1);
});

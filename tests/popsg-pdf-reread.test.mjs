import assert from "node:assert/strict";
import test from "node:test";
import { FailingDb } from "../supabase/functions/_shared/failing-db-harness.ts";
import { claimPopSgPdfs } from "../supabase/functions/_shared/popsg-pdf-reread.ts";
import { addInsidePages } from "../apps/windows-agent/src/style-guide-inside-pages.ts";

function fixture(overrides) {
  const db = new FailingDb({ style_guide_pdf_text: overrides.map((fields, i) => ({
    style_guide_file_id: String(i), content_identity: "original", status: "extracted",
    "style_guide_files.is_active": true, "style_guide_files.file_extension": ".pdf",
    extraction_method: "ai_vision", extracted_text: "Cover", page_count: 2, ...fields,
  })) });
  const rows = db.rows("style_guide_pdf_text");
  // The shared harness has no OR filter. Apply the alternatives to its flat fixture rows.
  const from = db.client.from;
  db.client.from = (table) => {
    const query = from(table);
    query.or = (expression, options) => {
      const alternatives = expression.split(",");
      const key = (options ? options.referencedTable + "." : "") + alternatives[0].split(".")[0];
      return query.in(key, rows.map((row) => row[key]).filter((value) => alternatives.some((term) => {
        const [, op, ...parts] = term.split(".");
        const pattern = parts.join(".");
        if (op === "like") return value.startsWith(pattern.slice(0, -1));
        return op === "ilike" ? value.toLowerCase() === pattern : value === pattern;
      })));
    };
    return query;
  };
  db.rpcs.claim_style_guide_pdf_text = () => rows.filter((row) => row.status === "pending").map((row) => {
    row.status = "claimed";
    return { style_guide_file_id: row.style_guide_file_id, content_identity: row.replaced ? "new" : row.content_identity };
  });
  return db;
}

test("only old active multi-page covers return, using the unchanged cover once", async () => {
  const db = fixture([{}, { extraction_method: "ocr_text" }, { extraction_method: "likely_scanned: paid AI held" },
    { replaced: true }, { page_count: 1 }, { extraction_method: "pdf_text" }, { status: "skipped" },
    { "style_guide_files.is_active": false }, { "style_guide_files.file_extension": "ai" }, { extraction_method: "ocr_text+inside" }]);
  assert.deepEqual(await claimPopSgPdfs(db.client, "agent", false), []);
  const jobs = await claimPopSgPdfs(db.client, "agent", true);
  assert.deepEqual(jobs.map((job) => job.style_guide_file_id), ["0", "1", "2", "3"]);
  assert.equal(jobs[3].cover, undefined);
  const result = await addInsidePages(jobs[0].cover, {
    indra: "python", render: async () => [Buffer.from("page")], ocr: async () => ["Inside"],
  });
  assert.equal(result.extracted_text, "Cover\n\nInside");
  Object.assign(db.rows("style_guide_pdf_text")[0], result, { status: "extracted", extraction_method: "ai_vision+inside" });
  assert.deepEqual(await claimPopSgPdfs(db.client, "agent", true), []);
});

test("ordinary claims go first and rereads are bounded", async () => {
  const db = fixture([{ status: "pending" }, ...Array.from({ length: 11 }, () => ({}))]);
  assert.equal((await claimPopSgPdfs(db.client, "agent", true)).length, 1);
  assert.equal((await claimPopSgPdfs(db.client, "agent", true)).length, 10);
  assert.equal((await claimPopSgPdfs(db.client, "agent", true)).length, 1);
});

import { rowOrThrow } from "./db-result.ts";
import type { ServiceClient } from "./service-client.ts";

// Only the old cover paths, including their optional ": reason" suffix.
// The Windows agent marks an inside-page attempt with "+inside" even for blank pages.
const coverMethods = ["ocr_text", "ai_vision", "likely_scanned"]
  .flatMap((method) => [`extraction_method.eq.${method}`, `extraction_method.like.${method}:*`]).join(",");

async function queuePopSgCoverRereads(db: ServiceClient, limit: number) {
  const candidates = rowOrThrow(
    await db.from("style_guide_pdf_text")
      .select("style_guide_file_id,style_guide_files!inner(is_active,file_extension)")
      .eq("style_guide_files.is_active", true)
      .or("file_extension.ilike.pdf,file_extension.ilike..pdf", { referencedTable: "style_guide_files" })
      .eq("status", "extracted").gt("page_count", 1).or(coverMethods)
      .order("style_guide_file_id").limit(limit),
    "PopSG PDF covers",
  );
  if (!candidates?.length) return [];

  // Keep the cover and identity. The normal claim clears stale text on replacement.
  // Recheck eligibility so a concurrent claim or completed reread wins.
  return rowOrThrow(
    await db.from("style_guide_pdf_text").update({ status: "pending" })
      .in("style_guide_file_id", candidates.map((row) => row.style_guide_file_id))
      .eq("status", "extracted").gt("page_count", 1).or(coverMethods)
      .select("style_guide_file_id,content_identity,extracted_text,extraction_method,page_count"),
    "queued PopSG PDF covers",
  ) ?? [];
}

export async function claimPopSgPdfs(db: ServiceClient, agentId: string, insidePages: boolean) {
  const limit = 10;
  const claim = async () =>
    rowOrThrow(
      await db.rpc("claim_style_guide_pdf_text", {
        p_worker_id: agentId,
        p_batch_size: limit,
        p_claim_ttl: "15 minutes",
        p_max_attempts: 3,
      }),
      "claim_style_guide_pdf_text",
    ) ?? [];

  const jobs = await claim();
  if (jobs.length || !insidePages) return jobs;
  const covers = await queuePopSgCoverRereads(db, limit);
  if (!covers.length) return [];
  return (await claim()).map((job) => {
    const cover = covers.find((row) => row.style_guide_file_id === job.style_guide_file_id && row.content_identity === job.content_identity);
    if (!cover?.extracted_text || !cover.extraction_method || !cover.page_count) return job;
    const { extracted_text, extraction_method, page_count } = cover;
    return { ...job, cover: { extracted_text, extraction_method, page_count } };
  });
}

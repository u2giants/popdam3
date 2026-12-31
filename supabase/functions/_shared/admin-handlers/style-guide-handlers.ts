/**
 * The style-guide crawl and the list of style-guide files.
 */
import { asScan, current, enqueue } from "../agent-requests.ts";
import { countOrThrow, rowOrThrow } from "../db-result.ts";
import { json } from "../http.ts";
import { serviceClient } from "../service-client.ts";

// ── Route: trigger-style-guide-crawl ────────────────────────────────

export async function handleTriggerStyleGuideCrawl(userId: string) {
  const { id } = await enqueue(serviceClient(), "STYLE_GUIDE_CRAWL", {}, { requestedBy: userId });
  return json({ ok: true, request_id: id });
}

// ── Route: get-style-guide-crawl-status ─────────────────────────────

export async function handleGetStyleGuideCrawlStatus() {
  const db = serviceClient();

  const request = asScan(await current(db, "STYLE_GUIDE_CRAWL"));

  const recentRuns = rowOrThrow(
    await db.from("style_guide_crawl_runs").select("*").order("created_at", { ascending: false }).limit(5),
    "the crawls",
  ) ?? [];

  const totalActive = countOrThrow(
    await db.from("style_guide_files").select("*", { count: "exact", head: true }).eq("is_active", true),
    "the number of style guide files",
  );

  return json({ ok: true, request, last_run: recentRuns[0] ?? null, recent_runs: recentRuns, total_active_files: totalActive });
}

// ── Route: browse-style-guide-files ─────────────────────────────────

export async function handleBrowseStyleGuideFiles(body: Record<string, unknown>) {
  const db = serviceClient();
  const page = Math.max(1, Number(body.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(body.page_size) || 50));
  const search = (body.search as string || "").trim();
  const styleGuideFolder = (body.style_guide_folder as string || "").trim();
  const extension = (body.extension as string || "").trim();

  let query = db.from("style_guide_files")
    .select(
      "id,root_label,relative_path,directory_path,filename,basename_no_ext,file_extension,property_folder,style_guide_folder,size_bytes,modified_at,is_active",
      { count: "exact" },
    )
    .eq("is_active", true)
    .order("style_guide_folder", { ascending: true })
    .order("filename", { ascending: true })
    .range((page - 1) * pageSize, page * pageSize - 1);

  if (search) {
    query = query.ilike("filename", `%${search}%`);
  }
  if (styleGuideFolder) {
    query = query.eq("style_guide_folder", styleGuideFolder);
  }
  if (extension) {
    query = query.eq("file_extension", extension.toLowerCase());
  }

  const { data: files, count, error: qErr } = await query;
  if (qErr) throw qErr;

  // Get distinct style guide folders for filter dropdown
  const folders = rowOrThrow(
    await db.from("style_guide_files")
      .select("style_guide_folder")
      .eq("is_active", true)
      .order("style_guide_folder")
      .limit(500),
    "the style guide folders",
  );

  const uniqueFolders = [...new Set((folders || []).map((f: { style_guide_folder: string | null }) => f.style_guide_folder).filter(Boolean))];

  // Get distinct extensions
  const exts = rowOrThrow(
    await db.from("style_guide_files")
      .select("file_extension")
      .eq("is_active", true)
      .not("file_extension", "is", null)
      .order("file_extension")
      .limit(100),
    "the file types",
  );

  const uniqueExts = [...new Set((exts || []).map((e) => e.file_extension))];

  return json({
    ok: true,
    files: files || [],
    total: count ?? 0,
    page,
    page_size: pageSize,
    folders: uniqueFolders,
    extensions: uniqueExts,
  });
}

import { useState, useMemo, useEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { formatDate } from "@/lib/format-date";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { expandFallbackTerms } from "@/lib/dam-search";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ChevronRight,
  ChevronDown,
  Search,
  RefreshCw,
  RotateCw,
  ImageOff,
  FolderOpen,
  Folder,
  FileText,
  CalendarDays,
  HardDrive,
  Layers,
  LayoutList,
  ArrowRight,
  AlertCircle,
  Files,
  ChevronLeft,
  Download,
  SlidersHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useCrawlProgress } from "@/hooks/useCrawlProgress";
import { useCrawlLifecycle } from "@/hooks/useCrawlLifecycle";
import {
  addCorrectedTerm,
  buildPopSGV2Args,
  parsePopSGQueryEmbedding,
  buildPopSGSummaryIdentityFilters,
  buildPopSGV2WebsearchQuery,
  canUsePopSGV2,
  enrichPopSGV2Guides,
  hasInlineGuideSummary,
  getPopSGV2ContinuationOffsets,
  groupPopSGFolderRows,
  getPopSGSummaryContinuationOffsets,
  mapPopSGV2File,
  mapPopSGV2Guide,
  parsePopSGV2Payload,
  selectPopSGWholeGuides,
  POPSG_SEARCH_RPC_LIMIT,
  POPSG_SUMMARY_PAGE_SIZE,
} from "./popsgSearchV2";

// Columns available in PopDAM's style_guide_files table.
// licensor_name is a generated column: split_part(relative_path, '/', 1)
// property_folder is segments[1] from the root (licensor's property name)
import { talentLikenessLabel } from "./talentLikenessLabel";
import { fetchAllPopSGFolderRows } from "./popsgFolderRows";

interface StyleGuideFile {
  id: string;
  filename: string;
  relative_path: string;
  directory_path: string;
  file_extension: string | null;
  licensor_name: string | null;
  property_folder: string | null;
  size_bytes: number | null;
  modified_at: string | null;
  thumbnail_url: string | null;
  thumbnail_error: string | null;
  render_exception_state?: string | null;
  // NULL = the source gave no answer; shown as Unknown, never as No (#132).
  has_talent_likeness?: boolean | null;
}

interface StyleGuideGroup {
  group_key: string;
  root_label: string | null;
  directory_path: string;
  licensor_name: string | null;
  property_folder: string | null;
  style_guide_folder: string | null;
  style_guide_name: string;
  file_count: number;
  latest_modified_at: string | null;
  total_size_bytes: number | null;
  sample_thumbnail_url: string | null;
  member_directory_paths?: string[];
}

interface TreeNode {
  licensor: string;
  properties: string[];
}

const PAGE_SIZE_OPTIONS = [60, 100, 200, 500, 1000] as const;
type PageSize = typeof PAGE_SIZE_OPTIONS[number];

const FILE_TYPE_OPTIONS = ["pdf", "ai", "psd", "jpg", "jpeg", "png", "tif", "tiff", "indd", "eps"] as const;
type ThumbStatus = "any" | "has" | "missing";
type PopSGDisplayMode = "guides" | "files";
type PopSGSortField = "modified_at" | "name" | "size";
type SortDirection = "asc" | "desc";

const SORT_OPTIONS: { value: PopSGSortField; label: string }[] = [
  { value: "modified_at", label: "Date" },
  { value: "name", label: "Name" },
  { value: "size", label: "Size" },
];

function formatBytes(n: number | null): string {
  if (!n) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let v = n, u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[u]}`;
}

const POPSG_SEARCH_DEBOUNCE_MS = 350;
const POPSG_QUERY_EMBED_TIMEOUT_MS = 6_000;

interface LibraryFilters {
  licensor: string;
  property: string;
  nameSearch: string;
  fileTypes: string[];
  thumbStatus: ThumbStatus;
}

async function fetchPopSGQueryEmbedding(query: string, signal?: AbortSignal) {
  if (!query) return parsePopSGQueryEmbedding({ mode: "keyword" });
  const { data, error } = await supabase.functions.invoke("dam-search-ai", {
    body: { action: "popsg-query-embedding", query },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(POPSG_QUERY_EMBED_TIMEOUT_MS)]) : AbortSignal.timeout(POPSG_QUERY_EMBED_TIMEOUT_MS),
  });
  if (error) throw new Error("Search unavailable. Please try again.");
  return parsePopSGQueryEmbedding(data);
}

type PopSGV2PageArgs = [
  filters: LibraryFilters,
  sortField: PopSGSortField,
  sortDirection: SortDirection,
  page: number,
  pageSize: PageSize,
  signal?: AbortSignal,
];

export async function fetchPopSGV2Page(mode: "guides", ...args: PopSGV2PageArgs): Promise<{ rows: StyleGuideGroup[]; total: number }>;
export async function fetchPopSGV2Page(mode: "files", ...args: PopSGV2PageArgs): Promise<{ rows: StyleGuideFile[]; total: number }>;
export async function fetchPopSGV2Page(
  mode: PopSGDisplayMode,
  filters: LibraryFilters,
  sortField: PopSGSortField,
  sortDirection: SortDirection,
  page: number,
  pageSize: PageSize,
  signal?: AbortSignal,
) {
  const pageOffset = page * pageSize;
  // Embed the words as typed: the expansion below is keyword OR-syntax.
  const [synonymTerms, { expansion, fallback, fallbackAfterMatches, corrected, ...semantic }] = await Promise.all([
    filters.nameSearch ? expandFallbackTerms(filters.nameSearch, { spelling: false }) : Promise.resolve([]),
    fetchPopSGQueryEmbedding(filters.nameSearch.trim(), signal),
  ]);
  // The spelling fix comes back with the embedding call, so no extra serial round-trip.
  const fallbackTerms = addCorrectedTerm(synonymTerms, corrected);
  const searchFilters = {
    licensor: filters.licensor,
    property: filters.property,
    query: buildPopSGV2WebsearchQuery(fallbackTerms),
    extensions: filters.fileTypes,
    preview: filters.thumbStatus,
  };
  // Semantic name expansion (#1430) and a known name inside the words (#887)
  // follow the keyword matches so word matches always rank above meaning guesses.
  const afterTerm = fallback && fallbackAfterMatches ? fallback : expansion;
  let fallbackQuery = afterTerm
    ? buildPopSGV2WebsearchQuery(await expandFallbackTerms(afterTerm, afterTerm === expansion ? { spelling: false } : undefined))
    : null;
  const fetchChunk = async (offset: number, limit: number) => {
    const { data, error } = await supabase.rpc("search_style_guide_library_v2", buildPopSGV2Args({
      mode,
      filters: searchFilters,
      sortField,
      sortDirection,
      limit,
      offset,
      fallbackQuery,
      ...semantic,
    })).abortSignal(signal ?? new AbortController().signal);
    if (error) throw error;
    const payload = parsePopSGV2Payload(data);
    if (payload.result_mode !== mode) {
      throw new Error("PopSG search returned results for the wrong display mode.");
    }
    return payload;
  };

  let first = await fetchChunk(pageOffset, Math.min(pageSize, POPSG_SEARCH_RPC_LIMIT));
  // Every word must match, so one extra or misspelt word can empty the page.
  // Only then search the known name, semantic name expansion, or nearest spelling;
  // a search that finds anything pays nothing extra.
  const emptyFallback = fallback ?? expansion;
  if (emptyFallback && first.total === 0) {
    searchFilters.query = fallbackQuery ?? buildPopSGV2WebsearchQuery(await expandFallbackTerms(emptyFallback));
    fallbackQuery = null;
    first = await fetchChunk(pageOffset, Math.min(pageSize, POPSG_SEARCH_RPC_LIMIT));
  }
  const continuationOffsets = getPopSGV2ContinuationOffsets(pageOffset, pageSize, first.total);
  const continuations = await Promise.all(
    continuationOffsets.map((offset) => fetchChunk(
      offset,
      Math.min(POPSG_SEARCH_RPC_LIMIT, Math.max(1, first.total - offset)),
    )),
  );
  const results = [first, ...continuations].flatMap((payload) => payload.results);

  if (mode === "guides") {
    const guides = results.map(mapPopSGV2Guide);
    // #1430 Step 9: the RPC now returns whole-guide totals; skip the extra
    // summary requests. The fetch below remains only for a deploy-overlap row.
    if (results.every(hasInlineGuideSummary)) {
      return { rows: guides as StyleGuideGroup[], total: first.total };
    }
    // v2 owns membership, filters, order, totals, and paging. Its guide rows do
    // not include total bytes, so enrich only visible guide identities from the
    // materialized summary, never the entire root or the 217k file table.
    const summaryColumns = "root_label,directory_path,licensor_name,property_folder,style_guide_folder,style_guide_name,file_count,total_size_bytes";
    const fetchSummaryChunk = async (identityFilter: string, from: number, to: number, includeCount = false) => {
      const { data, error, count } = await supabase
        .from("style_guide_file_groups")
        .select(summaryColumns, includeCount ? { count: "exact" } : undefined)
        .or(identityFilter)
        .order("group_key", { ascending: true })
        .range(from, to);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0 };
    };
    const summaryBatches = await Promise.all(buildPopSGSummaryIdentityFilters(guides).map(async (identityFilter) => {
      const firstSummary = await fetchSummaryChunk(identityFilter, 0, POPSG_SUMMARY_PAGE_SIZE - 1, true);
      const summaryOffsets = getPopSGSummaryContinuationOffsets(firstSummary.total);
      const summaryContinuations = await Promise.all(summaryOffsets.map((offset) => fetchSummaryChunk(
        identityFilter,
        offset,
        Math.min(offset + POPSG_SUMMARY_PAGE_SIZE - 1, firstSummary.total - 1),
      )));
      return [firstSummary, ...summaryContinuations].flatMap((chunk) => chunk.rows);
    }));
    const summaryRows = summaryBatches.flat();
    return {
      rows: enrichPopSGV2Guides(guides, summaryRows) as StyleGuideGroup[],
      total: first.total,
    };
  }

  return { rows: results.map(mapPopSGV2File) as StyleGuideFile[], total: first.total };
}

async function fetchPopSGWholeGuides(licensor: string, property: string, signal: AbortSignal) {
  const fetchRows = async (from: number) => {
    let q = supabase
      .from("style_guide_file_groups")
      .select(
        "root_label,directory_path,licensor_name,property_folder,style_guide_folder,style_guide_name,file_count,latest_modified_at,total_size_bytes,sample_thumbnail_url",
        from === 0 ? { count: "exact" } : undefined,
      );
    if (licensor !== "all") q = q.eq("licensor_name", licensor);
    if (property !== "all") q = q.eq("property_folder", property);
    const { data, error, count } = await q
      .order("group_key", { ascending: true })
      .range(from, from + POPSG_SUMMARY_PAGE_SIZE - 1)
      .abortSignal(signal);
    if (error) throw error;
    return { rows: data ?? [], total: count ?? 0 };
  };
  const first = await fetchRows(0);
  const offsets: number[] = [];
  for (let from = POPSG_SUMMARY_PAGE_SIZE; from < first.total; from += POPSG_SUMMARY_PAGE_SIZE) offsets.push(from);
  const rest = await Promise.all(offsets.map(fetchRows));
  const rows = [first, ...rest].flatMap((chunk) => chunk.rows);
  if (rows.length < first.total) throw new Error("PopSG guide list came back incomplete. Please try again.");
  return groupPopSGFolderRows(rows);
}

// ── Folder tree sidebar ──────────────────────────────────────────────

function FolderTree({
  tree,
  licensor,
  property,
  onSelect,
}: {
  tree: TreeNode[];
  licensor: string;
  property: string;
  onSelect: (l: string, p: string) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(() => {
    const s = new Set<string>();
    if (licensor !== "all") s.add(licensor);
    return s;
  });

  const toggle = (l: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(l)) next.delete(l); else next.add(l);
      return next;
    });

  return (
    <nav className="space-y-0.5">
      <button
        onClick={() => onSelect("all", "all")}
        className={cn(
          "w-full flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
          licensor === "all"
            ? "bg-primary/10 text-primary"
            : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <LayoutList className="h-3.5 w-3.5 shrink-0" />
        All files
      </button>

      {tree.map((node) => {
        const isOpen = open.has(node.licensor);
        const isActive = licensor === node.licensor;

        return (
          <Collapsible key={node.licensor} open={isOpen} onOpenChange={() => toggle(node.licensor)}>
            <div className="flex items-center">
              <CollapsibleTrigger asChild>
                <button className="p-0.5 text-muted-foreground hover:text-foreground">
                  {isOpen
                    ? <ChevronDown className="h-3.5 w-3.5" />
                    : <ChevronRight className="h-3.5 w-3.5" />}
                </button>
              </CollapsibleTrigger>
              <button
                onClick={() => onSelect(node.licensor, "all")}
                className={cn(
                  "flex-1 flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium transition-colors",
                  isActive && property === "all"
                    ? "bg-primary/10 text-primary"
                    : "text-foreground hover:bg-muted",
                )}
              >
                {isOpen
                  ? <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  : <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                <span className="truncate">{node.licensor}</span>
              </button>
            </div>

            <CollapsibleContent>
              <div className="ml-7 mt-0.5 space-y-0.5">
                {node.properties.map((prop) => (
                  <button
                    key={prop}
                    onClick={() => onSelect(node.licensor, prop)}
                    className={cn(
                      "w-full flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors",
                      isActive && property === prop
                        ? "bg-primary/10 text-primary font-medium"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Folder className="h-3 w-3 shrink-0" />
                    <span className="truncate">{prop}</span>
                  </button>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        );
      })}
    </nav>
  );
}

// ── File detail sheet ────────────────────────────────────────────────

function FileDetailSheet({
  file,
  siblings,
  scope,
  onNavigate,
  onClose,
  onCloseAutoFocus,
}: {
  file: StyleGuideFile | null;
  siblings: StyleGuideFile[];
  scope: "page" | "guide";
  onNavigate: (file: StyleGuideFile) => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const index = file ? siblings.findIndex((sibling) => sibling.id === file.id) : -1;
  const prev = index > 0 ? siblings[index - 1] : null;
  const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!file || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { currentTarget: sheet, target } = event;
    if (
      !(target instanceof Element) ||
      target.closest('[role="dialog"]') !== sheet ||
      !sheet.contains(document.activeElement) ||
      target.closest('input, textarea, select, [contenteditable], [role="slider"], [role="combobox"]')
    ) return;

    const adjacent = event.key === "ArrowLeft" ? prev : event.key === "ArrowRight" ? next : null;
    if (!adjacent) return;
    event.preventDefault();
    onNavigate(adjacent);
  };

  return (
    <Sheet open={!!file} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        className="w-[96vw] overflow-y-auto sm:max-w-[96vw] lg:w-[90vw] lg:max-w-[90vw]"
        onKeyDown={handleKeyDown}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {file && (() => {
          const pathSegments = file.relative_path.split("/").filter(Boolean);
          return (
            <>
              <SheetHeader className="mb-4">
                <SheetTitle className="truncate text-lg font-semibold">{file.filename}</SheetTitle>
                <SheetDescription className="sr-only">File preview and metadata</SheetDescription>
              </SheetHeader>

              <div className="flex flex-col gap-6 lg:flex-row">
              {/* Thumbnail */}
              <div className="relative mb-4 flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/30 lg:mb-0 lg:aspect-auto lg:h-[80vh] lg:flex-1">
                {index >= 0 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous file"
                      aria-disabled={!prev}
                      onClick={() => prev && onNavigate(prev)}
                      className="absolute left-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-border bg-background/90 p-3 shadow-md transition hover:bg-background aria-disabled:opacity-30"
                    >
                      <ChevronLeft className="h-7 w-7" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next file"
                      aria-disabled={!next}
                      onClick={() => next && onNavigate(next)}
                      className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-border bg-background/90 p-3 shadow-md transition hover:bg-background aria-disabled:opacity-30"
                    >
                      <ChevronRight className="h-7 w-7" />
                    </button>
                  </>
                )}
                <span role="status" className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-background/90 px-3 py-1 text-xs shadow">
                  {index < 0
                    ? "This file is outside the current results."
                    : `${index + 1} / ${siblings.length} ${scope === "page" ? "on this page" : "in this guide"}`}
                </span>
                {file.thumbnail_url ? (
                  <img key={file.id} src={file.thumbnail_url} alt={file.filename} className="h-full w-full object-contain" />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <ImageOff className="h-10 w-10" />
                    <span className="text-xs">
                      {file.thumbnail_error && file.thumbnail_error !== "unsupported type"
                        ? "Preview failed"
                        : "No preview"}
                    </span>
                  </div>
                )}
              </div>

              <div className="lg:w-80 lg:shrink-0">
              {file.thumbnail_url && (
                <Button
                  className="mb-4 w-full gap-2"
                  onClick={async () => {
                    const url = file.thumbnail_url!;
                    const name = `${file.filename.replace(/\.[^.]+$/, "")}-preview${url.match(/\.(jpe?g|png|webp)(?:\?|$)/i)?.[0].replace(/\?$/, "") ?? ".jpg"}`;
                    try {
                      // Spaces has no CORS; use the same-origin /spaces/ proxy (nginx.conf).
                      const u = new URL(url);
                      const fetchUrl = u.hostname.endsWith("digitaloceanspaces.com") ? `/spaces${u.pathname}${u.search}` : url;
                      const res = await fetch(fetchUrl);
                      if (!res.ok) throw new Error(String(res.status));
                      const href = URL.createObjectURL(await res.blob());
                      const a = document.createElement("a");
                      a.href = href;
                      a.download = name;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                      setTimeout(() => URL.revokeObjectURL(href), 1000);
                    } catch {
                      window.open(url, "_blank", "noopener");
                    }
                  }}
                >
                  <Download className="h-4 w-4" />
                  Download preview
                </Button>
              )}
              {/* Path breadcrumbs */}
              <div className="mb-4">
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Location
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  {pathSegments.map((seg, i) => (
                    <span key={i} className="flex items-center gap-1">
                      {i > 0 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[11px]",
                          i === pathSegments.length - 1
                            ? "bg-primary/10 text-primary font-medium"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {seg}
                      </span>
                    </span>
                  ))}
                </div>
                <p className="mt-1.5 font-mono text-[10px] text-muted-foreground/70 break-all">
                  {file.relative_path}
                </p>
              </div>

              {/* Metadata rows */}
              <dl className="divide-y divide-border rounded-lg border border-border overflow-hidden text-xs">
                {[
                  {
                    icon: <FileText className="h-3.5 w-3.5" />,
                    label: "Type",
                    value: file.file_extension
                      ? file.file_extension.replace(/^\./, "").toUpperCase()
                      : "—",
                  },
                  {
                    icon: <HardDrive className="h-3.5 w-3.5" />,
                    label: "Size",
                    value: formatBytes(file.size_bytes),
                  },
                  {
                    icon: <CalendarDays className="h-3.5 w-3.5" />,
                    label: "Modified",
                    value: formatDate(file.modified_at),
                  },
                  {
                    icon: <Folder className="h-3.5 w-3.5" />,
                    label: "Licensor",
                    value: file.licensor_name ?? "—",
                  },
                  {
                    icon: <Folder className="h-3.5 w-3.5" />,
                    label: "Property",
                    value: file.property_folder ?? "—",
                  },
                  {
                    icon: <FileText className="h-3.5 w-3.5" />,
                    label: "Likeness",
                    value: talentLikenessLabel(file.has_talent_likeness),
                  },
                ].map(({ icon, label, value }) => (
                  <div key={label} className="flex items-center gap-3 bg-card px-3 py-2">
                    <span className="text-muted-foreground">{icon}</span>
                    <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
                    <dd className="font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
              </div>
              </div>
            </>
          );
        })()}
      </SheetContent>
    </Sheet>
  );
}

function GuideDetailSheet({
  group,
  onClose,
  onCloseAutoFocus,
  onOpenFile,
}: {
  group: StyleGuideGroup | null;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onOpenFile: (file: StyleGuideFile, siblings: StyleGuideFile[]) => void;
}) {
  const { data: files = [], isLoading, error: filesError } = useQuery({
    queryKey: ["popsg", "guide-files", group?.group_key],
    meta: { showsOwnError: true },
    enabled: !!group,
    queryFn: async () => {
      if (!group) return [];
      const chunkSize = 1_000;
      const maxFiles = 5_000;
      const memberPaths = group.member_directory_paths?.length
        ? group.member_directory_paths
        : [group.directory_path];
      const fetchChunk = async (from: number, to: number) => {
        let q = supabase
          .from("style_guide_files")
          .select(
            "id,filename,relative_path,directory_path,file_extension,licensor_name,property_folder,thumbnail_url,thumbnail_error,size_bytes,modified_at,has_talent_likeness",
            { count: "exact" },
          )
          .eq("is_active", true);

        q = group.root_label === null ? q.is("root_label", null) : q.eq("root_label", group.root_label);
        q = q.in("directory_path", memberPaths);

        const { data, error, count } = await q
          .order("modified_at", { ascending: false, nullsFirst: false })
          .order("filename", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to);
        if (error) throw error;
        return { rows: (data ?? []) as StyleGuideFile[], total: count ?? 0 };
      };

      // v2 guide identity intentionally spans every matching directory. Fetch
      // that exact root/licensor/property/folder identity in bounded chunks;
      // directory_path would incorrectly show only one part of the guide.
      const first = await fetchChunk(0, chunkSize - 1);
      if (first.total > maxFiles) {
        throw new Error("This style guide exceeds the bounded detail limit.");
      }
      const offsets = Array.from(
        { length: Math.max(0, Math.ceil(first.total / chunkSize) - 1) },
        (_, index) => (index + 1) * chunkSize,
      );
      const remaining = await Promise.all(
        offsets.map((offset) => fetchChunk(offset, Math.min(offset + chunkSize - 1, first.total - 1))),
      );
      return [first, ...remaining].flatMap((chunk) => chunk.rows);
    },
  });

  return (
    <Sheet open={!!group} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        className="w-[96vw] overflow-y-auto sm:max-w-[96vw] lg:w-[90vw] lg:max-w-[90vw]"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {group && (
          <>
            <SheetHeader className="mb-4">
              <SheetTitle className="truncate text-lg font-semibold">{group.style_guide_name}</SheetTitle>
              <SheetDescription className="sr-only">Style guide files and metadata</SheetDescription>
            </SheetHeader>

            <div className="mb-4 space-y-2 rounded-md border border-border bg-muted/20 p-3 text-xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Folder className="h-3.5 w-3.5" />
                <span className="break-all">{group.directory_path}</span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                <span>{group.file_count.toLocaleString()} file{group.file_count === 1 ? "" : "s"}</span>
                <span>{formatBytes(group.total_size_bytes)}</span>
                <span>{formatDate(group.latest_modified_at)}</span>
              </div>
            </div>

            {isLoading ? (
              <div className="flex h-24 items-center justify-center text-xs text-muted-foreground">
                Loading files…
              </div>
            ) : filesError ? (
              <div className="flex h-24 items-center justify-center text-xs text-destructive">
                Unable to load this style guide.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
                {files.map((file) => (
                  <FileCard
                    key={file.id}
                    file={file}
                    onClick={() => {
                      onClose();
                      onOpenFile(file, files);
                    }}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ── Empty state ──────────────────────────────────────────────────────

function EmptyState({ hasFilters }: { hasFilters: boolean }) {
  if (hasFilters) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Search className="mb-3 h-8 w-8 text-muted-foreground/50" />
        <p className="text-sm font-medium text-foreground">No files match these filters</p>
        <p className="mt-1 text-xs text-muted-foreground">Try widening your search or selecting a different folder.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="mb-6 flex justify-center">
        <div className="rounded-full bg-muted p-4">
          <FolderOpen className="h-8 w-8 text-muted-foreground" />
        </div>
      </div>
      <h2 className="mb-2 text-base font-semibold text-foreground">No style guides yet</h2>
      <p className="mb-8 text-sm text-muted-foreground">
        The Bridge Agent needs to crawl the NAS and push file metadata here.
      </p>

      <ol className="space-y-4 text-left">
        {[
          {
            n: 1,
            title: "Ensure a bridge agent is paired in PopDAM",
            body: "The same bridge agent handles both PopDAM and PopSG. Pair it in PopDAM Settings.",
          },
          {
            n: 2,
            title: "Set PopSG scan roots",
            body: "In PopDAM Settings → Style Guide, configure STYLE_GUIDE_SCAN_ROOTS (e.g. /nas/styleguides).",
          },
          {
            n: 3,
            title: "Trigger the first crawl",
            body: "Click the Sync button above. The agent picks it up on its next heartbeat and files appear here.",
          },
        ].map(({ n, title, body }) => (
          <li key={n} className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
              {n}
            </span>
            <div>
              <p className="text-sm font-medium text-foreground">{title}</p>
              <p className="text-xs text-muted-foreground">{body}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-8">
        <Button variant="outline" size="sm" asChild>
          <a href="/settings" className="gap-1.5 inline-flex items-center">
            Go to Settings <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </Button>
      </div>
    </div>
  );
}

function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message = error instanceof Error ? error.message : "Unable to load style guides.";

  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center justify-center py-16 text-center">
      <div className="mb-4 rounded-full bg-destructive/10 p-4 text-destructive">
        <AlertCircle className="h-8 w-8" />
      </div>
      <h2 className="mb-2 text-base font-semibold text-foreground">Style guides could not load</h2>
      <p className="mb-6 text-sm text-muted-foreground">{message}</p>
      <Button variant="outline" size="sm" onClick={onRetry} className="gap-1.5">
        <RefreshCw className="h-3.5 w-3.5" />
        Retry
      </Button>
    </div>
  );
}

// ── File card ─────────────────────────────────────────────────────────

function FileCard({ file, onClick }: { file: StyleGuideFile; onClick: (event: MouseEvent<HTMLButtonElement>) => void }) {
  const segments = file.relative_path.split("/").filter(Boolean);
  const propertyLabel = file.property_folder ?? segments[1] ?? "";
  const subfolders = segments.slice(2, -1);

  return (
    <button
      onClick={onClick}
      className="group w-full text-left overflow-hidden rounded-lg border border-border bg-card transition-all hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="relative aspect-square bg-muted/30">
        {file.thumbnail_url ? (
          <img
            src={file.thumbnail_url}
            alt={file.filename}
            loading="lazy"
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
            <ImageOff className="h-6 w-6" />
            <span className="text-[10px]">no preview</span>
          </div>
        )}
        {file.file_extension && (
          <Badge
            variant="secondary"
            className="absolute right-1.5 top-1.5 px-1.5 py-0 text-[10px] uppercase"
          >
            {file.file_extension.replace(/^\./, "")}
          </Badge>
        )}
      </div>
      <div className="space-y-0.5 p-2">
        <div className="truncate text-xs font-medium text-foreground" title={file.filename}>
          {file.filename}
        </div>
        <div className="truncate text-[10px] text-muted-foreground" title={file.relative_path}>
          {file.licensor_name ?? "?"}
          {propertyLabel ? ` / ${propertyLabel}` : ""}
          {subfolders.length > 0 ? ` / …` : ""}
        </div>
        <div className="flex justify-between text-[10px] text-muted-foreground">
          <span>{formatBytes(file.size_bytes)}</span>
          <span>{formatDate(file.modified_at)}</span>
        </div>
      </div>
    </button>
  );
}

function GuideCard({ group, onClick }: { group: StyleGuideGroup; onClick: (event: MouseEvent<HTMLButtonElement>) => void }) {
  const location = [group.licensor_name, group.property_folder].filter(Boolean).join(" / ");

  return (
    <button
      onClick={onClick}
      className="group w-full text-left overflow-hidden rounded-lg border border-border bg-card transition-all hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="relative aspect-square bg-muted/30">
        {group.sample_thumbnail_url ? (
          <img
            src={group.sample_thumbnail_url}
            alt={group.style_guide_name}
            loading="lazy"
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
            <FolderOpen className="h-7 w-7" />
            <span className="text-[10px]">style guide</span>
          </div>
        )}
        <Badge
          variant="secondary"
          className="absolute right-1.5 top-1.5 px-1.5 py-0 text-[10px]"
        >
          {group.file_count} file{group.file_count === 1 ? "" : "s"}
        </Badge>
      </div>
      <div className="space-y-0.5 p-2">
        <div className="truncate text-xs font-medium text-foreground" title={group.style_guide_name}>
          {group.style_guide_name}
        </div>
        <div className="truncate text-[10px] text-muted-foreground" title={group.directory_path}>
          {location || group.directory_path}
        </div>
        <div className="flex justify-between text-[10px] text-muted-foreground">
          <span>{formatBytes(group.total_size_bytes)}</span>
          <span>{formatDate(group.latest_modified_at)}</span>
        </div>
      </div>
    </button>
  );
}

// ── Main page ─────────────────────────────────────────────────────────

export default function PopSGLibraryPage() {
  const [licensor, setLicensor] = useState<string>("all");
  const [property, setProperty] = useState<string>("all");
  const [nameSearch, setNameSearch] = useState<string>("");
  // Each search is a multi-second RPC; wait for typing to pause so one search
  // sends one request instead of one per keystroke (popcre/shared-db#4210).
  const [debouncedNameSearch, setDebouncedNameSearch] = useState<string>("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedNameSearch(nameSearch.trim()), POPSG_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [nameSearch]);
  const [fileTypes, setFileTypes] = useState<string[]>([]);
  const [thumbStatus, setThumbStatus] = useState<ThumbStatus>("any");
  const [displayMode, setDisplayMode] = useState<PopSGDisplayMode>("guides");
  const [sortField, setSortField] = useState<PopSGSortField>("modified_at");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<PageSize>(60);
  const [filePreview, setFilePreview] = useState<{
    file: StyleGuideFile;
    guideFiles: StyleGuideFile[] | null;
  } | null>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<StyleGuideGroup | null>(null);

  const crawlProgress = useCrawlProgress();
  const { crawlTriggered, handleTriggerCrawl } = useCrawlLifecycle(crawlProgress, "trigger-style-guide-crawl");

  const crawlActive = crawlProgress.status === "queued" || crawlProgress.status === "running" || crawlTriggered;

  // Build folder tree using the style_guide_folders view (distinct licensor/property pairs)
  const { data: tree = [], error: treeError, refetch: refetchTree } = useQuery<TreeNode[]>({
    queryKey: ["popsg", "tree"],
    meta: { showsOwnError: true },
    queryFn: async () => {
      // Read every page: a single capped request dropped later licensors (#1103).
      const rows = await fetchAllPopSGFolderRows<{ licensor_name: string | null; property_folder: string | null }>(
        (from, to) => supabase
          .from("style_guide_folders")
          .select("licensor_name,property_folder")
          .order("licensor_name")
          .order("property_folder")
          .range(from, to),
      );

      const map = new Map<string, Set<string>>();
      for (const r of rows) {
        if (!r.licensor_name) continue;
        if (!map.has(r.licensor_name)) map.set(r.licensor_name, new Set());
        if (r.property_folder) map.get(r.licensor_name)!.add(r.property_folder);
      }
      return Array.from(map.entries())
        .map(([l, props]) => ({ licensor: l, properties: Array.from(props).sort() }))
        .sort((a, b) => a.licensor.localeCompare(b.licensor));
    },
    staleTime: 60_000,
  });

  const filters = useMemo(
    () => ({ licensor, property, nameSearch: debouncedNameSearch, fileTypes, thumbStatus }),
    [licensor, property, debouncedNameSearch, fileTypes, thumbStatus],
  );

  const queryClient = useQueryClient();
  const wholeGuidesKey = canUsePopSGV2("guides", filters.thumbStatus, sortField, sortDirection, filters.nameSearch)
    ? null
    : ["popsg", "whole-guides", filters.licensor, filters.property];
  const { data: groupResults, isLoading: groupsLoading, refetch: refetchGroups, isFetching: groupsFetching, error: groupsError } = useQuery({
    queryKey: ["popsg", "groups", filters, sortField, sortDirection, page, pageSize],
    meta: { showsOwnError: true },
    enabled: displayMode === "guides",
    queryFn: async ({ signal }) => {
      if (!wholeGuidesKey) {
        return fetchPopSGV2Page("guides", filters, sortField, sortDirection, page, pageSize, signal);
      }

      // search_style_guide_library_v2 has no size or name-descending order and no
      // "whole guide has no preview" filter. The summary view holds one row per
      // folder, so group it into guides before filtering, counting and paging.
      const guides = await queryClient.fetchQuery({
        queryKey: wholeGuidesKey,
        queryFn: ({ signal: groupSignal }) => fetchPopSGWholeGuides(filters.licensor, filters.property, groupSignal),
        staleTime: 60_000,
      });
      const selected = selectPopSGWholeGuides(guides, filters.thumbStatus, sortField, sortDirection);
      return {
        rows: selected.slice(page * pageSize, (page + 1) * pageSize) as StyleGuideGroup[],
        total: selected.length,
      };
    },
  });

  const { data: fileResults, isLoading: filesLoading, refetch: refetchFiles, isFetching: filesFetching, error: filesError } = useQuery({
    queryKey: ["popsg", "files", filters, sortField, sortDirection, page, pageSize],
    meta: { showsOwnError: true },
    enabled: displayMode === "files",
    queryFn: async ({ signal }) => {
      if (canUsePopSGV2("files", filters.thumbStatus, sortField, sortDirection, filters.nameSearch)) {
        return fetchPopSGV2Page("files", filters, sortField, sortDirection, page, pageSize, signal);
      }

      // See the guide-mode compatibility note above. These are the only
      // remaining whole-library view reads after the v2 cutover.
      let q = supabase
        .from("style_guide_files")
        .select(
          "id,filename,relative_path,directory_path,file_extension,licensor_name,property_folder,thumbnail_url,thumbnail_error,size_bytes,modified_at",
          { count: "exact" },
        )
        .eq("is_active", true);

      if (filters.licensor !== "all") q = q.eq("licensor_name", filters.licensor);
      if (filters.property !== "all") q = q.eq("property_folder", filters.property);
      if (filters.nameSearch) {
        // Search the full relative path (which includes the directory path AND
        // the filename), so a franchise query like "spiderman" returns every
        // file living under a "Marvel Style Guide/Spider-Man/…" path — not just
        // files whose SKU-coded name happens to contain it. Synonym/separator-
        // expanded so "spiderman" reaches the stored "Spider-Man".
        // Uses the raw-column trigram GIN index idx_sgf_relative_path_trgm
        // (gin (relative_path gin_trgm_ops)) — a lower()-expression index would
        // NOT serve PostgREST's `ilike`, so ILIKE must hit a raw-column index.
        const terms = await expandFallbackTerms(filters.nameSearch);
        const clauses = terms.map((t) => `relative_path.ilike.%${t.replace(/[%_]/g, "\\$&")}%`);
        if (clauses.length > 0) q = q.or(clauses.join(","));
      }
      if (filters.fileTypes.length > 0) q = q.in("file_extension", filters.fileTypes);
      if (filters.thumbStatus === "has") q = q.not("thumbnail_url", "is", null);
      if (filters.thumbStatus === "missing") q = q.is("thumbnail_url", null);

      if (sortField === "modified_at") {
        q = q.order("modified_at", { ascending: sortDirection === "asc", nullsFirst: false });
      } else if (sortField === "size") {
        q = q.order("size_bytes", { ascending: sortDirection === "asc", nullsFirst: false });
      } else {
        q = q.order("filename", { ascending: sortDirection === "asc" });
      }
      q = q.order("licensor_name", { ascending: true, nullsFirst: false })
        .order("property_folder", { ascending: true, nullsFirst: false })
        .range(page * pageSize, page * pageSize + pageSize - 1);

      const { data, error, count } = await q.abortSignal(signal);
      if (error) throw error;
      return { rows: (data ?? []) as StyleGuideFile[], total: count ?? 0 };
    },
  });

  const groups = groupResults?.rows ?? [];
  const rows = (fileResults?.rows ?? []) as StyleGuideFile[];
  const total = displayMode === "guides" ? groupResults?.total ?? 0 : fileResults?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const hasFilters =
    licensor !== "all" ||
    property !== "all" ||
    !!nameSearch.trim() ||
    fileTypes.length > 0 ||
    thumbStatus !== "any";
  const activeFilterCount =
    (licensor !== "all" ? 1 : 0) + (property !== "all" ? 1 : 0) + (fileTypes.length > 0 ? 1 : 0) + (thumbStatus !== "any" ? 1 : 0);
  const hasAnyData = tree.length > 0;
  const queryError = (displayMode === "guides" ? groupsError : filesError) || treeError;
  const isLoading = displayMode === "guides" ? groupsLoading : filesLoading;
  const isFetching = displayMode === "guides" ? groupsFetching : filesFetching;
  const refetch = async () => {
    if (displayMode === "files") return refetchFiles();
    // Manual refresh must also refresh the folder rows reused by paging and sorting.
    if (wholeGuidesKey) {
      await queryClient.invalidateQueries({ queryKey: wholeGuidesKey, exact: true, refetchType: "none" });
    }
    return refetchGroups();
  };

  const toggleFileType = (ext: string) => {
    setFileTypes((prev) => prev.includes(ext) ? prev.filter((t) => t !== ext) : [...prev, ext]);
    setPage(0);
  };

  const clearAllFilters = () => {
    setLicensor("all");
    setProperty("all");
    setNameSearch("");
    setFileTypes([]);
    setThumbStatus("any");
    setPage(0);
  };

  const restorePreviewFocus = (event: Event) => {
    event.preventDefault();
    if (previewTrigger.current?.isConnected) {
      previewTrigger.current.focus();
    } else {
      searchInput.current?.focus();
    }
  };

  const handleDisplayModeChange = (mode: PopSGDisplayMode) => {
    setDisplayMode(mode);
    if (mode === "guides") setFileTypes([]);
    setPage(0);
  };

  const handleTreeSelect = (l: string, p: string) => {
    setLicensor(l);
    setProperty(p);
    setPage(0);
  };

  const handlePageSizeChange = (val: string) => {
    setPageSize(Number(val) as PageSize);
    setPage(0);
  };

  const clearAllButton = hasFilters && (
    <button
      onClick={clearAllFilters}
      className="text-[10px] text-primary hover:underline"
    >
      Clear all
    </button>
  );

  // The sidebar stays mounted (hidden) while the narrow-screen sheet is open, so
  // each copy needs its own radio group name or the browser treats them as one.
  const renderFilters = (radioName: string) => (
    <div className="flex-1 overflow-y-auto">
      {displayMode === "files" && (
        <div className="border-b border-border px-3 py-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            File type
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {FILE_TYPE_OPTIONS.map((ext) => (
              <label
                key={ext}
                className="flex items-center gap-1.5 cursor-pointer text-xs hover:text-foreground"
              >
                <Checkbox
                  checked={fileTypes.includes(ext)}
                  onCheckedChange={() => toggleFileType(ext)}
                  className="h-3.5 w-3.5"
                />
                <span className="uppercase">{ext}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Thumbnail status */}
      <div className="border-b border-border px-3 py-3">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {displayMode === "guides" && !!nameSearch.trim() ? "Matching file preview" : "Preview"}
        </p>
        <div className="space-y-1">
          {([
            { value: "any", label: "Any" },
            { value: "has", label: "Has preview" },
            { value: "missing", label: "No preview" },
          ] as const).map((opt) => (
            <label
              key={opt.value}
              className="flex items-center gap-1.5 cursor-pointer text-xs hover:text-foreground"
            >
              <input
                type="radio"
                name={radioName}
                checked={thumbStatus === opt.value}
                onChange={() => { setThumbStatus(opt.value); setPage(0); }}
                className="h-3 w-3"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Folder tree */}
      <div className="px-3 py-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Folders
          </p>
          <span className="text-[10px] text-muted-foreground">
            {total.toLocaleString()} {displayMode === "guides" ? "guides" : "files"}
          </span>
        </div>
        <FolderTree
          tree={tree}
          licensor={licensor}
          property={property}
          onSelect={handleTreeSelect}
        />
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0">
      {/* ── Sidebar ── */}
      {hasAnyData && (
        <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-background lg:flex">
          <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Filters
            </span>
            {clearAllButton}
          </div>
          {renderFilters("thumb-status")}
        </aside>
      )}

      {/* ── Main ── */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Crawl in-progress banner */}
        {crawlActive && (
          <div className="relative border-b border-border bg-card overflow-hidden">
            <div className="absolute inset-x-0 top-0 h-[2px]">
              <div className="h-full w-[200%] bg-gradient-to-r from-transparent via-primary to-transparent animate-[shimmer_2s_linear_infinite]" />
            </div>
            <div className="flex items-center gap-2 px-4 py-2 text-xs">
              <span className="h-2 w-2 rounded-full bg-success animate-pulse shrink-0" />
              <span className="font-medium">
                {crawlProgress.status === "queued" || crawlTriggered ? "Crawl queued" : "Crawling"}
              </span>
              <span className="text-muted-foreground">
                — Bridge Agent is scanning the NAS. Files will appear when complete.
              </span>
            </div>
          </div>
        )}

        {/* Header bar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2.5">
          <h1 className="text-sm font-semibold text-foreground shrink-0">Style Guide Library</h1>

          {/* Breadcrumb of active filter */}
          {licensor !== "all" && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <ChevronRight className="h-3.5 w-3.5" />
              <button onClick={() => handleTreeSelect(licensor, "all")} className="hover:text-foreground">
                {licensor}
              </button>
              {property !== "all" && (
                <>
                  <ChevronRight className="h-3.5 w-3.5" />
                  <span className="text-foreground font-medium">{property}</span>
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
            {/* Narrow screens: the sidebar is hidden, so open the same filters in a sheet */}
            {hasAnyData && (
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs lg:hidden">
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Filters
                    {activeFilterCount > 0 && (
                      <Badge className="h-4 min-w-4 justify-center px-1 text-[10px]">{activeFilterCount}</Badge>
                    )}
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="flex w-72 max-w-[85vw] flex-col gap-0 p-0">
                  <SheetHeader className="flex-row items-center justify-between space-y-0 border-b border-border py-3 pl-3 pr-12">
                    <SheetTitle className="text-sm font-semibold">Filters</SheetTitle>
                    <SheetDescription className="sr-only">Filter the style guide library</SheetDescription>
                    {clearAllButton}
                  </SheetHeader>
                  {renderFilters("thumb-status-sheet")}
                </SheetContent>
              </Sheet>
            )}

            <div className="flex rounded-md border border-border">
              <Button
                variant="ghost"
                size="sm"
                className={cn("h-8 rounded-r-none gap-1.5 px-2.5 text-xs", displayMode === "guides" && "bg-accent")}
                onClick={() => handleDisplayModeChange("guides")}
              >
                <Layers className="h-3.5 w-3.5" />
                Style Guides
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={cn("h-8 rounded-l-none border-l border-border gap-1.5 px-2.5 text-xs", displayMode === "files" && "bg-accent")}
                onClick={() => handleDisplayModeChange("files")}
              >
                <Files className="h-3.5 w-3.5" />
                Files
              </Button>
            </div>

            {/* Filename search */}
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-8 w-48 pl-8 text-xs"
                placeholder={displayMode === "guides" ? "Search guides…" : "Search filename…"}
                ref={searchInput}
                value={nameSearch}
                onChange={(e) => {
                  const value = e.target.value;
                  setNameSearch(value);
                  setPage(0);
                }}
              />
            </div>

            {nameSearch.trim() ? (
              <Button variant="outline" size="sm" disabled className="h-8 w-24 text-xs">
                Relevance
              </Button>
            ) : (
              <>
                <Select value={sortField} onValueChange={(v) => { setSortField(v as PopSGSortField); setPage(0); }}>
                  <SelectTrigger className="h-8 w-24 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SORT_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-xs">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => { setSortDirection((v) => v === "asc" ? "desc" : "asc"); setPage(0); }}
                  className="h-8 w-10 px-0 font-mono text-xs"
                  title={sortDirection === "asc" ? "Ascending" : "Descending"}
                >
                  {sortDirection === "asc" ? "↑" : "↓"}
                </Button>
              </>
            )}

            {/* Page size */}
            <Select value={String(pageSize)} onValueChange={handlePageSizeChange}>
              <SelectTrigger className="h-8 w-20 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <SelectItem key={n} value={String(n)} className="text-xs">{n}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              disabled={isFetching}
              className="h-8 gap-1.5"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleTriggerCrawl}
              disabled={crawlActive}
              className="h-8 gap-1.5"
              title="Trigger NAS crawl"
            >
              <RotateCw className={cn("h-3.5 w-3.5", crawlActive && "animate-spin")} />
              <span className="hidden sm:inline">Sync</span>
            </Button>
          </div>
        </div>

        {/* Content area */}
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {queryError ? (
            <ErrorState
              error={queryError}
              onRetry={() => {
                refetchTree();
                refetch();
              }}
            />
          ) : isLoading ? (
            <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
              Loading…
            </div>
          ) : (displayMode === "guides" ? groups.length === 0 : rows.length === 0) ? (
            <EmptyState hasFilters={hasFilters || hasAnyData} />
          ) : (
            <div className="space-y-4">
              {/* Result count — prominent, at the top of the results */}
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {total.toLocaleString()}{" "}
                  {displayMode === "guides" ? `style guide${total === 1 ? "" : "s"}` : `file${total === 1 ? "" : "s"}`}
                </span>
                {(() => {
                  const shown = displayMode === "guides" ? groups.length : rows.length;
                  if (total <= shown) return null;
                  const from = page * pageSize + 1;
                  const to = page * pageSize + shown;
                  return (
                    <span className="text-xs text-muted-foreground">
                      showing {from.toLocaleString()}–{to.toLocaleString()}
                    </span>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {displayMode === "guides"
                  ? groups.map((group) => (
                    <GuideCard key={group.group_key} group={group} onClick={(event) => {
                      previewTrigger.current = event.currentTarget;
                      setSelectedGroup(group);
                    }} />
                  ))
                  : rows.map((f) => (
                    <FileCard key={f.id} file={f} onClick={(event) => {
                      previewTrigger.current = event.currentTarget;
                      setFilePreview({ file: f, guideFiles: null });
                    }} />
                  ))}
              </div>

              <div className="flex items-center justify-end text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Select
                    value={String(pageSize)}
                    onValueChange={(v) => { setPageSize(Number(v) as PageSize); setPage(0); }}
                  >
                    <SelectTrigger className="h-7 w-24 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAGE_SIZE_OPTIONS.map((n) => (
                        <SelectItem key={n} value={String(n)} className="text-xs">
                          {n} / page
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={page === 0}
                  >
                    Previous
                  </Button>
                  <span className="px-1">
                    {page + 1} / {pageCount}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7"
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                    disabled={page >= pageCount - 1}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Detail panel ── */}
      <GuideDetailSheet
        group={selectedGroup}
        onClose={() => setSelectedGroup(null)}
        onCloseAutoFocus={(event) => {
          if (filePreview) event.preventDefault();
          else restorePreviewFocus(event);
        }}
        onOpenFile={(file, guideFiles) => setFilePreview({ file, guideFiles })}
      />
      <FileDetailSheet
        file={filePreview?.file ?? null}
        siblings={filePreview?.guideFiles ?? (displayMode === "files" ? rows : [])}
        scope={filePreview?.guideFiles ? "guide" : "page"}
        onNavigate={(file) => setFilePreview((current) => current && { ...current, file })}
        onClose={() => setFilePreview(null)}
        onCloseAutoFocus={restorePreviewFocus}
      />
    </div>
  );
}

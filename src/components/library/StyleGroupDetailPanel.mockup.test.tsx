import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import StyleGroupDetailPanel from "@/components/library/StyleGroupDetailPanel";
import type { StyleGroup } from "@/hooks/useStyleGroups";

// Supabase mock: every table query resolves from `tables`; unlisted tables
// resolve null so the panel falls back to group-level data.
const h = vi.hoisted(() => {
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  const errors: Record<string, { code: string; message: string }> = {};
  const makeChain = (table: string): Record<string, unknown> => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in", "or", "not", "is"]) {
      chain[m] = () => chain;
    }
    chain.then = (res: unknown, rej: unknown) =>
      Promise.resolve({ data: tables[table] ?? null, error: errors[table] ?? null }).then(res as never, rej as never);
    return chain;
  };
  return { isAdmin: false, tables, errors, makeChain, invoke: vi.fn() };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: h.makeChain,
    schema: () => ({ from: h.makeChain }),
    rpc: vi.fn(async () => ({ data: null, error: null })),
    functions: { invoke: h.invoke },
  },
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), warning: vi.fn(), success: vi.fn() }),
}));

vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: h.isAdmin }) }));

vi.mock("@/components/library/OlderCopiesSection", () => ({
  default: ({ assetId, onSearchStart }: { assetId: string; onSearchStart: () => void }) => (
    <button data-testid="older-copies" onClick={onSearchStart}>{assetId}</button>
  ),
}));

const baseGroup: StyleGroup = {
  id: "g1",
  sku: "VDE86MVSP01",
  folder_path: "/MARVEL/VDE86MVSP01",
  primary_asset_id: "a1",
  asset_count: 2,
  workflow_status: "approved",
  is_licensed: true,
  licensor_id: null,
  licensor_code: "MARVEL",
  licensor_name: "MARVEL",
  property_id: null,
  property_code: null,
  property_name: "Spiderman",
  product_category: "Mat",
  division_code: null,
  division_name: null,
  mg01_code: null,
  mg01_name: null,
  mg02_code: null,
  mg02_name: null,
  mg03_code: null,
  mg03_name: null,
  size_code: null,
  size_name: null,
  thumbnail_url: "https://popdam.nyc3.digitaloceanspaces.com/thumbnails/g1.jpg",
  latest_file_date: null,
  designer_name: null,
  technical_designer_name: null,
  freelancer_name: null,
  designer_conflict: false,
  created_at: "2026-10-26T00:00:00Z",
  updated_at: "2026-10-26T00:00:00Z",
  cover_description: null,
  stage: null,
  customer: null,
  program: null,
};

function assetRow(over: Record<string, unknown>) {
  return {
    id: "a1",
    style_group_id: "g1",
    filename: "Front.ai",
    thumbnail_url: "https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a1.jpg",
    pdf_page2_url: null,
    relative_path: `/MARVEL/VDE86MVSP01/${over.filename ?? "Front.ai"}`,
    is_deleted: false,
    file_size: 1024,
    file_created_at: "2026-10-26T00:00:00Z",
    modified_at: "2026-10-26T00:00:00Z",
    created_at: "2026-10-26T00:00:00Z",
    updated_at: "2026-10-26T00:00:00Z",
    ...over,
  };
}

function renderPanel(group: StyleGroup, width = 420) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <StyleGroupDetailPanel group={group} width={width} onClose={() => {}} />
    </QueryClientProvider>,
  );
}

async function waitForHeroThumbnail(srcPart: string) {
  await waitFor(() => {
    const imgs = screen.getAllByRole("img", { name: baseGroup.sku }) as HTMLImageElement[];
    expect(imgs.some((i) => (i.getAttribute("src") ?? "").includes(srcPart))).toBe(true);
  });
}

function clickMockupButton() {
  fireEvent.click(screen.getByRole("button", { name: "Create product mockup" }));
}

describe("StyleGroupDetailPanel mockup button", () => {
  beforeEach(() => {
    delete h.tables["assets"];
  });

  it("shows the mockup button when the group has a thumbnail", () => {
    renderPanel(baseGroup);
    expect(screen.getByRole("button", { name: "Create product mockup" })).toBeInTheDocument();
  });

  it("opens the tool with the group thumbnail through the /spaces proxy", () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    renderPanel(baseGroup);
    clickMockupButton();
    expect(open).toHaveBeenCalledWith(
      "/mockup/?art=%2Fspaces%2Fthumbnails%2Fg1.jpg&name=VDE86MVSP01#/canvas",
      "_blank",
      "noopener",
    );
    vi.unstubAllGlobals();
  });

  it("non-lenticular group sends single art and matched route", async () => {
    h.tables["assets"] = [assetRow({})];
    const open = vi.fn();
    vi.stubGlobal("open", open);
    renderPanel({ ...baseGroup, item_short_description: "Bombers Framed Print" });
    await waitForHeroThumbnail("thumbnails/a1.jpg");
    clickMockupButton();
    expect(open).toHaveBeenCalledTimes(1);
    const url = open.mock.calls[0][0] as string;
    expect(url.startsWith("/mockup/?art=")).toBe(true);
    expect(url).toContain(encodeURIComponent("/spaces/thumbnails/a1.jpg"));
    expect(url).not.toContain("artB=");
    expect(url.endsWith("#/framed")).toBe(true);
    vi.unstubAllGlobals();
  });

  it("lenticular group sends page renders as A and B", async () => {
    h.tables["assets"] = [
      assetRow({
        pdf_page2_url: "https://popdam.nyc3.digitaloceanspaces.com/pdf-pages/a1_p2.jpg",
      }),
      assetRow({ id: "a2", filename: "Back.ai" }),
    ];
    const open = vi.fn();
    vi.stubGlobal("open", open);
    renderPanel({ ...baseGroup, item_short_description: "Venom Framed Lenticular" });
    // wait for the style-group-assets query to resolve so the hero uses the asset
    await waitForHeroThumbnail("thumbnails/a1.jpg");
    clickMockupButton();
    expect(open).toHaveBeenCalledTimes(1);
    const url = open.mock.calls[0][0] as string;
    const query = url.slice("/mockup/?".length, url.lastIndexOf("#/"));
    const params = new URLSearchParams(query);
    expect(params.get("art")).toBe("/spaces/pdf-pages/a1_p1.jpg");
    expect(params.get("artB")).toBe("/spaces/pdf-pages/a1_p2.jpg");
    expect(params.get("fallback")).toBe("/spaces/thumbnails/a1.jpg");
    expect(url.endsWith("#/lenticular")).toBe(true);
    vi.unstubAllGlobals();
  });

  it("lenticular with one file sends no artB", async () => {
    h.tables["assets"] = [assetRow({})];
    const open = vi.fn();
    vi.stubGlobal("open", open);
    renderPanel({ ...baseGroup, item_short_description: "Framed 3D Lenticular" });
    await waitForHeroThumbnail("thumbnails/a1.jpg");
    clickMockupButton();
    expect(open).toHaveBeenCalledTimes(1);
    const url = open.mock.calls[0][0] as string;
    expect(url).toContain(encodeURIComponent("/spaces/thumbnails/a1.jpg"));
    expect(url).not.toContain("artB=");
    expect(url.endsWith("#/lenticular")).toBe(true);
    vi.unstubAllGlobals();
  });

  it("lenticular without page renders uses the next thumbnail as B", async () => {
    h.tables["assets"] = [
      assetRow({}),
      assetRow({
        id: "a2",
        filename: "Back.ai",
        thumbnail_url: "https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a2.jpg",
      }),
    ];
    const open = vi.fn();
    vi.stubGlobal("open", open);
    renderPanel({ ...baseGroup, cover_description: "Spider-Man Web Lenticular" });
    await waitForHeroThumbnail("thumbnails/a1.jpg");
    clickMockupButton();
    expect(open).toHaveBeenCalledTimes(1);
    const url = open.mock.calls[0][0] as string;
    const query = url.slice("/mockup/?".length, url.lastIndexOf("#/"));
    const params = new URLSearchParams(query);
    expect(params.get("art")).toBe("/spaces/thumbnails/a1.jpg");
    expect(params.get("artB")).toBe("/spaces/thumbnails/a2.jpg");
    expect(params.get("nameB")).toBe("Back.ai");
    expect(url.endsWith("#/lenticular")).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe("StyleGroupDetailPanel Download all", () => {
  const originalLocation = Object.getOwnPropertyDescriptor(window, "location")!;
  const token = "a".repeat(32);
  const locked = () => ({
    error: {
      message: "Edge Function returned a non-2xx status code",
      context: new Response(JSON.stringify({ error: "Asset is currently checked out by another user" }), { status: 409 }),
    },
  });

  beforeEach(() => {
    h.invoke.mockReset();
    vi.mocked(toast).mockClear();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.warning).mockClear();
    h.tables.assets = [
      assetRow({}),
      assetRow({ id: "a2", filename: "Back.ai", relative_path: "/MARVEL/VDE86MVSP01/Back.ai" }),
    ];
    Object.defineProperty(window, "location", { configurable: true, value: new URL(window.location.href) });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", originalLocation);
    delete h.tables.assets;
  });

  it("launches a later file when the first file is locked", async () => {
    h.invoke.mockResolvedValueOnce(locked()).mockResolvedValueOnce({ data: { ok: true, token } });
    renderPanel(baseGroup);
    await waitForHeroThumbnail("thumbnails/a1.jpg");
    fireEvent.click(screen.getByText("Download all"));

    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("Skipped 1 file(s)", {
      description: "Front.ai: Asset is currently checked out by another user",
    }));
    expect(window.location.href).toBe(`popdam://checkout-batch?tokens=${token}`);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows an error and leaves the Helper closed when every token request fails", async () => {
    h.invoke.mockResolvedValueOnce(locked()).mockRejectedValueOnce(new Error("Could not reach server"));
    renderPanel(baseGroup);
    await waitForHeroThumbnail("thumbnails/a1.jpg");
    fireEvent.click(screen.getByText("Download all"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not download any files", {
      description: "Front.ai: Asset is currently checked out by another user",
    }));
    expect(window.location.href).toBe(originalLocation.get!.call(window).href);
    expect(toast).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });
});

describe("StyleGroupDetailPanel split layout (wide panel)", () => {
  beforeEach(() => {
    delete h.tables["assets"];
  });

  it("puts the close button in the tab bar and keeps actions outside the left scroll area", () => {
    renderPanel(baseGroup, 1000);
    const close = screen.getByRole("button", { name: "Close" });
    expect(close.closest('[role="tablist"], div')?.textContent).toContain("Overview");
    const aside = document.querySelector("aside")!;
    const scroller = aside.firstElementChild as HTMLElement;
    expect(scroller.className).toContain("overflow-y-auto");
    const download = screen.getByText("Download all");
    expect(aside.contains(download)).toBe(true);
    expect(scroller.contains(download)).toBe(false);
  });

  it("flows tab content into two columns", () => {
    const { container } = renderPanel(baseGroup, 1280);
    expect(container.querySelector('[style*="column-count: 2"]')).not.toBeNull();
  });
});

describe("StyleGroupDetailPanel files tab (PR #1638)", () => {
  beforeEach(() => {
    delete h.tables["assets"];
  });

  afterEach(() => { h.isAdmin = false; });

  it("tracks the highlighted row through carousel and thumbnail-free selections", async () => {
    h.isAdmin = true;
    h.tables["assets"] = [
      assetRow({}),
      assetRow({ id: "a2", filename: "Back.ai" }),
      assetRow({ id: "a3", filename: "Notes.ai", thumbnail_url: null }),
    ];
    renderPanel(baseGroup);
    fireEvent.click(screen.getByRole("button", { name: /^Files/ }));
    const first = await screen.findByRole("button", { name: "a1" });
    fireEvent.click(first);
    fireEvent.click(screen.getByRole("button", { name: "Back.ai" }));
    expect(screen.getByRole("button", { name: "a2" })).toBeVisible();
    fireEvent.click(screen.getByText("Notes.ai"));
    expect(screen.getByText("Notes.ai").closest("[aria-current=true]")).toBeTruthy();
    expect(screen.getByRole("button", { name: "a3" })).toBeVisible();
    expect(first).not.toBeVisible();
    fireEvent.click(screen.getByText("Front.ai"));
    expect(screen.getByRole("button", { name: "a1" })).toBe(first);
  });

  it("hides older copies from non-admins", async () => {
    h.tables["assets"] = [assetRow({})];
    renderPanel(baseGroup);
    fireEvent.click(screen.getByRole("button", { name: /^Files/ }));
    await screen.findByText("Front.ai");
    expect(screen.queryByTestId("older-copies")).toBeNull();
  });

  it("shows older copies right away for a single-file group", async () => {
    h.isAdmin = true;
    h.tables["assets"] = [assetRow({})];
    renderPanel(baseGroup);
    fireEvent.click(screen.getByRole("button", { name: /^Files/ }));
    expect((await screen.findByTestId("older-copies")).textContent).toBe("a1");
  });

  it("bounds the thumbnail strip height and scrolls it", async () => {
    h.tables["assets"] = [assetRow({}), assetRow({ id: "a2", filename: "Back.ai", thumbnail_url: "https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a2.jpg" })];
    const { container } = renderPanel(baseGroup);
    await waitFor(() => expect(container.querySelector(".max-h-24.overflow-y-auto")).not.toBeNull());
  });
});

describe("StyleGroupDetailPanel style guide sources", () => {
  const emptyMessage = "No source-art files or style guides recorded for this SKU";
  const portalLink = {
    id: "link-1",
    file_name: "Spider-Man.ai",
    source_system: "Disney portal",
    style_guide_label: "Spider-Man Summer",
    match_method: "filename_exact",
    match_confidence: 1,
    matched_asset_count: 1,
  };

  beforeEach(() => {
    delete h.tables.assets;
    h.tables.sku_files_used = [];
    h.tables.sku_style_guide_links = [];
  });

  afterEach(() => {
    delete h.tables.sku_files_used;
    delete h.tables.sku_style_guide_links;
    delete h.errors.sku_files_used;
    delete h.errors.sku_style_guide_links;
  });

  it("shows source art when there are no licensor links", async () => {
    h.tables.sku_files_used = [{ id: "source-1", file_name: "Source Art.ai" }];

    renderPanel(baseGroup);

    expect(await screen.findByText("Source Art.ai")).toBeInTheDocument();
    expect(screen.getByText("Source art files")).toBeInTheDocument();
    expect(screen.queryByText("Licensor style guides")).not.toBeInTheDocument();
  });

  it("shows the licensor link and its match details when there is no source art", async () => {
    h.tables.sku_style_guide_links = [portalLink];

    renderPanel(baseGroup);

    expect(await screen.findByText("Spider-Man Summer")).toBeInTheDocument();
    expect(screen.getByText("Licensor style guides")).toBeInTheDocument();
    expect(screen.getByText("Disney portal · portal file match · via Spider-Man.ai")).toBeInTheDocument();
    expect(screen.queryByText("Source art files")).not.toBeInTheDocument();
    expect(screen.queryByText(/ambiguous|confidence/i)).not.toBeInTheDocument();
  });

  it("marks ambiguous and lower-confidence licensor links", async () => {
    h.tables.sku_style_guide_links = [{ ...portalLink, matched_asset_count: 3, match_confidence: 0.8 }];

    renderPanel(baseGroup);

    expect(await screen.findByText("ambiguous — 3 portal matches")).toBeInTheDocument();
    expect(screen.getByText("80% confidence")).toBeInTheDocument();
  });

  it("shows the empty message after both lookups succeed without rows", async () => {
    renderPanel(baseGroup);

    expect(screen.getByText("Loading style guide sources…")).toBeInTheDocument();
    expect(screen.queryByText(emptyMessage)).not.toBeInTheDocument();
    expect(await screen.findByText(emptyMessage)).toBeInTheDocument();
  });

  it.each(["sku_files_used", "sku_style_guide_links"])("shows unavailable when %s fails", async (table) => {
    delete h.tables[table];
    h.errors[table] = { code: "PGRST205", message: "Table unavailable" };

    renderPanel(baseGroup);

    expect(await screen.findByText("Style guide sources unavailable")).toHaveAttribute("role", "alert");
    expect(screen.queryByText(emptyMessage)).not.toBeInTheDocument();
  });

  it("hides style guide sources for an unlicensed group", () => {
    renderPanel({ ...baseGroup, is_licensed: false });

    expect(screen.queryByText("Style Guide Sources")).not.toBeInTheDocument();
  });
});

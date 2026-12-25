import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StyleGroupDetailPanel from "@/components/library/StyleGroupDetailPanel";
import type { StyleGroup } from "@/hooks/useStyleGroups";

const h = vi.hoisted(() => {
  const state = {
    assets: [] as Array<Record<string, unknown>>,
    updates: [] as Array<{ values: unknown; id: unknown }>,
    updateResult: { data: [{ id: "a1" }] as unknown[] | null, error: null as { message: string } | null },
  };
  const from = (table: string) => {
    let updated: unknown;
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "order", "limit", "in", "or", "not", "is"]) chain[method] = () => chain;
    chain.update = (values: unknown) => {
      updated = values;
      return chain;
    };
    chain.eq = (column: string, value: unknown) => {
      if (updated && column === "id") state.updates.push({ values: updated, id: value });
      return chain;
    };
    chain.then = (resolve: (value: unknown) => unknown) =>
      Promise.resolve(updated ? state.updateResult : { data: table === "assets" ? state.assets : [], error: null }).then(resolve);
    return chain;
  };
  return { state, from, rpc: vi.fn(), adminApi: vi.fn() };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: h.from,
    schema: () => ({ from: h.from, rpc: async () => ({ data: [], error: null }) }),
    rpc: h.rpc,
    functions: { invoke: vi.fn() },
  },
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), warning: vi.fn(), success: vi.fn() }),
}));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: false }) }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call: h.adminApi }) }));

const group = {
  id: "g1",
  sku: "TEST0001",
  folder_path: "/Test/TEST0001",
  primary_asset_id: "a1",
  asset_count: 2,
  is_licensed: false,
  stage: "In Development",
  thumbnail_url: null,
  item_description: "Test item",
} as unknown as StyleGroup;

const asset = (id: string, filename: string) => ({
  id,
  filename,
  relative_path: `/Test/TEST0001/${filename}`,
  thumbnail_url: `https://example.test/${id}.jpg`,
  file_type: "ai",
  file_size: 2048,
  workflow_status: "other",
  ingested_at: "2026-10-01T12:00:00Z",
  modified_at: "2026-10-02T12:00:00Z",
  last_seen_at: null,
  file_created_at: null,
  is_deleted: false,
});

async function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <StyleGroupDetailPanel group={group} onClose={() => {}} />
    </QueryClientProvider>,
  );
  await screen.findByText("Files · 2");
}

const fileRow = (name: string) => screen.getByText(name).closest(".group") as HTMLElement;

/** Picks a different status in the Workflow list and returns the value it stands for. */
async function pickAnotherStatus() {
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
  const options = await screen.findAllByRole("option");
  const next = options.find((option) => option.textContent !== "other")!;
  const value = next.textContent!.replace(/ /g, "_");
  fireEvent.keyDown(next, { key: "Enter" });
  return value;
}

describe("StyleGroupDetailPanel saves", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.assets = [asset("a1", "Front.ai"), asset("a2", "Back.ai")];
    h.state.updates.length = 0;
    h.state.updateResult = { data: [{ id: "a1" }], error: null };
    h.rpc.mockResolvedValue({ data: null, error: null });
    h.adminApi.mockResolvedValue({});
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.scrollIntoView = () => {};
  });

  it("moves the Cover label when another file is made the cover", async () => {
    await renderPanel();
    fireEvent.click(screen.getByText("Files · 2"));
    expect(within(fileRow("Front.ai")).getByText("Cover")).toBeInTheDocument();

    fireEvent.click(within(fileRow("Back.ai")).getAllByRole("button")[0]);

    await waitFor(() => expect(within(fileRow("Back.ai")).getByText("Cover")).toBeInTheDocument());
    expect(h.rpc).toHaveBeenCalledWith("set_style_group_cover", { p_group_id: "g1", p_asset_id: "a2" });
    expect(within(fileRow("Front.ai")).queryByText("Cover")).toBeNull();
    expect(toast).toHaveBeenCalledWith("Cover image updated");
  });

  it("keeps the old cover and says so when the save fails", async () => {
    h.rpc.mockResolvedValue({ data: null, error: new Error("denied") });
    await renderPanel();
    fireEvent.click(screen.getByText("Files · 2"));
    fireEvent.click(within(fileRow("Back.ai")).getAllByRole("button")[0]);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to update cover", { description: "denied" }));
    expect(within(fileRow("Front.ai")).getByText("Cover")).toBeInTheDocument();
  });

  it("saves a new workflow status on the file being shown", async () => {
    await renderPanel();
    const status = await pickAnotherStatus();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Updated"));
    expect(h.state.updates).toEqual([{ values: { workflow_status: status }, id: "a1" }]);
  });

  it("reports a workflow change the database refused", async () => {
    h.state.updateResult = { data: [], error: null };
    await renderPanel();
    await pickAnotherStatus();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Update failed", {
        description: "Update was blocked — you may not have permission to edit this asset",
      }),
    );
  });

  it("refreshes the group's shared facts", async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Refresh Group Metadata" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Group metadata refreshed", expect.anything()));
    expect(h.adminApi).toHaveBeenCalledWith("refresh-group-metadata", { group_id: "g1" });
  });

  it("shows the file's history on the Activity tab", async () => {
    await renderPanel();
    fireEvent.click(screen.getByText("Activity"));
    expect(screen.getByText("Group created")).toBeInTheDocument();
    expect(screen.getByText("2 files ingested")).toBeInTheDocument();
    expect(screen.getByText("Stage: In Development")).toBeInTheDocument();
    expect(screen.queryByText("Auto-sync")).toBeNull();
  });
});

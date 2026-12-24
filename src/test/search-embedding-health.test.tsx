import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

import { SearchEmbeddingHealthCard } from "@/components/settings/diagnostics/SearchEmbeddingHealthCard";
import { parseSearchEmbeddingHealth } from "@/lib/search-embedding-health";

const row = (corpus = "dam", extra = {}) => ({
  corpus, pending: 0, errored: 0, last_write: "2026-12-24T15:00:00Z", minutes_since_last_write: 5, stale: false, ...extra,
});

describe("parseSearchEmbeddingHealth", () => {
  it("accepts valid rows, numeric strings, no write yet and an unknown corpus", () => {
    const never = row("future", { last_write: null, minutes_since_last_write: null, stale: true });
    expect(parseSearchEmbeddingHealth([row("popsg", { pending: "7", minutes_since_last_write: "2.5" }), never]))
      .toEqual([row("popsg", { pending: 7, minutes_since_last_write: 2.5 }), never]);
  });

  it.each([
    ["no rows", []],
    ["not a list", { rows: [row()] }],
    ["missing minutes", [row("dam", { minutes_since_last_write: undefined })]],
    ["negative count", [row("dam", { pending: -1 })]],
    ["non-finite count", [row("dam", { errored: Infinity })]],
    ["blank count", [row("dam", { errored: "" })]],
    ["non-boolean stale", [row("dam", { stale: "false" })]],
    ["bad date", [row("dam", { last_write: "not a date" })]],
    ["blank corpus", [row(" ")]],
  ])("rejects %s", (_name, value) => {
    expect(parseSearchEmbeddingHealth(value)).toBeNull();
  });
});

describe("SearchEmbeddingHealthCard", () => {
  const show = () => render(<QueryClientProvider client={new QueryClient()}><SearchEmbeddingHealthCard /></QueryClientProvider>);
  beforeEach(() => { invoke.mockReset(); });

  it("lists the three corpora and marks only the stalled one", async () => {
    invoke.mockResolvedValue({
      data: { ok: true, health: [row("dam"), row("popsg", { pending: 1200, stale: true }), row("dam_text"), row("unknown")] },
      error: null,
    });
    show();
    expect(await screen.findByText("PopDAM pictures")).toBeInTheDocument();
    expect(screen.getByText("PopSG pages")).toBeInTheDocument();
    expect(screen.getByText("PopDAM catalog text")).toBeInTheDocument();
    expect(screen.getByText("1,200 waiting")).toBeInTheDocument();
    expect(screen.getAllByText(/Stalled/)).toHaveLength(1);
    expect(screen.getAllByText("last indexed Dec 24, 10:00 AM EST")).toHaveLength(3);
  });

  it("shows unavailable with a Retry that asks again", async () => {
    invoke.mockResolvedValue({ data: { ok: true, health: [{ corpus: "dam" }] }, error: null });
    show();
    const retry = await screen.findByRole("button", { name: /Retry/ }, { timeout: 4_000 });
    expect(screen.getByText("Search health is unavailable.")).toBeInTheDocument();
    invoke.mockResolvedValue({ data: { ok: true, health: [row("dam")] }, error: null });
    fireEvent.click(retry);
    expect(await screen.findByText("PopDAM pictures")).toBeInTheDocument();
  });
});

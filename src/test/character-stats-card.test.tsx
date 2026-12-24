import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const results: Record<string, { count: number | null; error: { message: string } | null }> = {};

vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    schema: () => ({
      from: (table: string) => ({
        select: () => ({ not: async () => results[table], eq: async () => results[table] }),
      }),
    }),
  },
}));

import { CharacterStatsSection } from "@/components/settings/ApisTab";

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CharacterStatsSection /></QueryClientProvider>);
}

describe("CharacterStatsSection (#1313)", () => {
  beforeEach(() => {
    results.character = { count: 120, error: null };
    results.dam_character_usage = { count: 7, error: null };
  });

  it("shows the counts", async () => {
    renderCard();
    expect(await screen.findByText("7 priority")).toBeInTheDocument();
    expect(screen.getByText("120 total characters")).toBeInTheDocument();
  });

  it("shows an error, never zero, when a count fails", async () => {
    results.dam_character_usage = { count: null, error: { message: "lookup broke" } };
    renderCard();
    expect(await screen.findByRole("alert")).toHaveTextContent("lookup broke");
    expect(screen.queryByText("0 priority")).not.toBeInTheDocument();
  });
});

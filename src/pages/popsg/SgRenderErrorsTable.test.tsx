import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { SgRenderErrorsTable } from "./SgRenderErrorsTable";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn(async () => ({ data: 1, error: null })) }));
vi.mock("@/integrations/supabase/client", () => {
  const rows = [{ id: "file-1", relative_path: "A/one.jpg", file_extension: "jpg", thumbnail_error: "failed" }];
  const query: Record<string, unknown> = {};
  for (const step of ["select", "eq", "is", "not", "order"]) query[step] = () => query;
  query.limit = async () => ({ data: rows, error: null });
  return { supabase: { from: () => query, rpc } };
});

it("names p_limit when retrying one file, because the database has two versions of the function", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SgRenderErrorsTable />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByTitle("Retry this file"));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith("retry_sg_render_errors", { p_file_ids: ["file-1"], p_limit: 1 })
  );
});

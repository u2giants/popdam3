import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

// A failed read must not look like "no errors" or "0 jobs" (#2054).
const state = vi.hoisted(() => ({ failing: "", count: 3 as number | null }));
vi.mock("@/integrations/supabase/client", () => {
  const query = (table: string) => {
    const result = () => (table === state.failing ? { data: null, count: null, error: { code: "57014" } } : { data: [], count: state.count, error: null });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api: any = { then: (ok: any, no: any) => Promise.resolve(result()).then(ok, no) };
    for (const method of ["select", "eq", "in", "gte", "order", "limit"]) api[method] = () => api;
    return api;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const channel: any = { on: () => channel, subscribe: () => channel };
  return { supabase: { from: query, channel: () => channel, removeChannel: () => {} } };
});

import { ErrorHistoryPanel } from "./ErrorHistoryPanel";
import { RenderJobStats } from "./OverviewCards";

const show = (element: JSX.Element) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{element}</QueryClientProvider>);

beforeEach(() => {
  state.failing = "";
});

it.each(["processing_queue", "render_queue", "style_guide_crawl_runs"])("says so when %s cannot be read", async (table) => {
  state.failing = table;
  show(<ErrorHistoryPanel />);
  expect(await screen.findByText("Could not load the error history.")).toBeTruthy();
});

it("shows render counts, and a dash when they cannot be read", async () => {
  const first = show(<RenderJobStats />);
  expect(await screen.findAllByText("3")).toHaveLength(3);
  first.unmount();
  state.failing = "render_queue";
  show(<RenderJobStats />);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getAllByText("—")).toHaveLength(3);
});

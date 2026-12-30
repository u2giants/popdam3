import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { LiveScanMonitor } from "@/components/settings/worker-management/LiveScanMonitor";

const h = vi.hoisted(() => ({ progress: {} as Record<string, unknown> }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => {
  const channel = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { value: h.progress }, error: null }) }) }),
      }),
      channel: () => channel,
      removeChannel: vi.fn().mockResolvedValue("ok"),
    },
  };
});

const completed = (session: string, files: number) => ({
  status: "completed",
  session_id: session,
  updated_at: new Date().toISOString(),
  counters: { files_total_encountered: files },
});

it("shows the newest finished scan when its running phase was never seen", async () => {
  h.progress = completed("s1", 1111);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><LiveScanMonitor /></QueryClientProvider>);
  expect(await screen.findByText("1,111")).toBeInTheDocument();

  h.progress = completed("s2", 2222);
  await act(async () => { await client.invalidateQueries({ queryKey: ["scan-progress"] }); });
  await waitFor(() => expect(screen.getByText("2,222")).toBeInTheDocument());
  expect(screen.queryByText("1,111")).not.toBeInTheDocument();
});

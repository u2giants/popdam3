import type { ReactElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import StyleGuideCrawlTab from "@/components/settings/StyleGuideCrawlTab";
import PdfTextSamplesTab from "@/components/settings/PdfTextSamplesTab";
import { PdfBackfillCard } from "@/components/settings/pdf-text-samples/PdfBackfillCard";
import { WindowsAgentStatus } from "@/components/settings/windows-agent/AgentStatus";
import { PathTestButton } from "@/components/settings/worker-management/SpacesAndFolders";
import { AgentStatusSection } from "@/pages/settings/AgentStatusSection";

const { responses, call } = vi.hoisted(() => {
  const responses: Record<string, unknown> = {};
  return { responses, call: vi.fn(async (action: string) => responses[action] ?? {}) };
});
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("settings screens with values missing", () => {
  beforeEach(() => {
    for (const key of Object.keys(responses)) delete responses[key];
    call.mockClear();
  });

  it("lists an agent that has reported nothing yet", async () => {
    responses["list-agents"] = { agents: [{ id: "a1", name: "New agent", type: "bridge", status: "offline" }] };
    show(<AgentStatusSection />);
    expect(await screen.findByText("New agent")).toBeInTheDocument();
    expect(screen.getByText("Last heartbeat: never")).toBeInTheDocument();
    for (const label of [/Last error:/, /Key hash:/, /Installed:/, /sha:/]) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it("shows the agent details that are present", async () => {
    responses["list-agents"] = {
      agents: [{
        id: "a1", name: "Agent", type: "bridge", status: "offline", last_error: "disk full", key_preview: "abc",
        version_info: { version: "1.2.3", image_tag: "stable", build_sha: "0123456789" },
      }],
    };
    show(<AgentStatusSection />);
    expect(await screen.findByText("Last error: disk full")).toBeInTheDocument();
    expect(screen.getByText("Key hash: abc")).toBeInTheDocument();
    expect(screen.getByText("stable")).toBeInTheDocument();
    expect(screen.getByText("sha:0123456")).toBeInTheDocument();
  });

  it("shows a Windows agent version without a deployment time", async () => {
    responses["list-agents"] = {
      agents: [{ id: "w1", name: "Render agent", type: "windows-render", metadata: { version_info: { version: "2.0.0" } } }],
    };
    show(<WindowsAgentStatus />);
    expect(await screen.findByText("Render agent")).toBeInTheDocument();
    expect(screen.getByText("2.0.0")).toBeInTheDocument();
    expect(screen.queryByText(/deployed/)).not.toBeInTheDocument();
  });

  it("shows why a PDF sample failed and lets a new one start", async () => {
    responses["get-pdf-text-samples"] = {
      request: { status: "error", mode: "sample", error: "The agent stopped", claimed_by_agent_name: null, progress: null },
      samples: [], agent_status: [], target_agent_type: "windows-render",
    };
    show(<PdfTextSamplesTab />);
    expect(await screen.findByText("The agent stopped")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run Sample (25 PDFs)" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Force Reset/ })).not.toBeInTheDocument();
  });

  it("shows a backfill that has no batch or progress time", async () => {
    responses["get-pdf-backfill-status"] = { backfill: { status: "completed" }, agent: null };
    show(<PdfBackfillCard />);
    expect(await screen.findByText(/^Started:/)).toHaveTextContent("Started: —");
    expect(screen.queryByText(/Last batch:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Last progress:/)).not.toBeInTheDocument();
  });

  it("shows a failed crawl that gave no reason and has never run", async () => {
    responses["get-style-guide-crawl-status"] = { request: { status: "failed" }, last_run: null };
    show(<StyleGuideCrawlTab />);
    expect(await screen.findByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Never")).toBeInTheDocument();
    expect(screen.queryByText("Roots scanned:")).not.toBeInTheDocument();
  });

  it("says so when the crawl status cannot be read, instead of never crawled", async () => {
    call.mockRejectedValueOnce(new Error("no answer"));
    show(<StyleGuideCrawlTab />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the crawl status: no answer");
    for (const wrong of ["Never", "Idle", "0"]) expect(screen.queryByText(wrong)).not.toBeInTheDocument();
  });

  it("shows path test results that carry no test time", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000000");
      responses["get-config"] = {
        config: {
          PATH_TEST_RESULT: {
            value: { request_id: "00000000-0000-4000-8000-000000000000", mount_root_valid: true, scan_root_results: [] },
          },
        },
      };
      show(<PathTestButton hostPath="/h" mountRoot="/m" scanRoots={[]} />);
      fireEvent.click(screen.getByRole("button", { name: /Test Paths/ }));
      await vi.advanceTimersByTimeAsync(3500);
      expect(await screen.findByText("Path Test Results")).toBeInTheDocument();
      expect(screen.queryByText(/Tested at/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
});

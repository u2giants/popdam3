import type { ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WindowsAgentStatus } from "@/components/settings/windows-agent/AgentStatus";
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

const RELEASE_ID = "a".repeat(64);
const OTHER_ID = "b".repeat(64);

function setRelease(runtimeId: string | undefined) {
  responses["get-config"] = {
    config: { WINDOWS_LATEST_BUILD: { value: { version: "2.1.0", ...(runtimeId ? { runtime_id: runtimeId } : {}) } } },
  };
}

describe("Windows agent runtime state", () => {
  beforeEach(() => {
    for (const key of Object.keys(responses)) delete responses[key];
    call.mockClear();
  });

  describe("WindowsAgentStatus", () => {
    const heartbeat = new Date().toISOString();

    it("shows the Node version and Update Now when the runtime matches", async () => {
      setRelease(RELEASE_ID);
      responses["list-agents"] = {
        agents: [{
          id: "w1", name: "Render agent", type: "windows-render", last_heartbeat: heartbeat,
          metadata: { version_info: { version: "2.0.0", update_available: true, latest_version: "2.1.0", runtime_id: RELEASE_ID, node_version: "20.19.0" } },
        }],
      };
      show(<WindowsAgentStatus />);
      expect(await screen.findByText("Node 20.19.0")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Update Now/ })).toBeInTheDocument();
      expect(screen.queryByText("Installer needed")).not.toBeInTheDocument();
      expect(screen.queryByText("Runtime not verified")).not.toBeInTheDocument();
    });

    it("shows Installer needed and hides Update Now when the runtime differs", async () => {
      setRelease(RELEASE_ID);
      responses["list-agents"] = {
        agents: [{
          id: "w1", name: "Render agent", type: "windows-render", last_heartbeat: heartbeat,
          metadata: { version_info: { version: "2.0.0", update_available: true, latest_version: "2.1.0", runtime_id: OTHER_ID, node_version: "20.19.0" } },
        }],
      };
      show(<WindowsAgentStatus />);
      expect(await screen.findByText("Installer needed")).toBeInTheDocument();
      expect(screen.getByText(/This update needs the installer/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Update Now/ })).not.toBeInTheDocument();
    });

    it("shows Installer needed when the agent reports installer_needed", async () => {
      setRelease(RELEASE_ID);
      responses["list-agents"] = {
        agents: [{
          id: "w1", name: "Render agent", type: "windows-render", last_heartbeat: heartbeat,
          metadata: { version_info: { version: "2.0.0", runtime_id: RELEASE_ID, installer_needed: true } },
        }],
      };
      show(<WindowsAgentStatus />);
      expect(await screen.findByText("Installer needed")).toBeInTheDocument();
    });

    it("shows Runtime not verified when the agent reports no runtime id", async () => {
      setRelease(RELEASE_ID);
      responses["list-agents"] = {
        agents: [{
          id: "w1", name: "Render agent", type: "windows-render", last_heartbeat: heartbeat,
          metadata: { version_info: { version: "2.0.0" } },
        }],
      };
      show(<WindowsAgentStatus />);
      expect(await screen.findByText("Runtime not verified")).toBeInTheDocument();
      expect(screen.queryByText("Installer needed")).not.toBeInTheDocument();
    });
  });

  describe("AgentStatusSection (windows-render)", () => {
    const build = { latest_version: "2.1.0", sha: "abc1234" };

    it("shows Up to date when the code and runtime both match", async () => {
      setRelease(RELEASE_ID);
      responses["get-latest-agent-build"] = build;
      responses["list-agents"] = {
        agents: [{
          id: "w1", name: "Render agent", type: "windows-render", status: "online",
          version_info: { version: "2.1.0", build_sha: "abc1234", runtime_id: RELEASE_ID },
        }],
      };
      show(<AgentStatusSection />);
      expect(await screen.findByText("Up to date")).toBeInTheDocument();
      expect(screen.queryByText("Installer needed")).not.toBeInTheDocument();
    });

    it.each([
      { version: "2.1.0", build_sha: "abc1234", installer_needed: true },
      { version: "2.0.0", build_sha: "def5678", installer_needed: false },
    ])("shows Installer needed for a runtime mismatch on v$version", async (info) => {
      setRelease(RELEASE_ID);
      responses["get-latest-agent-build"] = build;
      responses["list-agents"] = {
        agents: [{
          id: "w1", name: "Render agent", type: "windows-render", status: "online",
          version_info: { ...info, runtime_id: OTHER_ID },
        }],
      };
      show(<AgentStatusSection />);
      expect(await screen.findByText("Installer needed")).toBeInTheDocument();
      expect(screen.queryByText("Up to date")).not.toBeInTheDocument();
    });

    it("shows muted text when the runtime cannot be verified", async () => {
      setRelease(RELEASE_ID);
      responses["get-latest-agent-build"] = build;
      responses["list-agents"] = {
        agents: [{
          id: "w1", name: "Render agent", type: "windows-render", status: "online",
          version_info: { version: "2.1.0", build_sha: "abc1234" },
        }],
      };
      show(<AgentStatusSection />);
      expect(await screen.findByText("Code up to date, runtime not verified")).toBeInTheDocument();
      expect(screen.queryByText("Up to date")).not.toBeInTheDocument();
    });

    it("keeps Up to date for a bridge agent even when the runtime is flagged", async () => {
      setRelease(RELEASE_ID);
      responses["get-latest-agent-build"] = build;
      responses["list-agents"] = {
        agents: [{
          id: "b1", name: "Bridge agent", type: "bridge", status: "online",
          version_info: { version: "2.1.0", build_sha: "abc1234", installer_needed: true },
        }],
      };
      show(<AgentStatusSection />);
      expect(await screen.findByText("Up to date")).toBeInTheDocument();
      expect(screen.queryByText("Installer needed")).not.toBeInTheDocument();
      expect(screen.queryByText("Code up to date, runtime not verified")).not.toBeInTheDocument();
    });
  });
});

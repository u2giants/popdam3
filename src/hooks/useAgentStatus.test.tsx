import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  from: vi.fn(),
  channel: vi.fn(),
  on: vi.fn(),
  subscribe: vi.fn(),
  removeChannel: vi.fn().mockResolvedValue("ok"),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: mocks.from,
    channel: mocks.channel,
    removeChannel: mocks.removeChannel,
  },
}));

import { useAgentStatus } from "./useAgentStatus";

type Row = {
  id: string;
  agent_name: string;
  agent_type: string;
  last_heartbeat: string | null;
  metadata: Record<string, unknown> | null;
};

/**
 * The only place that knows the shape of the agent_registrations response.
 * Mirrors what the API returns for the named parts: a missing part is null.
 */
function serve(rows: Row[]) {
  return rows.map(({ metadata, ...row }) => {
    const history = metadata?.counter_history;
    return {
      ...row,
      last_error: metadata?.last_error ?? null,
      last_counters: metadata?.last_counters ?? null,
      force_stop: metadata?.force_stop ?? null,
      scan_abort: metadata?.scan_abort ?? null,
      last_history: Array.isArray(history) ? history.at(-1) ?? null : null,
    };
  });
}

/** The query builder: select() returns it, overrideTypes() yields the response. */
const respond = (data: unknown, error: unknown = null) => ({
  overrideTypes: () => Promise.resolve({ data, error }),
});

const minutesAgo = (minutes: number): string =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const ONLINE_HB = () => minutesAgo(0.1);
const OFFLINE_HB = minutesAgo(3);

const ZERO_COUNTERS = {
  files_checked: 0,
  candidates_found: 0,
  ingested_new: 0,
  moved_detected: 0,
  updated_existing: 0,
  errors: 0,
  roots_invalid: 0,
  roots_unreadable: 0,
  dirs_skipped_permission: 0,
  dirs_skipped_excluded: 0,
  files_stat_failed: 0,
  files_total_encountered: 0,
  rejected_wrong_type: 0,
  rejected_junk_file: 0,
  noop_unchanged: 0,
  rejected_subfolder: 0,
  skipped_before_min_date: 0,
  retired_missing: 0,
  unresolved_licensor: 0,
  unresolved_property: 0,
};

function bridgeRow(overrides: Partial<Row> = {}): Row {
  return {
    id: "agent-a",
    agent_name: "Bridge Alpha",
    agent_type: "bridge",
    last_heartbeat: ONLINE_HB(),
    metadata: {},
    ...overrides,
  };
}

function renderAgentStatus() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useAgentStatus(), { wrapper });
}

async function renderLoaded(rows: Row[]) {
  mocks.select.mockReturnValue(respond(serve(rows)));
  const hook = renderAgentStatus();
  await waitFor(() => {
    expect(hook.result.current.scanBlockedReason).not.toBe("Loading agent status...");
  });
  return hook;
}

describe("useAgentStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue({ select: mocks.select });
    const channel = { on: mocks.on, subscribe: mocks.subscribe };
    mocks.channel.mockReturnValue(channel);
    mocks.on.mockReturnValue(channel);
    mocks.subscribe.mockReturnValue(channel);
  });

  afterEach(() => {
    cleanup();
  });

  it("reports no bridge and no agents when none are registered", async () => {
    const { result } = await renderLoaded([]);

    expect(result.current).toEqual({
      bridgeStatus: "none",
      agents: [],
      status: "none",
      agentCount: 0,
      onlineCount: 0,
      scanBlocked: true,
      scanBlockedReason: "No Bridge Agent registered. Go to Settings → Setup to connect one.",
    });
    expect(mocks.from).toHaveBeenCalledWith("agent_registrations");
  });

  it("asks for named parts as JSON, never the whole metadata value", async () => {
    await renderLoaded([]);

    const columns = (mocks.select.mock.calls[0][0] as string).split(",").map((c) => c.trim());
    expect(columns).toEqual([
      "id",
      "agent_name",
      "agent_type",
      "last_heartbeat",
      "last_error:metadata->last_error",
      "last_counters:metadata->last_counters",
      "force_stop:metadata->force_stop",
      "scan_abort:metadata->scan_abort",
      "last_history:metadata->counter_history->-1",
    ]);
  });

  it("reports the last error an agent sent", async () => {
    const { result } = await renderLoaded([bridgeRow({ metadata: { last_error: "disk full" } })]);

    expect(result.current.agents[0].lastError).toBe("disk full");
  });

  it("reports one online bridge as unblocked", async () => {
    const hb = ONLINE_HB();
    const { result } = await renderLoaded([bridgeRow({ last_heartbeat: hb })]);

    expect(result.current).toMatchObject({
      bridgeStatus: "online",
      status: "online",
      agentCount: 1,
      onlineCount: 1,
      scanBlocked: false,
      scanBlockedReason: null,
    });
    expect(result.current.agents).toEqual([
      {
        id: "agent-a",
        agent_name: "Bridge Alpha",
        agent_type: "bridge",
        last_heartbeat: hb,
        isOnline: true,
        lastError: null,
        lastCounters: null,
        lastActivityAt: null,
        forceStop: false,
      },
    ]);
  });

  it("marks a bridge offline when its heartbeat is over two minutes old", async () => {
    const { result } = await renderLoaded([bridgeRow({ last_heartbeat: OFFLINE_HB })]);

    expect(result.current).toMatchObject({
      bridgeStatus: "offline",
      status: "offline",
      agentCount: 1,
      onlineCount: 0,
      scanBlocked: true,
      scanBlockedReason:
        "Bridge Agent is offline. Check that the Docker container is running on your NAS.",
    });
    expect(result.current.agents[0]).toMatchObject({ isOnline: false, forceStop: false });
  });

  it("blocks scanning with a force-stop reason when force_stop is true on an online bridge", async () => {
    const { result } = await renderLoaded([bridgeRow({ metadata: { force_stop: true } })]);

    expect(result.current).toMatchObject({
      bridgeStatus: "online",
      status: "online",
      onlineCount: 1,
      scanBlocked: true,
      scanBlockedReason:
        "Scanning was force-stopped. Clicking Sync will auto-clear this and start a new scan.",
    });
    expect(result.current.agents[0]).toMatchObject({ isOnline: true, forceStop: true });
  });

  it("blocks scanning with a force-stop reason when scan_abort is true on an online bridge", async () => {
    const { result } = await renderLoaded([bridgeRow({ metadata: { scan_abort: true } })]);

    expect(result.current).toMatchObject({
      bridgeStatus: "online",
      scanBlocked: true,
      scanBlockedReason:
        "Scanning was force-stopped. Clicking Sync will auto-clear this and start a new scan.",
    });
    expect(result.current.agents[0]).toMatchObject({ forceStop: true });
  });

  it("prefers last_counters over counter_history, and takes lastActivityAt from the last history item", async () => {
    const { result } = await renderLoaded([
      bridgeRow({
        metadata: {
          last_counters: { files_checked: 7, ingested_new: 2 },
          counter_history: [
            { ts: "2026-12-24T10:00:00Z", files_checked: 1 },
            { ts: "2026-12-24T10:05:00Z", files_checked: 3 },
          ],
        },
      }),
    ]);

    expect(result.current.agents[0].lastCounters).toEqual({
      ...ZERO_COUNTERS,
      files_checked: 7,
      ingested_new: 2,
    });
    expect(result.current.agents[0].lastActivityAt).toBe("2026-12-24T10:05:00Z");
  });

  it("uses the last counter_history item when last_counters is absent", async () => {
    const { result } = await renderLoaded([
      bridgeRow({
        metadata: {
          counter_history: [
            { ts: "2026-12-24T10:00:00Z", files_checked: 1 },
            { ts: "2026-12-24T10:05:00Z", files_checked: 4, errors: 1 },
          ],
        },
      }),
    ]);

    expect(result.current.agents[0].lastCounters).toEqual({
      ...ZERO_COUNTERS,
      files_checked: 4,
      errors: 1,
    });
    expect(result.current.agents[0].lastActivityAt).toBe("2026-12-24T10:05:00Z");
  });

  it.each([
    ["metadata null", null],
    ["metadata {}", {}],
  ])("treats %s as no error, counters, activity or stop flag", async (_label, metadata) => {
    const { result } = await renderLoaded([bridgeRow({ metadata })]);

    expect(result.current.agents[0]).toMatchObject({
      isOnline: true,
      lastError: null,
      lastCounters: null,
      lastActivityAt: null,
      forceStop: false,
    });
    expect(result.current).toMatchObject({ scanBlocked: false, scanBlockedReason: null });
  });

  it("reports 'Failed to load agent status' when the request errors", async () => {
    mocks.select.mockReturnValue(respond(null, { message: "network down" }));
    const { result } = renderAgentStatus();

    await waitFor(() => {
      expect(result.current.scanBlockedReason).toBe("Failed to load agent status");
    });
    expect(result.current).toEqual({
      bridgeStatus: "none",
      agents: [],
      status: "none",
      agentCount: 0,
      onlineCount: 0,
      scanBlocked: true,
      scanBlockedReason: "Failed to load agent status",
    });
  });

  it.each([
    ["the text 'true'", { force_stop: "true", scan_abort: "true" }],
    ["the text 'false'", { force_stop: "false", scan_abort: "false" }],
  ])("does not block scanning when stop flags are stored as %s", async (_label, metadata) => {
    const { result } = await renderLoaded([bridgeRow({ metadata })]);

    expect(result.current.agents[0].forceStop).toBe(false);
    expect(result.current).toMatchObject({
      bridgeStatus: "online",
      scanBlocked: false,
      scanBlockedReason: null,
    });
  });

  it("treats last_counters that is not an object as none", async () => {
    const { result } = await renderLoaded([bridgeRow({ metadata: { last_counters: "oops" } })]);

    expect(result.current.agents[0].lastCounters).toBeNull();
    expect(result.current.agents[0].lastActivityAt).toBeNull();
  });

  it("opens a live-update channel and refetches when a change event arrives", async () => {
    mocks.select.mockReturnValueOnce(respond(serve([])));
    const { result, unmount } = renderAgentStatus();

    await waitFor(() => {
      expect(result.current.scanBlockedReason).toMatch(/^No Bridge Agent/);
    });
    expect(mocks.channel).toHaveBeenCalledTimes(1);
    expect(mocks.channel.mock.calls[0][0]).toMatch(/^agent-status-realtime-/);
    expect(mocks.on).toHaveBeenCalledWith(
      "postgres_changes",
      { event: "*", schema: "public", table: "agent_registrations" },
      expect.any(Function),
    );
    expect(mocks.subscribe).toHaveBeenCalledTimes(1);

    const onChange = mocks.on.mock.calls[0][2] as () => void;
    mocks.select.mockReturnValueOnce(respond(serve([bridgeRow()])));
    onChange();

    await waitFor(() => {
      expect(result.current.bridgeStatus).toBe("online");
    });
    expect(mocks.select).toHaveBeenCalledTimes(2);

    unmount();
    expect(mocks.removeChannel).toHaveBeenCalledTimes(1);
  });
});

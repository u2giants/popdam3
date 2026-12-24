import { describe, expect, it, vi } from "vitest";
import { shouldFlagWindowsRenderers } from "../agent-update-scope.ts";

import { handleTriggerAgentUpdate } from "./agent-handlers.ts";
import { serviceClient } from "../admin-utils.ts";

vi.mock("../service-client.ts", () => ({ serviceClient: vi.fn() }));
vi.mock("../http-server.ts", () => ({ serve: vi.fn() }));

describe("shouldFlagWindowsRenderers (#1093)", () => {
  it("never flags Windows renderers for a check", () => {
    expect(shouldFlagWindowsRenderers("check", "bridge")).toBe(false);
    expect(shouldFlagWindowsRenderers("check", undefined)).toBe(false);
  });
  it("does not flag Windows renderers for a bridge-only apply", () => {
    expect(shouldFlagWindowsRenderers("apply", "bridge")).toBe(false);
  });
  it("flags only explicit renderer or fleet applies", () => {
    expect(shouldFlagWindowsRenderers("apply", undefined)).toBe(false);
    expect(shouldFlagWindowsRenderers("apply", null)).toBe(false);
    expect(shouldFlagWindowsRenderers("apply", "Bridge")).toBe(false);
    expect(shouldFlagWindowsRenderers("apply", "windows-render")).toBe(true);
    expect(shouldFlagWindowsRenderers("apply", "all")).toBe(true);
  });
});

describe("handleTriggerAgentUpdate", () => {
  it.each([undefined, null, "Bridge", "typo"])("rejects invalid scope %s before writing", async (scope) => {
    vi.mocked(serviceClient).mockClear();
    const response = await handleTriggerAgentUpdate({ update_action: "apply", agent_type: scope }, "system");
    expect(response.status).toBe(400);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it.each(["bridge", "windows-render", "all"])("applies only to the requested scope %s", async (scope) => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const rpc = vi.fn().mockResolvedValue({ data: { trigger_update: true }, error: null });
    const select = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ data: [{ id: "renderer" }] }) });
    const from = vi.fn((table: string) => table === "admin_config" ? { upsert } : { select });
    vi.mocked(serviceClient).mockReturnValue({ from, rpc } as unknown as ReturnType<typeof serviceClient>);

    const response = await handleTriggerAgentUpdate({ update_action: "apply", agent_type: scope }, "system");
    expect(response.status).toBe(200);
    if (scope === "windows-render") {
      expect(upsert).not.toHaveBeenCalled();
    } else {
      expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
        key: "AGENT_UPDATE_REQUEST",
        value: expect.objectContaining({ agent_type: scope }),
      }));
    }
    if (scope === "bridge") {
      expect(rpc).not.toHaveBeenCalled();
    } else {
      expect(rpc).toHaveBeenCalledWith("agent_registrations_apply_metadata", {
        p_agent_id: "renderer",
        p_set: { trigger_update: true, update_requested_by: null, update_requested_at: expect.any(String) },
        p_unset: [],
        p_heartbeat_at: null,
      });
    }
  });
});

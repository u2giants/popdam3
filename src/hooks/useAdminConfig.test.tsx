import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));

import { useAdminConfig, useConfigSave, type AdminConfigState, type ReadyAdminConfig } from "./useAdminConfig";

const SPEC = { SCAN_ROOTS: "list", IMAGE_OUTPUT: "object", NAS_HOST_PATH: "string", DO_SPACES_KEY: "secret" } as const;

function load() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useAdminConfig(SPEC), { wrapper }) };
}

function ready(state: AdminConfigState<typeof SPEC>) {
  if (state.status !== "ready") throw new Error(`expected ready, got ${state.status}`);
  return state;
}

describe("useAdminConfig", () => {
  beforeEach(() => { call.mockReset(); });

  it("is loading, with no values, until the answer arrives", () => {
    call.mockReturnValue(new Promise(() => {}));
    expect(load().result.current).toEqual({ status: "loading" });
  });

  it("reads stored values and their times", async () => {
    call.mockResolvedValue({
      ok: true,
      config: {
        SCAN_ROOTS: { value: ["/a", "/b"], updated_at: "2026-12-24T10:00:00+00:00" },
        DO_SPACES_KEY: { value: "", configured: true, updated_at: "2026-12-24T11:00:00+00:00" },
      },
    });
    const { result } = load();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    const config = ready(result.current);
    expect(config.value("SCAN_ROOTS")).toEqual(["/a", "/b"]);
    expect(config.updatedAt("SCAN_ROOTS")).toBe("2026-12-24T10:00:00+00:00");
    expect(config.configured("DO_SPACES_KEY")).toBe(true);
    expect(call).toHaveBeenCalledWith("get-config", { keys: Object.keys(SPEC) });
  });

  it("is ready, with no value, when a setting was never set", async () => {
    call.mockResolvedValue({ ok: true, config: { IMAGE_OUTPUT: { value: null, updated_at: "t" } } });
    const { result } = load();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    const config = ready(result.current);
    expect(config.value("SCAN_ROOTS")).toBeUndefined();
    expect(config.updatedAt("SCAN_ROOTS")).toBeNull();
    expect(config.value("IMAGE_OUTPUT")).toBeUndefined();
  });

  it("reports a failure, then recovers on retry", async () => {
    call.mockRejectedValueOnce(new Error("[502] Bad gateway"));
    const { result } = load();
    await waitFor(() => expect(result.current.status).toBe("failed"));
    const failed = result.current;
    if (failed.status !== "failed") throw new Error("not failed");
    expect(failed.error.message).toBe("[502] Bad gateway");

    call.mockResolvedValue({ ok: true, config: { NAS_HOST_PATH: { value: "/v", updated_at: "t" } } });
    act(() => failed.retry());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(ready(result.current).value("NAS_HOST_PATH")).toBe("/v");
  });

  it.each([
    ["a list that is text", { config: { SCAN_ROOTS: { value: "/a" } } }],
    ["a list holding a non-text item", { config: { SCAN_ROOTS: { value: ["/a", 3] } } }],
    ["an object that is a list", { config: { IMAGE_OUTPUT: { value: [] } } }],
    ["text that is a number", { config: { NAS_HOST_PATH: { value: 7 } } }],
    ["an entry without its envelope", { config: { NAS_HOST_PATH: "/v" } }],
    ["no settings at all", {}],
    ["a web page", "<!doctype html><html></html>"],
  ])("fails, rather than using a default, on %s", async (_name, answer) => {
    call.mockResolvedValue(answer);
    const { result } = load();
    await waitFor(() => expect(result.current.status).toBe("failed"));
  });

  it("keeps good values when a background refresh fails", async () => {
    call.mockResolvedValueOnce({ ok: true, config: { NAS_HOST_PATH: { value: "/v", updated_at: "t" } } });
    const { result, client } = load();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    call.mockRejectedValue(new Error("down"));
    await act(() => client.refetchQueries());
    expect(ready(result.current).value("NAS_HOST_PATH")).toBe("/v");
  });
});

describe("useConfigSave", () => {
  const at = (time: string, value = "/v") => ({ ok: true, config: { NAS_HOST_PATH: { value, updated_at: time } } });
  const saves = () => call.mock.calls.filter(([action]) => action === "set-config").map(([, body]) => body.expected_updated_at);

  async function openForm(dirty: boolean) {
    const loaded = load();
    await waitFor(() => expect(loaded.result.current.status).toBe("ready"));
    const config = () => ready(loaded.result.current);
    const form = renderHook(
      (props: { config: ReadyAdminConfig<typeof SPEC>; dirty: boolean }) => useConfigSave(props.config, props.dirty),
      { initialProps: { config: config(), dirty } },
    );
    return { ...loaded, config, form };
  }

  beforeEach(() => { call.mockReset(); });

  it("checks unsaved edits against the values they started from, not a later refresh", async () => {
    call.mockResolvedValue(at("t1"));
    const { client, config, form } = await openForm(false);
    form.rerender({ config: config(), dirty: true });
    call.mockResolvedValue(at("t2", "/changed-elsewhere"));
    await act(() => client.refetchQueries());
    await waitFor(() => expect(config().updatedAt("NAS_HOST_PATH")).toBe("t2"));
    form.rerender({ config: config(), dirty: true });
    await act(() => form.result.current({ NAS_HOST_PATH: "/mine" }));
    expect(saves()).toEqual([{ NAS_HOST_PATH: "t1" }]);
  });

  it("follows a refresh while there are no unsaved edits, and states null for a setting never set", async () => {
    call.mockResolvedValue(at("t1"));
    const { client, config, form } = await openForm(false);
    call.mockResolvedValue(at("t2"));
    await act(() => client.refetchQueries());
    await waitFor(() => expect(config().updatedAt("NAS_HOST_PATH")).toBe("t2"));
    form.rerender({ config: config(), dirty: false });
    await act(() => form.result.current({ NAS_HOST_PATH: "/mine", SCAN_ROOTS: [] }));
    expect(saves()).toEqual([{ NAS_HOST_PATH: "t2", SCAN_ROOTS: null }]);
  });

  it("is not refused by its own earlier save while other edits are still unsaved", async () => {
    call.mockResolvedValue(at("t1"));
    const { config, form } = await openForm(true);
    call.mockResolvedValue(at("t2"));
    const beforeSave = config();
    await act(() => form.result.current({ NAS_HOST_PATH: "/first" }));
    // The form may redraw once before the refreshed settings reach it.
    form.rerender({ config: beforeSave, dirty: true });
    await waitFor(() => expect(config().updatedAt("NAS_HOST_PATH")).toBe("t2"));
    form.rerender({ config: config(), dirty: true });
    await act(() => form.result.current({ NAS_HOST_PATH: "/second" }));
    expect(saves()).toEqual([{ NAS_HOST_PATH: "t1" }, { NAS_HOST_PATH: "t2" }]);
  });

  it("keeps the draft mounted when a refusal is followed by a failed reload", async () => {
    call.mockResolvedValue(at("t1"));
    const { config, form } = await openForm(true);
    const generation = config().generation;
    call.mockRejectedValueOnce(new Error("[409] changed")).mockRejectedValueOnce(new Error("[502] down"));
    await act(async () => {
      await expect(form.result.current({ NAS_HOST_PATH: "/mine" })).rejects.toThrow("Could not reload the current values");
    });
    expect(config().generation).toBe(generation);
    expect(config().updatedAt("NAS_HOST_PATH")).toBe("t1");
  });

  it("reloads and restarts the form on a refusal, but not on another error", async () => {
    call.mockResolvedValue(at("t1"));
    const { config, form } = await openForm(false);
    const generation = config().generation;
    call.mockRejectedValueOnce(new Error("[500] Failed to set config"));
    await act(async () => { await expect(form.result.current({ NAS_HOST_PATH: "/x" })).rejects.toThrow("[500]"); });
    expect(config().generation).toBe(generation);

    call.mockRejectedValueOnce(new Error("[409] changed")).mockResolvedValue(at("t2", "/theirs"));
    await act(async () => { await expect(form.result.current({ NAS_HOST_PATH: "/x" })).rejects.toThrow("Someone else changed this setting"); });
    expect(config().generation).toBe(generation + 1);
    expect(config().value("NAS_HOST_PATH")).toBe("/theirs");
  });
});

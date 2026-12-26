import { type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { call, toastError, role } = vi.hoisted(() => ({
  call: vi.fn(), toastError: vi.fn(), role: { isAdmin: true, isLoading: false },
}));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => role }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { createQueryClient } from "@/lib/query-client";
import { STATUS_CHECK_FAILED_MESSAGE, usePersistentOperation, type OperationState } from "./usePersistentOperation";

type Ops = Record<string, Partial<OperationState>>;
const CARD_KEYS = [
  "ai-tag-untagged", "ai-tag-all", "refresh-group-metadata", "propagate-group-tags",
  "ai-tag-group-profiles", "embed-dam-search", "rebuild-image-vectors",
];

let server: Ops;
let client: QueryClient;
const answer = (ops: Ops) => ({ ok: true, config: { BULK_OPERATIONS: { value: structuredClone(ops) } } });
/** Stores and answers as update_bulk_operation does: with a revision it sends an envelope, without one the record. */
const save = (payload: { op_key: string; op_state: OperationState; expected_revision?: number }) => {
  const guarded = payload.expected_revision !== undefined;
  const stored = JSON.parse(JSON.stringify(payload.op_state));
  if (guarded) stored.state_revision = payload.expected_revision! + 1;
  server = { ...server, [payload.op_key]: stored };
  return { ok: true, operations: guarded ? { ok: true, operation: stored, operations: server } : server };
};
const reads = () => call.mock.calls.filter(([action]) => action === "get-config").length;
const saves = () => call.mock.calls.filter(([action]) => action === "update-bulk-op").map(([, payload]) => payload);
/** Answers reach the cards through zero-delay timers, so let those run too. */
const wait = (ms: number) => act(async () => {
  await vi.advanceTimersByTimeAsync(ms);
  await vi.advanceTimersByTimeAsync(1);
});
const press = async (action: () => Promise<void>) => {
  await act(action);
  await wait(0);
};

function draw(keys: string[]) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  // The list never changes length, so the hooks run in the same order each time.
  return renderHook(() => keys.map((key) => usePersistentOperation(key)), { wrapper });
}

beforeEach(() => {
  vi.useFakeTimers();
  server = {};
  Object.assign(role, { isAdmin: true, isLoading: false });
  client = createQueryClient();
  toastError.mockReset();
  call.mockReset();
  call.mockImplementation(async (action: string, payload) => action === "get-config" ? answer(server) : save(payload));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("how often seven cards ask", () => {
  it("asks once per interval for all of them", async () => {
    draw(CARD_KEYS);
    await wait(59_000);
    expect(reads()).toBe(2); // at 0 and 30 seconds
  });
});

describe("a card shown to someone who is not an administrator", () => {
  it("refuses a direct bulk tagging action with a selection", async () => {
    role.isAdmin = false;
    const { result } = draw(["ai-tag-groups"]);
    await press(() => result.current[0].start({ params: { group_ids: ["selected"] } }));
    expect(call).not.toHaveBeenCalled();
  });

  it("sends no request in two minutes and is not hydrating", async () => {
    role.isAdmin = false;
    server = { "ai-tag-all": { status: "running" } };
    const { result } = draw(["ai-tag-all"]);
    await wait(120_000);
    expect(reads()).toBe(0);
    expect(result.current[0]).toMatchObject({ isHydrating: false, isActive: false, state: { status: "idle" } });
  });

  it("does not call the state known until the role is", async () => {
    Object.assign(role, { isAdmin: false, isLoading: true });
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    expect(result.current[0].isHydrating).toBe(true);
    expect(reads()).toBe(0);
  });
});

describe("what a card shows", () => {
  it("is hydrating and idle before the first answer", async () => {
    call.mockReturnValue(new Promise(() => {}));
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    expect(result.current[0]).toMatchObject({ isHydrating: true, isActive: false, state: { status: "idle" } });
  });

  it("is idle when its entry is absent", async () => {
    server = { "erp-classify": { status: "running" } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    expect(result.current[0]).toMatchObject({ isHydrating: false, state: { status: "idle" } });
  });

  it("follows its own job every three seconds while it runs", async () => {
    server = { "ai-tag-all": { status: "running", progress: { tagged: 1 } } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    server = { "ai-tag-all": { status: "running", progress: { tagged: 2 } } };
    await wait(3_000);
    expect(result.current[0].state.progress).toEqual({ tagged: 2 });
    expect(reads()).toBe(2);
  });

  it("warns after three failures in a row, not before, and keeps the last known state", async () => {
    server = { "ai-tag-all": { status: "running" } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    call.mockRejectedValue(new Error("offline"));
    await wait(6_000);
    expect(console.error).not.toHaveBeenCalled();
    await wait(3_000);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(console.error).mock.calls[0][0]).toContain("3 consecutive poll failures");
    expect(result.current[0].isActive).toBe(true);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("stops hydrating when the first answer is a failure, and stays that way", async () => {
    call.mockRejectedValue(new Error("offline"));
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    expect(result.current[0].isHydrating).toBe(false);
    call.mockReturnValue(new Promise(() => {}));
    await wait(30_000);
    expect(result.current[0]).toMatchObject({ isHydrating: false, state: { status: "idle" } });
  });

  it("is running at once after Start", async () => {
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    await press(() => result.current[0].start({ params: { total: 3 } }));
    expect(result.current[0]).toMatchObject({ isActive: true, state: { cursor: 0, params: { total: 3 } } });
    expect(saves()).toHaveLength(1);
    expect(reads()).toBe(1);
  });

  it("does not start a job that is already running", async () => {
    server = { "ai-tag-all": { status: "running" } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    await press(() => result.current[0].start());
    expect(saves()).toHaveLength(0);
  });

  it("is queued at once after Queue, and idle after Dismiss", async () => {
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    await press(() => result.current[0].queue());
    expect(result.current[0].isQueued).toBe(true);
    await press(() => result.current[0].reset());
    expect(result.current[0].state).toEqual({ status: "idle" });
  });

  it("is interrupted at once after Stop, keeping the worker's job untouched", async () => {
    const external_job = { phase: "pending", provider_batch_id: "batch" };
    server = { "ai-tag-all": { status: "running", cursor: 0, state_revision: 4, external_job } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    await press(() => result.current[0].stop());
    expect(result.current[0]).toMatchObject({ isInterrupted: true, state: { interruption_reason_code: "user_stop", external_job } });
    expect(saves()[0]).toMatchObject({ expected_revision: 4, op_state: { external_job } });
  });

  it.each(["start", "queue", "stop"] as const)("does not %s a job that finished elsewhere", async (action) => {
    server = { "ai-tag-all": { status: action === "stop" ? "running" : "interrupted", cursor: 0 } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    server = { "ai-tag-all": { status: "completed" } };
    await press(() => result.current[0][action]());
    expect(reads()).toBe(2);
    expect(saves()).toHaveLength(0);
    expect(result.current[0].state.status).toBe("completed");
  });

  it("resumes from the saved place", async () => {
    server = {
      "ai-tag-all": { status: "interrupted", cursor: 0, state_revision: 4, params: { a: 1 }, external_job: { phase: "pending" } },
    };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    await press(() => result.current[0].start({ params: { a: 2 } }));
    expect(saves()[0]).toMatchObject({
      expected_revision: 4,
      op_state: { status: "running", params: { a: 1 }, external_job: { phase: "pending" } },
    });
  });

  it("keeps its state and passes the refusal on when a save is refused", async () => {
    server = { "ai-tag-all": { status: "running" } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    call.mockResolvedValueOnce(answer(server)).mockRejectedValueOnce(new Error("[409] revision_conflict"));
    await act(async () => { await expect(result.current[0].stop()).rejects.toThrow("revision_conflict"); });
    expect(result.current[0].isActive).toBe(true);
  });

  it("asks nothing more once the card is gone", async () => {
    let finish!: (value: unknown) => void;
    call.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const { unmount } = draw(["ai-tag-all"]);
    await wait(0);
    unmount();
    finish(answer({}));
    await wait(120_000);
    expect(reads()).toBe(1);
  });
});

describe("sharing one answer safely", () => {
  const setHidden = (hidden: boolean) => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(hidden ? "hidden" : "visible");
    window.dispatchEvent(new Event("visibilitychange"));
  };

  it("keeps one request per interval when one of the seven jobs runs", async () => {
    server = { "ai-tag-all": { status: "running" } };
    draw(CARD_KEYS);
    await wait(59_000);
    expect(reads()).toBe(20); // at 0, 3, ... 57 seconds
  });

  it("does not speed up for a running job that no card follows", async () => {
    server = { "tag-popsg-files": { status: "running" } };
    draw(CARD_KEYS);
    await wait(59_000);
    expect(reads()).toBe(2);
  });

  it("asks nothing while the tab is hidden and once when it is shown again", async () => {
    server = { "ai-tag-all": { status: "running" } };
    draw(CARD_KEYS);
    await wait(0);
    act(() => setHidden(true));
    await wait(60_000);
    expect(reads()).toBe(1);
    act(() => setHidden(false));
    await wait(0);
    expect(reads()).toBe(2);
  });

  it("does not let an answer that was on its way when Stop was saved bring the old state back", async () => {
    server = { "ai-tag-all": { status: "running" } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    let finish!: (value: unknown) => void;
    const before = answer(server);
    let finishSave!: () => void;
    call.mockResolvedValueOnce(before)
      .mockImplementationOnce((_, payload) => new Promise((resolve) => { finishSave = () => resolve(save(payload)); }))
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const stopping = result.current[0].stop();
    await wait(3_000);
    finishSave();
    await press(() => stopping);
    finish(before);
    await wait(0);
    expect(result.current[0].isInterrupted).toBe(true);
  });

  it("shows a fresh start although its revision starts again below the old one", async () => {
    server = { "ai-tag-all": { status: "completed", state_revision: 9 } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    await press(() => result.current[0].start());
    await wait(3_000);
    expect(result.current[0].isActive).toBe(true);
  });

  it("uses the revision the server stored for the next save", async () => {
    server = { "ai-tag-all": { status: "running", cursor: 0, state_revision: 4, external_job: { phase: "pending" } } };
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    await press(() => result.current[0].stop());
    await press(() => result.current[0].start());
    expect(saves().map((payload) => payload.expected_revision)).toEqual([4, 5]);
  });

  it("does not start a job that began elsewhere while this tab was hidden", async () => {
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    act(() => setHidden(true));
    await wait(600_000);
    server = { "ai-tag-all": { status: "running" } };
    await press(() => result.current[0].start());
    expect(saves()).toHaveLength(0);
    expect(result.current[0].isActive).toBe(true);
  });

  it("starts nothing and says so when an old answer cannot be checked", async () => {
    const { result } = draw(["ai-tag-all"]);
    await wait(0);
    act(() => setHidden(true));
    await wait(600_000);
    call.mockRejectedValueOnce(new Error("offline"));
    await act(async () => { await expect(result.current[0].start()).rejects.toThrow("offline"); });
    expect(saves()).toHaveLength(0);
    expect(toastError).toHaveBeenCalledExactlyOnceWith(STATUS_CHECK_FAILED_MESSAGE);
  });

  it("redraws an idle card only when its own job changes", async () => {
    let draws = 0;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    server = { "ai-tag-all": { status: "running", progress: { tagged: 1 } } };
    renderHook(() => usePersistentOperation("ai-tag-all"), { wrapper });
    renderHook(() => { draws += 1; return usePersistentOperation("embed-dam-search"); }, { wrapper });
    await wait(0);
    const settled = draws;
    server = { "ai-tag-all": { status: "running", progress: { tagged: 2 } } };
    await wait(9_000);
    expect(draws).toBe(settled);
  });
});

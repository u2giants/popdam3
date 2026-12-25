import { type ReactNode } from "react";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { call, toastError, role } = vi.hoisted(() => ({
  call: vi.fn(), toastError: vi.fn(), role: { isAdmin: true, isLoading: false },
}));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => role }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { createQueryClient } from "@/lib/query-client";
import { usePersistentOperation, type OperationState } from "@/hooks/usePersistentOperation";
import { useOperationLauncher } from "./useOperationLauncher";
import { QueueManagerDialog } from "./QueueManagerDialog";
import { OP_NAMES } from "./types";

type Ops = Record<string, Partial<OperationState>>;
const CARD_KEYS = [
  "ai-tag-untagged", "ai-tag-all", "refresh-group-metadata", "propagate-group-tags",
  "ai-tag-group-profiles", "embed-dam-search", "rebuild-image-vectors",
];
const name = (key: string) => OP_NAMES[key] || key;

let server: Ops;
let client: QueryClient;
const answer = (ops: Ops) => ({ ok: true, config: { BULK_OPERATIONS: { value: structuredClone(ops) } } });
/** Stores and answers as update_bulk_operation does: with a revision it sends an envelope. */
const save = (payload: { op_key: string; op_state: OperationState; expected_revision?: number }) => {
  const guarded = payload.expected_revision !== undefined;
  const stored = JSON.parse(JSON.stringify(payload.op_state));
  if (guarded) stored.state_revision = payload.expected_revision! + 1;
  server = { ...server, [payload.op_key]: stored };
  return { ok: true, operations: guarded ? { ok: true, operation: stored, operations: server } : server };
};
const reads = () => call.mock.calls.filter(([action]) => action === "get-config").length;
const saves = () => call.mock.calls.filter(([action]) => action === "update-bulk-op").map(([, payload]) => payload);
const wait = (ms: number) => act(async () => {
  await vi.advanceTimersByTimeAsync(ms);
  await vi.advanceTimersByTimeAsync(1);
});
const press = async (action: () => void) => {
  await act(async () => { action(); });
  await wait(0);
};

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.useFakeTimers();
  server = {};
  role.isAdmin = true;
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

describe("one answer for a whole screen", () => {
  // Seven cards and two launchers on one screen, sharing one client.
  const drawScreen = () => renderHook(() => ({
    cards: CARD_KEYS.map((key) => usePersistentOperation(key)),
    launchers: [useOperationLauncher(), useOperationLauncher()],
  }), { wrapper });

  it("asks twice in 59 seconds when nothing runs", async () => {
    drawScreen();
    await wait(59_000);
    expect(reads()).toBe(2);
  });

  it("asks nothing for someone who is not an administrator", async () => {
    role.isAdmin = false;
    drawScreen();
    await wait(120_000);
    expect(reads()).toBe(0);
  });

  it("asks 20 times in 59 seconds when one followed job runs", async () => {
    server = { "ai-tag-all": { status: "running" } };
    drawScreen();
    await wait(59_000);
    expect(reads()).toBe(20);
  });
});

describe("the queue list in Settings", () => {
  beforeEach(() => {
    server = {
      "embed-dam-search": { status: "queued", queue_position: 10, state_revision: 3 },
      "erp-classify": { status: "queued", queue_position: 20, state_revision: 5 },
    };
  });

  function Queue() {
    const { queuedItems } = useOperationLauncher();
    return <QueueManagerDialog open onOpenChange={() => {}} queuedItems={queuedItems} />;
  }
  const drawQueue = () => render(<QueryClientProvider client={client}><Queue /></QueryClientProvider>);
  const queueNames = () => screen.getAllByText(/^#\d+$/).map((el) => el.previousElementSibling?.textContent);
  /** The row's buttons in order: move up, move down, remove. */
  const rowButtons = (key: string) => {
    const row = screen.getByText(name(key)).closest(".justify-between") as HTMLElement;
    return within(row).getAllByRole("button");
  };

  it("moves an item and shows the new order at once, without another read", async () => {
    drawQueue();
    await wait(0);
    expect(queueNames()).toEqual([name("embed-dam-search"), name("erp-classify")]);
    const before = reads();

    await press(() => fireEvent.click(rowButtons("embed-dam-search")[1]));

    expect(queueNames()).toEqual([name("erp-classify"), name("embed-dam-search")]);
    expect(reads()).toBe(before);
    expect(saves()).toEqual([
      expect.objectContaining({ op_key: "embed-dam-search", expected_revision: 3, op_state: expect.objectContaining({ queue_position: 20 }) }),
      expect.objectContaining({ op_key: "erp-classify", expected_revision: 5, op_state: expect.objectContaining({ queue_position: 10 }) }),
    ]);
  });

  it("removes an item and drops it from the list at once, without another read", async () => {
    drawQueue();
    await wait(0);
    const before = reads();

    await press(() => fireEvent.click(rowButtons("embed-dam-search")[2]));

    expect(queueNames()).toEqual([name("erp-classify")]);
    expect(reads()).toBe(before);
    expect(saves()).toEqual([{ op_key: "embed-dam-search", op_state: { status: "idle" }, expected_revision: 3 }]);
  });
});

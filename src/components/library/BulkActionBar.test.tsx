import { act, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { call, admin } = vi.hoisted(() => ({ call: vi.fn(), admin: { isAdmin: false } }));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: admin.isAdmin, isRealAdmin: admin.isAdmin, isLoading: false }) }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));

import { createQueryClient } from "@/lib/query-client";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import BulkActionBar from "./BulkActionBar";

const reads = () => call.mock.calls.filter(([action]) => action === "get-config").length;

function draw(isAdmin: boolean) {
  admin.isAdmin = isAdmin;
  const client = createQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <BulkActionBar selectedGroups={[{ id: "selected" } as StyleGroup]} onClearSelection={() => {}} />
    </QueryClientProvider>,
  );
}

describe("bulk action bar and job status", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    call.mockReset();
    call.mockResolvedValue({ ok: true, config: { BULK_OPERATIONS: { value: {} } } });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("does not ask for job status for a non-administrator in two minutes", async () => {
    draw(false);
    expect(screen.getByRole("button", { name: "AI Tag" })).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(reads()).toBe(0);
  });

  it("asks for job status for an administrator", async () => {
    draw(true);
    expect(screen.getByRole("button", { name: "AI Tag" })).toBeEnabled();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(reads()).toBeGreaterThan(0);
  });
});

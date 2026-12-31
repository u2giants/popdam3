import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const callMock = vi.hoisted(() => vi.fn());
/** What the server knows so far, by request id. The screen asks for its own. */
const answers = new Map<string, unknown>();

vi.mock("@/hooks/useAdminApi", () => ({
  useAdminApi: () => ({ call: callMock }),
}));

import DirectoryBrowserTab from "@/components/settings/DirectoryBrowserTab";

const entry = (name: string, is_dir = true) => ({ name, is_dir });

// The test decides when each answer lands.
const deliver = (requestId: string, path: string, entries: ReturnType<typeof entry>[]) =>
  answers.set(requestId, { request_id: requestId, path, entries, listed_at: "2026-11-18T12:00:00Z" });

function countRequests(path: string) {
  return callMock.mock.calls
    .filter(([action, payload]) => action === "request-dir-browse" && payload?.path === path)
    .length;
}

describe("DirectoryBrowserTab latest selection wins", () => {
  beforeEach(() => {
    callMock.mockReset();
    answers.clear();
    // jsdom lacks AbortSignal.timeout; the value itself is irrelevant here.
    if (typeof AbortSignal.timeout !== "function") {
      Object.assign(AbortSignal, { timeout: () => new AbortController().signal });
    }
    // Helper not reachable, so the agent path is used.
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    callMock.mockImplementation(async (action: string, payload: { path?: string; request_id?: string } = {}) => {
      if (action === "request-dir-browse") return { request_id: `req:${payload.path ?? ""}` };
      if (action === "get-dir-browse-result") return { result: answers.get(payload.request_id!) ?? null };
      throw new Error(`unexpected action ${action}`);
    });
  });

  it("drops a late response to an earlier folder selection", async () => {
    render(<DirectoryBrowserTab />);

    await waitFor(() => expect(countRequests("")).toBe(1));
    deliver("req:", "", [entry("alpha"), entry("bravo")]);
    await screen.findByText("alpha");

    // Two quick selections from the same listing.
    fireEvent.click(screen.getByText("alpha"));
    await waitFor(() => expect(countRequests("alpha")).toBe(1));
    fireEvent.click(screen.getByText("bravo"));
    await waitFor(() => expect(countRequests("bravo")).toBe(1));

    // The newer selection answers first.
    deliver("req:bravo", "bravo", [entry("bravo-child", false)]);
    await screen.findByText("bravo-child");

    // The older selection answers late and must not replace the view.
    deliver("req:alpha", "alpha", [entry("alpha-child", false)]);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });

    expect(screen.getByText("bravo-child")).toBeInTheDocument();
    expect(screen.queryByText("alpha-child")).not.toBeInTheDocument();
  });

  it("keeps asking for its own request while there is no answer yet", async () => {
    render(<DirectoryBrowserTab />);
    await waitFor(() => expect(callMock).toHaveBeenCalledWith("get-dir-browse-result", { request_id: "req:" }));
    deliver("req:", "", [entry("alpha")]);
    expect(await screen.findByText("alpha")).toBeInTheDocument();
  });
});

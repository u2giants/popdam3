import { act, render, screen, waitFor } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { lazyPage, lazyPart } from "@/lib/lazy-page";

vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));

const reload = vi.fn();
const version = vi.fn<() => Promise<Response>>();
const released = (commit: unknown) => version.mockImplementation(async () => Response.json({ commit }));
const missing = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));

/** One page load: a fresh `lazy`, as after a real reload. */
function open(wrap: typeof lazyPage = lazyPage) {
  const Page = wrap(missing);
  return render(
    <AppErrorBoundary area="page">
      <Suspense fallback={<p>loading</p>}><Page /></Suspense>
    </AppErrorBoundary>,
  );
}

async function expectMessage() {
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
}

describe("lazyPage", () => {
  beforeEach(() => {
    vi.stubGlobal("__APP_COMMIT__", "aaaaaaa1");
    vi.stubGlobal("fetch", version);
    // jsdom has no AbortSignal.timeout; without it every check would end in "no answer".
    vi.stubGlobal("AbortSignal", { timeout: () => new AbortController().signal });
    vi.stubGlobal("location", { ...window.location, reload });
    vi.spyOn(console, "error").mockImplementation(() => {});
    reload.mockReset();
    version.mockReset();
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows the page when its file loads, and asks for no version", async () => {
    const Page = lazyPage(async () => ({ default: () => <p>the page</p> }));
    render(<Suspense fallback={null}><Page /></Suspense>);
    expect(await screen.findByText("the page")).toBeInTheDocument();
    expect(version).not.toHaveBeenCalled();
  });

  it("reloads once for a new release and keeps the loading state", async () => {
    released("bbbbbbb2");
    open();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(version).toHaveBeenCalledWith("/version.json", expect.objectContaining({ cache: "no-store" }));
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not reload or consume the attempt after leaving the page", async () => {
    let finish!: (response: Response) => void;
    version.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }));
    const page = open();
    await waitFor(() => expect(version).toHaveBeenCalledOnce());
    page.unmount();
    await act(async () => { finish(Response.json({ commit: "bbbbbbb2" })); });
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
    released("bbbbbbb2");
    open();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it("never loops: a second failure for the same release shows the message", async () => {
    released("bbbbbbb2");
    const first = open();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    first.unmount();
    for (let load = 0; load < 10; load++) {
      const { unmount } = open();
      await expectMessage();
      unmount();
    }
    expect(reload).toHaveBeenCalledOnce();
  });

  it("never loops when two servers alternate between releases", async () => {
    for (const commit of ["bbbbbbb2", "ccccccc3"]) {
      released(commit);
      reload.mockReset();
      const { unmount } = open();
      await waitFor(() => expect(reload).toHaveBeenCalledOnce());
      unmount();
    }
    reload.mockReset();
    for (const commit of ["bbbbbbb2", "ccccccc3", "bbbbbbb2", "ccccccc3"]) {
      released(commit);
      const { unmount } = open();
      await expectMessage();
      unmount();
    }
    expect(reload).not.toHaveBeenCalled();
  });

  it.each([
    ["the same release", () => released("aaaaaaa1")],
    ["no answer", () => version.mockRejectedValue(new TypeError("Failed to fetch"))],
    ["a missing file", () => version.mockImplementation(async () => new Response("", { status: 404 }))],
    ["an HTML page", () => version.mockImplementation(async () => new Response("<!DOCTYPE html>"))],
    ["no commit", () => released(undefined)],
    ["an unknown commit", () => released("unknown")],
  ])("shows the message without a reload on %s", async (_name, answer) => {
    answer();
    open();
    await expectMessage();
    expect(version).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });

  it.each(["getItem", "setItem"] as const)("shows the message when the browser blocks storage (%s)", async (method) => {
    released("bbbbbbb2");
    const storage = { getItem: () => null, setItem: () => {} };
    vi.stubGlobal("sessionStorage", { ...storage, [method]: () => { throw new DOMException("blocked", "SecurityError"); } });
    open();
    await expectMessage();
    expect(reload).not.toHaveBeenCalled();
  });

  it("shows the message when storage forgets what it is given", async () => {
    released("bbbbbbb2");
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {} });
    open();
    await expectMessage();
    expect(reload).not.toHaveBeenCalled();
  });

  it("lazyPart never reloads: the page around it may hold unsaved work", async () => {
    released("bbbbbbb2");
    open(lazyPart);
    await expectMessage();
    expect(reload).not.toHaveBeenCalled();
    expect(version).not.toHaveBeenCalled();
  });
});

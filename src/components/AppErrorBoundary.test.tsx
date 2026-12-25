import { fireEvent, render, screen } from "@testing-library/react";
import { lazy, useEffect, useState } from "react";
import { Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import AppLayout from "@/components/AppLayout";
import { PageLoadError } from "@/lib/lazy-page";

const state = vi.hoisted(() => ({ headerFails: false, reportError: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: state.reportError }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ impersonating: null }) }));
vi.mock("@/components/AppHeader", () => ({
  default: function Header() {
    if (state.headerFails) throw new Error("header broke");
    return <nav><Link to="/good">Good</Link><Link to="/bad">Bad</Link><Link to="/slow">Slow</Link></nav>;
  },
}));

let badFails: unknown;
function Bad() {
  if (badFails) throw badFails;
  return <p>bad page recovered</p>;
}

/** Changes the address when it opens, and fails in the same step. */
let mounts = 0;
function Restless() {
  const navigate = useNavigate();
  const [fails, setFails] = useState(false);
  useEffect(() => {
    mounts++;
    navigate("/restless?tab=1", { replace: true });
    setFails(true);
  }, [navigate]);
  if (fails) throw new Error("restless broke");
  return null;
}

let finishSlow: () => void;
const Slow = lazy(() => new Promise<{ default: () => JSX.Element }>((resolve) => {
  finishSlow = () => resolve({ default: () => <p>slow page</p> });
}));

function open(path: string) {
  return render(
    <AppErrorBoundary area="app">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/good" element={<p>good page</p>} />
            <Route path="/bad" element={<Bad />} />
            <Route path="/slow" element={<Slow />} />
            <Route path="/restless" element={<Restless />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AppErrorBoundary>,
  );
}

describe("AppErrorBoundary", () => {
  beforeEach(() => {
    vi.stubGlobal("__APP_COMMIT__", "aaaaaaa1");
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.headerFails = false;
    state.reportError.mockReset();
    badFails = new Error("page broke");
    mounts = 0;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("keeps the menu when a page fails, and going elsewhere recovers", async () => {
    open("/good");
    fireEvent.click(screen.getByText("Bad"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on this page");
    expect(screen.getByRole("alert")).toHaveTextContent("Version aaaaaaa1");
    expect(state.reportError).toHaveBeenCalledExactlyOnceWith(badFails);
    fireEvent.click(screen.getByText("Good"));
    expect(await screen.findByText("good page")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Try again draws the page again", () => {
    open("/bad");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    badFails = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("bad page recovered")).toBeInTheDocument();
  });

  it("offers only Reload when the page file is missing", () => {
    badFails = new PageLoadError(new TypeError("Failed to fetch"));
    open("/bad");
    expect(screen.getByRole("alert")).toHaveTextContent("This page could not be loaded");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });

  it("does not loop when a page changes the address and then fails", async () => {
    open("/restless");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(mounts).toBe(1);
  });

  it("a failing header reaches the outer screen", () => {
    state.headerFails = true;
    open("/good");
    expect(screen.getByRole("alert")).toHaveClass("min-h-screen");
    expect(screen.queryByText("good page")).toBeNull();
  });

  it("shows the loading circle below the menu during a slow page load, but not at once", async () => {
    open("/good");
    fireEvent.click(screen.getByText("Slow"));
    expect(screen.queryByText("good page")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(await screen.findByRole("status", { name: "Loading" })).toBeInTheDocument();
    expect(screen.getByRole("navigation")).toBeInTheDocument();
    finishSlow();
    expect(await screen.findByText("slow page")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

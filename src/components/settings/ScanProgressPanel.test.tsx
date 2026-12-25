import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ScanProgressPanel } from "./ScanProgressPanel";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function show(isStale: boolean, scanRequest: Record<string, unknown>) {
  render(
    <MemoryRouter>
      <ScanProgressPanel scanRequest={scanRequest} triggerPending={false} label="TIFF" isStale={isStale} />
    </MemoryRouter>,
  );
}

describe("ScanProgressPanel", () => {
  it("shows a scan as stuck when the agent stopped before its first report", () => {
    show(true, { status: "claimed", claimed_at: minutesAgo(31) });
    expect(screen.getByText("TIFF scan may be stuck")).toBeInTheDocument();
    expect(screen.queryByText("TIFF scan running")).not.toBeInTheDocument();
    expect(screen.getByText(/No update from the agent in 31m/)).toBeInTheDocument();
  });

  it("leaves the stale rule to its caller", () => {
    show(false, { status: "claimed", claimed_at: minutesAgo(90), updated_at: minutesAgo(20) });
    expect(screen.getByText("TIFF scan running")).toBeInTheDocument();
    expect(screen.queryByText(/may be stuck/)).not.toBeInTheDocument();
  });
});

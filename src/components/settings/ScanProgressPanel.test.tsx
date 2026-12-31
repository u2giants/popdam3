import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScanProgressPanel } from "./ScanProgressPanel";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function show(scanRequest: Record<string, unknown>) {
  render(<ScanProgressPanel scanRequest={scanRequest} triggerPending={false} label="TIFF" />);
}

describe("ScanProgressPanel", () => {
  it("shows a scan an agent works on as running", () => {
    show({ status: "claimed", claimed_at: minutesAgo(90) });
    expect(screen.getByText("TIFF scan running")).toBeInTheDocument();
  });

  it("shows a scan whose agent stopped as waiting again", () => {
    show({ status: "pending", claimed_at: null, progress: { dirs_scanned: 4 } });
    expect(screen.getByText("Waiting for agent…")).toBeInTheDocument();
    expect(screen.queryByText("TIFF scan running")).not.toBeInTheDocument();
  });

  it("says why a scan failed", () => {
    show({ status: "error", claimed_at: minutesAgo(9), completed_at: minutesAgo(1), error: "No access" });
    expect(screen.getByText("No access")).toBeInTheDocument();
  });
});

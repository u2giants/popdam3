import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: vi.fn() }));
vi.mock("@/hooks/usePersistentOperation", () => ({ usePersistentOperation: vi.fn() }));

import { RebuildStatusDetail } from "./StyleGroupsSection";

const STEPS = ["1. Assign to groups", "2. Compute counts", "3. Select covers", "4. Remove empty groups"];

const steps = () => screen.getAllByText(/^\d\. /);
const currentStep = () => steps().find((step) => step.getAttribute("aria-current") === "step")?.textContent;

// The stages the worker reports during one run, in the order it reports them (#2110).
it("moves forward through the rebuild's real steps", () => {
  const reported = [
    {},
    { stage: "rebuild_assets" },
    { stage: "finalize_stats", substage: "counts" },
    { stage: "finalize_stats", substage: "counts_done" },
    { stage: "finalize_stats", substage: "primaries" },
    { stage: "finalize_stats", substage: "complete" },
    { stage: "delete_groups", substage: "complete" },
  ];
  const seen = reported.map((progress) => {
    const view = render(<RebuildStatusDetail state={{ status: "running", progress }} />);
    expect(steps().map((step) => step.textContent)).toEqual(STEPS);
    const step = STEPS.indexOf(currentStep() ?? "");
    view.unmount();
    return step;
  });
  expect(seen).toEqual([0, 0, 1, 2, 2, 2, 3]);
});

it("shows a step saved by an older version as the first", () => {
  render(<RebuildStatusDetail state={{ status: "interrupted", last_stage: "clear_assets" }} />);
  expect(currentStep()).toBe(STEPS[0]);
});

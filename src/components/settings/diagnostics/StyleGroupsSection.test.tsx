import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: vi.fn() }));
vi.mock("@/hooks/usePersistentOperation", () => ({ usePersistentOperation: vi.fn() }));

import { useAdminApi } from "@/hooks/useAdminApi";
import { usePersistentOperation } from "@/hooks/usePersistentOperation";
import { RebuildStatusDetail, StyleGroupsSection } from "./StyleGroupsSection";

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

// ── #2408: texts that were not true ──

/** The whole panel, with the Reconcile job in the given state and every other job idle. */
function renderPanel(reconcile: Record<string, unknown> = { status: "idle" }) {
  vi.mocked(useAdminApi).mockReturnValue({ call: vi.fn().mockResolvedValue({}) } as never);
  vi.mocked(usePersistentOperation).mockImplementation(((key: string) => {
    const state = key === "reconcile-style-group-stats" ? reconcile : { status: "idle" };
    return { state, isActive: state.status === "running", isQueued: false, isInterrupted: false };
  }) as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <StyleGroupsSection requestOp={vi.fn()} />
    </QueryClientProvider>,
  );
}
const isDone = (label: string) => screen.getByText(label).className.includes("line-through");

it("says on the rebuild button that files without a recognized SKU stay ungrouped", async () => {
  renderPanel();
  fireEvent.focus(screen.getByRole("button", { name: "Rebuild Style Groups" }));
  expect((await screen.findByRole("tooltip")).textContent).toContain("Files in a folder without a recognized SKU stay ungrouped.");
});

it("shows no number for covers until there is one", () => {
  const covers = (primaries_processed: number) => ({ status: "running", progress: { stage: "finalize_stats", substage: "primaries", counts_processed: 140, finalize_total_groups: 140, primaries_processed } });
  const view = render(<RebuildStatusDetail state={covers(0)} />);
  expect(screen.queryByText("Groups checked for a cover")).toBeNull();
  view.rerender(<RebuildStatusDetail state={covers(25)} />);
  expect(screen.getByText("Groups checked for a cover").parentElement?.textContent).toContain("25 / 140 groups");
});

it("shows the worker's closing message, created apart from refreshed", () => {
  const result_message = "Created 0 style groups, refreshed existing ones 13140 times, assigned 2 assets.";
  render(<RebuildStatusDetail state={{ status: "completed", progress: { stage: "delete_groups" }, result_message }} />);
  expect(screen.getByText(result_message)).toBeTruthy();
});

it.each([
  ["by this version", { stage: "complete", counts_processed: 230, primaries_processed: 230 }],
  ["by an older version, which saved no step", { counts_processed: 100, primaries_processed: 25 }],
])("shows both steps of a finished Reconcile as done, saved %s", (_by, progress) => {
  renderPanel({ status: "completed", progress });
  expect([isDone("1. Compute counts"), isDone("2. Select covers")]).toEqual([true, true]);
});

it("shows a running Reconcile on the step it is on", () => {
  renderPanel({ status: "running", progress: { stage: "primaries", counts_processed: 230, primaries_processed: 50 } });
  expect([isDone("1. Compute counts"), isDone("2. Select covers")]).toEqual([true, false]);
  expect(screen.getByText("Groups checked for a cover").parentElement?.textContent).toContain("50 / 230 groups");
});

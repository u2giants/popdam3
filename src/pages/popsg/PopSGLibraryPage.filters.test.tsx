import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PopSGLibraryPage from "./PopSGLibraryPage";

const { useQuery } = vi.hoisted(() => ({ useQuery: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQuery, useQueryClient: () => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useCrawlProgress", () => ({ useCrawlProgress: () => ({ status: "idle" }) }));
vi.mock("@/hooks/useCrawlLifecycle", () => ({ useCrawlLifecycle: () => ({}) }));

let tree: { licensor: string; properties: string[] }[];

beforeEach(() => {
  tree = [{ licensor: "Example Licensor", properties: ["Example Property"] }];
  useQuery.mockReset();
  useQuery.mockImplementation(({ queryKey }: { queryKey: string[] }) =>
    queryKey[1] === "tree" ? { data: tree } : { data: { rows: [], total: 0 } });
});

/** Filters the page last asked the files query for. */
const lastFilters = () =>
  useQuery.mock.calls.map(([options]) => options.queryKey).filter((key) => key[1] === "files").at(-1)[2];

describe("PopSG narrow-screen filters", () => {
  it("applies every sidebar filter from the Filters sheet", async () => {
    render(<PopSGLibraryPage />);
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    const trigger = screen.getByRole("button", { name: "Filters" });
    fireEvent.click(trigger);
    const sheet = within(screen.getByRole("dialog", { name: "Filters" }));

    fireEvent.click(sheet.getByRole("checkbox", { name: "pdf" }));
    expect(lastFilters()).toMatchObject({ fileTypes: ["pdf"] });

    fireEvent.click(sheet.getByRole("radio", { name: "No preview" }));
    expect(lastFilters()).toMatchObject({ thumbStatus: "missing" });
    // The hidden sidebar's radios must not steal the checked state.
    expect(sheet.getByRole("radio", { name: "No preview" })).toBeChecked();

    fireEvent.click(sheet.getByRole("button", { name: "Example Licensor" }));
    expect(lastFilters()).toMatchObject({ licensor: "Example Licensor", property: "all" });

    fireEvent.click(sheet.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(trigger).toHaveTextContent("Filters3");

    fireEvent.click(trigger);
    // Reopening expands the chosen licensor, so its folders are browsable.
    const reopened = within(screen.getByRole("dialog", { name: "Filters" }));
    fireEvent.click(reopened.getByRole("button", { name: "Example Property" }));
    expect(lastFilters()).toMatchObject({ licensor: "Example Licensor", property: "Example Property" });

    fireEvent.click(reopened.getByRole("button", { name: "Clear all" }));
    expect(lastFilters()).toMatchObject({ licensor: "all", property: "all", fileTypes: [], thumbStatus: "any" });
  });

  it("shows no Filters button before there are folders to filter", () => {
    tree = [];
    render(<PopSGLibraryPage />);
    expect(screen.queryByRole("button", { name: "Filters" })).toBeNull();
  });
});

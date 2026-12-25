import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PopSGLibraryPage from "./PopSGLibraryPage";

const { useQuery } = vi.hoisted(() => ({ useQuery: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQuery, useQueryClient: () => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useCrawlProgress", () => ({ useCrawlProgress: () => ({ status: "idle" }) }));
vi.mock("@/hooks/useCrawlLifecycle", () => ({ useCrawlLifecycle: () => ({}) }));

const file = (filename: string) => ({
  id: filename,
  filename,
  relative_path: `Licensor/Property/${filename}`,
  file_extension: "pdf",
  thumbnail_url: `https://preview.example/${filename}.png`,
});
const first = file("first.pdf");
const second = file("second.pdf");
const guideFirst = file("guide-first.pdf");
const guideSecond = file("guide-second.pdf");
const guide = {
  group_key: "guide",
  style_guide_name: "Example guide",
  directory_path: "Licensor/Property",
  file_count: 2,
};

let pageFiles: ReturnType<typeof file>[];

beforeEach(() => {
  pageFiles = [first, second];
  useQuery.mockImplementation(({ queryKey }: { queryKey: string[] }) => {
    switch (queryKey[1]) {
      case "files":
        return { data: { rows: pageFiles, total: 120 } };
      case "groups":
        return { data: { rows: [guide], total: 1 } };
      case "guide-files":
        return { data: [guideFirst, guideSecond] };
      default:
        return { data: [] };
    }
  });
});

function openFileFromGrid() {
  const page = render(<PopSGLibraryPage />);
  fireEvent.click(screen.getByRole("button", { name: "Files" }));
  const opener = screen.getByRole("button", { name: /first\.pdf/ });
  const search = screen.getByPlaceholderText("Search filename…");
  fireEvent.keyDown(search, { key: "ArrowRight" });
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(opener);
  return { ...page, opener, search, dialog: within(screen.getByRole("dialog", { name: "first.pdf" })) };
}

describe("PopSG file preview navigation", () => {
  it("limits arrows to the active preview and returns focus to its opener", async () => {
    const { opener, search, dialog } = openFileFromGrid();
    const previous = dialog.getByRole("button", { name: "Previous file" });
    const next = dialog.getByRole("button", { name: "Next file" });

    expect(dialog.getByRole("status")).toHaveTextContent("1 / 2 on this page");
    expect(previous).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(previous);
    fireEvent.keyDown(search, { key: "ArrowRight" });
    next.focus();
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
      fireEvent.keyDown(next, { key: "ArrowRight", [modifier]: true });
    }
    expect(dialog.getByRole("heading", { name: "first.pdf" })).toBeInTheDocument();

    fireEvent.keyDown(next, { key: "ArrowRight" });
    expect(dialog.getByRole("heading", { name: "second.pdf" })).toBeInTheDocument();
    expect(dialog.getByRole("status")).toHaveTextContent("2 / 2 on this page");
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(next).toHaveFocus();
    fireEvent.click(next);
    expect(dialog.getByRole("heading", { name: "second.pdf" })).toBeInTheDocument();
    fireEvent.click(previous);
    expect(dialog.getByRole("heading", { name: "first.pdf" })).toBeInTheDocument();

    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("shows when a refreshed page no longer includes the previewed file", async () => {
    const { rerender, search, dialog } = openFileFromGrid();

    pageFiles = [second];
    rerender(<PopSGLibraryPage />);
    expect(dialog.getByRole("status")).toHaveTextContent("This file is outside the current results.");
    expect(dialog.queryByRole("button", { name: "Next file" })).toBeNull();

    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(search).toHaveFocus());
  });

  it("uses guide files as siblings and returns focus to the guide card", async () => {
    render(<PopSGLibraryPage />);
    const opener = screen.getByRole("button", { name: /Example guide/ });
    fireEvent.click(opener);

    const guideDialog = within(screen.getByRole("dialog", { name: "Example guide" }));
    const firstFile = guideDialog.getByRole("button", { name: /guide-first\.pdf/ });
    fireEvent.keyDown(firstFile, { key: "ArrowRight" });
    expect(screen.getByRole("dialog", { name: "Example guide" })).toBeInTheDocument();
    fireEvent.click(firstFile);

    const dialog = within(screen.getByRole("dialog", { name: "guide-first.pdf" }));
    expect(dialog.getByRole("status")).toHaveTextContent("1 / 2 in this guide");
    const next = dialog.getByRole("button", { name: "Next file" });
    await waitFor(() => expect(next).toBeVisible());
    next.focus();
    fireEvent.keyDown(next, { key: "ArrowRight" });
    expect(dialog.getByRole("heading", { name: "guide-second.pdf" })).toBeInTheDocument();

    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

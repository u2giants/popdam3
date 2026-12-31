import { act, renderHook } from "@testing-library/react";
import type { MouseEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { useSelectionManager } from "@/hooks/useSelectionManager";

const items = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
const click = (over: Partial<MouseEvent> = {}) => ({ shiftKey: false, metaKey: false, ctrlKey: false, ...over }) as MouseEvent;
const shift = click({ shiftKey: true });

function setup() {
  const { result } = renderHook(() => useSelectionManager(items));
  return { result, selected: () => [...result.current.selectedIds].sort() };
}

describe("useSelectionManager after a link selects a file", () => {
  it("starts the next Shift-click from the linked file, not the file clicked before", () => {
    const { result, selected } = setup();
    act(() => result.current.handleSelect("a", click()));
    act(() => result.current.selectOnly("c"));
    expect(selected()).toEqual(["c"]);

    act(() => result.current.handleSelect("e", shift));
    expect(selected()).toEqual(["c", "d", "e"]);
  });

  it("treats the next Shift-click as a plain click when the linked file is not on the page", () => {
    const { result, selected } = setup();
    const onSingleClick = vi.fn();
    act(() => result.current.handleSelect("a", click()));
    act(() => result.current.selectOnly("elsewhere"));
    expect(selected()).toEqual(["elsewhere"]);

    act(() => result.current.handleSelect("d", shift, onSingleClick));
    expect(selected()).toEqual(["d"]);
    expect(onSingleClick).toHaveBeenCalledWith("d");

    act(() => result.current.handleSelect("b", shift));
    expect(selected()).toEqual(["b", "c", "d"]);
  });
});

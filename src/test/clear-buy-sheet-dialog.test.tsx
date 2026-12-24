import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { ClearBuySheetDialog } from "@/components/orders/ClearBuySheetDialog";

const preview = {
  import_id: "i1", file_name: "hfc.xlsx", imported_at: "2026-07-01T16:00:00Z",
  lines_to_delete: 3, lines_to_restore: 2, orders_to_delete: 1,
};

describe("Clear my last HFC upload", () => {
  beforeEach(() => rpc.mockReset());

  it("shows what will go and the right New York time, then clears only on the button", async () => {
    rpc.mockResolvedValue({ data: preview, error: null });
    const onCleared = vi.fn();
    render(<ClearBuySheetDialog open onClose={() => {}} onCleared={onCleared} />);
    expect(await screen.findByText(/12:00:00\sPM EDT: 3 lines removed,.*1 orders removed\. This cannot be undone\./)).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenLastCalledWith("clear_dam_buy_sheet_import", { p_import_id: null, p_apply: false });
    fireEvent.click(screen.getByRole("button", { name: "Clear it" }));
    await waitFor(() => expect(onCleared).toHaveBeenCalledOnce());
    expect(rpc).toHaveBeenLastCalledWith("clear_dam_buy_sheet_import", { p_import_id: "i1", p_apply: true });
  });

  it("shows the refusal and reports nothing cleared when the database says no", async () => {
    rpc.mockResolvedValueOnce({ data: preview, error: null })
      .mockResolvedValueOnce({ data: null, error: new Error("a newer upload exists") });
    const onCleared = vi.fn();
    render(<ClearBuySheetDialog open onClose={() => {}} onCleared={onCleared} />);
    await screen.findByText(/hfc\.xlsx/);
    fireEvent.click(screen.getByRole("button", { name: "Clear it" }));
    expect(await screen.findByText("a newer upload exists")).toBeInTheDocument();
    expect(onCleared).not.toHaveBeenCalled();
  });
});

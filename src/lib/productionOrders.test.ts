import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => vi.fn());
const schemaMock = vi.hoisted(() => vi.fn(() => ({ rpc: rpcMock })));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    schema: schemaMock,
  },
}));

import { fetchStyleProductionOrders, toStyleProductionOrders } from "./productionOrders";

describe("toStyleProductionOrders (#1272)", () => {
  it("maps shared rows and sorts soonest due first, undated last", () => {
    const out = toStyleProductionOrders([
      { production_order_id: "b", production_order_number: "D2", status: null, customer_name: null, quantity: null, order_date: null, due_date: null, updated_at: null },
      { production_order_id: "a", production_order_number: "D1", status: "Creating PO", customer_name: "Ross", quantity: "240", order_date: null, due_date: "2026-12-20", updated_at: "2026-11-01T00:00:00Z" },
    ]);
    expect(out.map((o) => o.prod_order_number)).toEqual(["D1", "D2"]);
    expect(out[0]).toMatchObject({ id: "a", order_status: "Creating PO", quantity: 240, customer_name: "Ross" });
    expect(out[1].quantity).toBeNull();
  });
});

describe("fetchStyleProductionOrders (#1304)", () => {
  beforeEach(() => {
    rpcMock.mockReset();
    schemaMock.mockClear();
  });

  it("throws when the RPC returns an error", async () => {
    const rpcError = { message: "permission denied for function dam_production_orders_for_sku" };
    rpcMock.mockResolvedValue({ data: null, error: rpcError });

    await expect(fetchStyleProductionOrders("AA062VMAT03")).rejects.toEqual(rpcError);
    expect(schemaMock).toHaveBeenCalledWith("api");
    expect(rpcMock).toHaveBeenCalledWith("dam_production_orders_for_sku", { p_sku: "AA062VMAT03" });
  });

  it("returns mapped, due-date-sorted rows on success", async () => {
    rpcMock.mockResolvedValue({
      data: [
        { production_order_id: "b", production_order_number: "D2", status: null, customer_name: null, quantity: null, order_date: null, due_date: "2027-01-15", updated_at: null },
        { production_order_id: "a", production_order_number: "D1", status: "Open", customer_name: "Target", quantity: 100, order_date: "2026-11-01", due_date: "2026-12-10", updated_at: null },
      ],
      error: null,
    });

    const rows = await fetchStyleProductionOrders("AA062VMAT03");
    expect(rows.map((r) => r.prod_order_number)).toEqual(["D1", "D2"]);
  });
});

import { ClipboardList } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import { CopyInlineButton, formatDateValue, SectionLabel } from "./parts";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface ProductionOrdersSectionProps extends Pick<StyleGroupDetail,
  | "productionOrders" | "productionOrdersFailed" | "productionOrdersPending" |
  "refetchProductionOrders"
> {
  group: StyleGroup;
}

export function ProductionOrdersSection({
  group, productionOrders, productionOrdersFailed, productionOrdersPending, refetchProductionOrders,
}: ProductionOrdersSectionProps) {
  return (
    <div>
      <SectionLabel>
        <span className="flex items-center gap-1.5"><ClipboardList className="h-3 w-3" /> Production POs</span>
      </SectionLabel>
      {group.sku && productionOrdersPending ? (
        <p className="text-[12px] text-muted-foreground/50">Loading production POs…</p>
      ) : productionOrdersFailed && !productionOrders ? (
        <div role="alert" className="flex items-center gap-2 text-[12px] text-destructive">
          <span>Could not load production POs. Try again later.</span>
          <button
            type="button"
            onClick={() => void refetchProductionOrders()}
            className="font-medium underline hover:no-underline cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : !productionOrders || productionOrders.length === 0 ? (
        <p className="text-[12px] text-muted-foreground/50">No production POs recorded for this SKU</p>
      ) : (
        <div className="space-y-2">
          {productionOrders.map((order) => (
            <div
              key={order.id}
              className="rounded-lg border border-[var(--pd-border,hsl(var(--border)))] px-3 py-2 text-[13px]"
            >
              <div className="group flex items-center gap-2">
                <span className="font-mono font-semibold text-foreground">{order.prod_order_number}</span>
                <CopyInlineButton value={order.prod_order_number} label="production PO" />
                {order.order_status && (
                  <Badge variant="outline" className="ml-auto h-4 text-[10px]">
                    {order.order_status}
                  </Badge>
                )}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-muted-foreground/75">
                {order.customer_name && <span>{order.customer_name}</span>}
                {order.quantity !== null && <span>Qty {Number(order.quantity).toLocaleString()}</span>}
                {formatDateValue(order.due_date) && <span>Due {formatDateValue(order.due_date)}</span>}
                {formatDateValue(order.order_date) && <span>Ordered {formatDateValue(order.order_date)}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

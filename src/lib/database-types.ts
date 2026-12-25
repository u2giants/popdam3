import type { Database, Json } from "@/integrations/supabase/types";

/** Columns of `api.dam_order_list`, from the generated description. */
export type OrderListViewColumn = keyof Database["api"]["Views"]["dam_order_list"]["Row"];

/**
 * Send SQL null to a function argument. The generated types never say that an
 * argument accepts null, so this widens that one value; its name and type stay checked.
 */
export function nullableArg<T>(value: T | null): T {
  return value as T;
}

/**
 * Pass an object to a jsonb column or argument. The client turns it into JSON as
 * it is; the compiler cannot match an interface or `unknown` values to `Json`.
 */
export function toJson<T extends object>(value: T): T & NonNullable<Json> {
  return value as T & NonNullable<Json>;
}

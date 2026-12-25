import type { Database } from "@/integrations/supabase/types";

type PublicTables = Database["public"]["Tables"];

/**
 * The filter steps shared by the Library's table and function queries. Column
 * names are checked against the generated description of the named table.
 */
export type LibraryQuery<Query, Table extends "assets" | "style_groups"> = {
  eq(column: keyof PublicTables[Table]["Row"], value: unknown): Query;
  in(column: keyof PublicTables[Table]["Row"], values: readonly unknown[]): Query;
  overlaps(column: keyof PublicTables[Table]["Row"], value: readonly unknown[]): Query;
  contains(column: keyof PublicTables[Table]["Row"], value: readonly unknown[]): Query;
  or(filters: string): Query;
};

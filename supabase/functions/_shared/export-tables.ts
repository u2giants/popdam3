import { exportOrderColumns } from "./export-pagination.ts";
import type { Database, TypedClient } from "./typed-client.ts";

type Tables = Database["public"]["Tables"];
/** What an export's list of tables may name, so that a renamed table fails the type check. */
export type ExportTable = keyof Tables | "licensors" | "properties" | "characters" | "plm_item_list";

/**
 * Resolve an export table name to its PostgREST source. Legacy names
 * `licensors`/`properties`/`characters` map to canonical core tables (#1301); `plm_item_list`
 * lives in the api schema.
 */
export function tableSource(db: TypedClient, table: string) {
  if (table === "licensors") return db.schema("core").from("licensor");
  if (table === "properties") return db.schema("core").from("property");
  if (table === "characters") return db.schema("core").from("character");
  if (table === "plm_item_list") return db.schema("api").from("plm_item_list");
  // The callers check the name against their list. An export reads whole rows, so one
  // table stands for all; the type of every table at once is too large to check.
  return db.from(table as "assets");
}

/** Junction rows have a composite identity; all other export sources expose id. */
export function orderedTableSource(db: TypedClient, table: string) {
  let query = tableSource(db, table).select("*");
  for (const column of exportOrderColumns(table)) query = query.order(column, { ascending: true });
  return query;
}

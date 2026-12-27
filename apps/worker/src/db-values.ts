/** Small type bridges between the worker's own shapes and the generated database description. They never change a value. */
import type { Database, Json } from "./database.types.js";
import type { OpState } from "./types.js";

type PublicFunctions = Database["public"]["Functions"];
export type RpcName = keyof PublicFunctions;
export type TableInsert<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Insert"];
export type TableUpdate<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Update"];
export type RpcArgs<N extends RpcName> = PublicFunctions[N]["Args"];

/** A worker value on its way into a JSON column or argument. The client turns it into JSON. */
export function asJson(value: object): NonNullable<Json> {
  return value as NonNullable<Json>;
}

/**
 * An empty function argument. Postgres accepts null for every argument, but the
 * generated description cannot say so.
 */
export function orNull<T>(value: T | null): T {
  return value as T;
}

/** The saved jobs by name, or none when the stored value is not a set of named jobs. */
export function storedOperations(value: unknown): Record<string, OpState> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, OpState> : {};
}

/** A stored JSON object, or null when the stored value is anything else. */
export function storedObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/**
 * Values the generated description of the database types more narrowly than the
 * database does (#2109). They are apart from ./typed-client.ts, so that a file
 * can use them without loading the client.
 */
import type { Database, Json } from "../../../src/integrations/supabase/types.ts";

export type { Json };

/**
 * The arguments of a database function. The client accepts an unknown name when
 * the argument it replaces is optional; `satisfies RpcArgs<"name">` refuses it.
 */
export type RpcArgs<N extends keyof Database["public"]["Functions"]> = Database["public"]["Functions"][N]["Args"];
/** The same for a function in the core schema. */
export type CoreRpcArgs<N extends keyof Database["core"]["Functions"]> = Database["core"]["Functions"][N]["Args"];

/**
 * An empty function argument. Postgres accepts null for every argument, but the
 * generated description cannot say so.
 */
export function orNull<T>(value: T | null): T {
  return value as T;
}

/** A value on its way into a JSON column or argument. The client turns it into JSON. */
export function asJson(value: object): NonNullable<Json> {
  return value as NonNullable<Json>;
}

/** Numbers for a vector argument. They travel as a list; the generated description calls the argument text. */
export function asVector(value: number[] | null): string {
  return value as unknown as string;
}

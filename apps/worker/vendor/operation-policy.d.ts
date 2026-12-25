// GENERATED from supabase/functions/_shared/operation-policy.d.ts by scripts/sync-shared-copies.mjs. Do not edit.
export type OperationPosition = "count" | "row" | "tagging" | "row-or-folder" | "stage-and-row";
export interface OperationDefinition {
  readonly name: string;
  readonly lane: string;
  readonly position: OperationPosition;
  /** The parameter that gives the job a list to work through; it then saves a number. */
  readonly listParam?: string;
  /** Left out: the worker continues an interrupted run by itself. "by-hand": only when a person starts it. "never": it starts over. */
  readonly resume?: "by-hand" | "never";
  readonly batchesPerTurn?: number;
  readonly progressResetsRetries?: boolean;
  readonly conflicts?: readonly string[];
}
export const OPERATIONS: Readonly<Record<string, OperationDefinition>>;
export const OP_NAMES: Record<string, string>;
export const OP_LANES: Record<string, string>;
export const OP_CONFLICTS: Readonly<Record<string, readonly string[]>>;
export function getOperationLane(opKey: string): string;
export function canResumeFrom(opKey: string, position: unknown, params?: Record<string, unknown>): boolean;
export function conflictsFor(opKey: string): readonly string[];

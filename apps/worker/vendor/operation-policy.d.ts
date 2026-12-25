// GENERATED from supabase/functions/_shared/operation-policy.d.ts by scripts/sync-shared-copies.mjs. Do not edit.
export type OperationPosition = "count" | "row" | "tagging" | "row-or-folder" | "stage-and-row";
export interface OperationDefinition {
  readonly name: string;
  readonly lane: string;
  readonly position: OperationPosition;
  readonly batchesPerTurn?: number;
  readonly progressResetsRetries?: boolean;
  readonly conflicts?: readonly string[];
}
export const OPERATIONS: Readonly<Record<string, OperationDefinition>>;
export const OP_NAMES: Record<string, string>;
export const OP_LANES: Record<string, string>;
export const OP_CONFLICTS: Readonly<Record<string, readonly string[]>>;
export function getOperationLane(opKey: string): string;
export function conflictsFor(opKey: string): readonly string[];

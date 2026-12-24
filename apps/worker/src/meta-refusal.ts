// When Meta refuses a tagging submission for the account (key, billing or limit),
// tagging uses the backup model chosen in POP's central admin until this pause
// ends, then tries Meta again. Kept in memory: a restart just tries Meta sooner.
import type { DefinitiveBatchRejectionError } from "./batch-submission-error.js";
import { isMetaDirectModel } from "./meta-model-api.js";

interface VisionModels { primary: string; fallback: string | null; providerPin: string | null }

export const META_REFUSAL_PAUSE_MS = 30 * 60 * 1000;
const ACCOUNT_REFUSALS: readonly number[] = [401, 402, 403, 429];
let refusedUntil = 0;

export function noteMetaRefusal(error: Pick<DefinitiveBatchRejectionError, "provider" | "status">, now = Date.now()): void {
  if (error.provider === "Meta" && ACCOUNT_REFUSALS.includes(error.status)) refusedUntil = now + META_REFUSAL_PAUSE_MS;
}

export function resetMetaRefusalForTests(): void { refusedUntil = 0; }

/** The backup as the only model while Meta is refusing; otherwise the models unchanged. */
export function modelsDuringMetaRefusal(models: VisionModels, now = Date.now()): VisionModels {
  if (now >= refusedUntil || !isMetaDirectModel(models.primary) || !models.fallback || isMetaDirectModel(models.fallback)) return models;
  return { primary: models.fallback, fallback: null, providerPin: null };
}

/** True when a run Meta refused can start again now on the backup. */
export function canRestartOnBackup(models: VisionModels, now = Date.now()): boolean {
  return modelsDuringMetaRefusal(models, now) !== models;
}

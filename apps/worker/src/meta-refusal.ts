/**
 * Who does the work when Meta refuses the account (key, billing or limit). Owner rulings
 * 2026-12-24 (tagging) and 2026-12-25 (every job): first Meta key, second Meta key, the same
 * model through OpenRouter on hosts that keep no text, then the backup model.
 * See docs/decisions/2026-12-24-image-tagging-order-when-meta-refuses.md.
 *
 * Keys, models and the approved list all come from POP's central admin. Refusals are kept in
 * memory only: a restart just tries the first key sooner.
 */
import { accountFingerprint } from "./batch-provider.js";
import { logger } from "./logger.js";
import { isMetaDirectModel, isTerminalMetaModelApiError, metaChatCompletion, MetaModelApiError, metaModelId } from "./meta-model-api.js";
import { requirePooledModel } from "./model-pool.js";
import { chatCompletion, isTerminalOpenRouterError, type ChatCompletionRequest, type ChatCompletionResult, type OpenRouterProviderInfo } from "./openrouter.js";
import { getOpenRouterApiKey } from "./openrouter-key.js";
import { getSharedPopdamKey } from "./shared-ai-config.js";

export interface VisionModels { primary: string; fallback: string | null; providerPin: string | null }
type MetaKeyId = (typeof META_KEY_IDS)[number];

/** Central admin's names for PopDAM's two Meta keys, in the order they are tried. */
export const META_KEY_IDS = ["meta", "meta-backup"] as const;
/** A refused key is tried again after this long, so tagging returns to it by itself. */
export const META_REFUSAL_PAUSE_MS = 30 * 60 * 1000;
const ACCOUNT_REFUSALS: readonly number[] = [401, 402, 403, 429];

const refusedUntil = new Map<MetaKeyId, number>();
let restartWanted = false;
let lastStep = "";

const isRefused = (id: MetaKeyId, now: number) => now < (refusedUntil.get(id) ?? 0);

export function resetMetaRefusalForTests(): void {
  refusedUntil.clear();
  restartWanted = false;
  lastStep = "";
}

/** True for the refusals that move tagging to the next step. */
export function isMetaAccountRefusal(error: unknown): boolean {
  // The immediate call (PopSG) reports a refusal this way. A refused picture is not a refused account.
  if (error instanceof MetaModelApiError) {
    return ACCOUNT_REFUSALS.includes(error.status) && !/content[_ -]?(filter|policy)|safety|moderation/i.test(error.body);
  }
  const refusal = error as { provider?: unknown; status?: unknown } | null;
  return refusal?.provider === "Meta" && ACCOUNT_REFUSALS.includes(Number(refusal.status));
}

/** Run one Meta submission; remember the key when Meta refuses its account. */
export async function withMetaRefusalNoted<T>(apiKey: string, submit: () => Promise<T>, now = Date.now): Promise<T> {
  try {
    return await submit();
  } catch (error) {
    if (isMetaAccountRefusal(error)) {
      for (const id of META_KEY_IDS) if (await getSharedPopdamKey(id) === apiKey) refusedUntil.set(id, now() + META_REFUSAL_PAUSE_MS);
    }
    throw error;
  }
}

/** The key that owns a saved Meta answer, or the key a new request should use. */
export async function metaTaggingKey(fingerprint?: unknown, now = Date.now()): Promise<string> {
  const first = await getSharedPopdamKey(META_KEY_IDS[0]) ?? "";
  if (typeof fingerprint === "string" && fingerprint) {
    for (const id of META_KEY_IDS) {
      const key = await getSharedPopdamKey(id);
      if (key && accountFingerprint(key) === fingerprint) return key;
    }
    return first;
  }
  if (!isRefused(META_KEY_IDS[0], now)) return first;
  const second = isRefused(META_KEY_IDS[1], now) ? null : await getSharedPopdamKey(META_KEY_IDS[1]);
  return second || first;
}

/** Meta's model as OpenRouter names it: meta-direct/x -> meta/x. */
export function openRouterTwin(model: string): string | null {
  return isMetaDirectModel(model) ? `meta/${metaModelId(model)}` : null;
}

/** The models to tag with right now; `stuck` when every step before is refused and none is left. */
export async function taggingRoute(models: VisionModels, now = Date.now()): Promise<{ models: VisionModels; stuck: boolean }> {
  const route = await pickRoute(models, now);
  if (route.step !== lastStep) {
    if (lastStep || route.step !== META_KEY_IDS[0]) logger.warn("ai-tag: tagging now uses", { step: route.step, model: route.models.primary });
    lastStep = route.step;
  }
  return { models: route.models, stuck: route.step === "stuck" };
}

async function pickRoute(models: VisionModels, now: number): Promise<{ models: VisionModels; step: string }> {
  if (!isMetaDirectModel(models.primary)) return { models, step: "assigned" };
  if (!isRefused("meta", now)) return { models, step: "meta" };
  if (!isRefused("meta-backup", now) && await getSharedPopdamKey("meta-backup")) return { models, step: "meta-backup" };
  const twin = openRouterTwin(models.primary)!;
  // Taking it off the approved list in central admin removes this step.
  if (await requirePooledModel(twin).then(() => true, () => false)) {
    return { models: { primary: twin, fallback: models.fallback, providerPin: null }, step: "openrouter" };
  }
  if (models.fallback && !isMetaDirectModel(models.fallback)) {
    return { models: { primary: models.fallback, fallback: null, providerPin: null }, step: "backup" };
  }
  return { models, step: "stuck" };
}

/** No step is left: every service allowed to tag refuses the account. The file was sent to none of them. */
export class TaggingRefusedError extends Error {
  constructor() {
    super("Every approved tagging service refuses the account");
    this.name = "TaggingRefusedError";
  }
}

/**
 * Tag one file with an immediate call, moving it along the ruled order. A refused request was
 * never processed, so the same file goes straight to the next step and is paid for once.
 * `call` must use withMetaRefusalNoted, or the next step is the same one again.
 */
export async function callAlongTaggingRoute<T>(
  assigned: VisionModels,
  call: (model: string) => Promise<T>,
  standInFailed: (error: unknown) => boolean,
): Promise<T> {
  for (let moves = 0; ; moves++) {
    const { models, stuck } = await taggingRoute(assigned);
    // A batch-only backup cannot answer an immediate call.
    if (stuck || (models.primary !== assigned.primary && models.primary.trim().endsWith(":batch"))) throw new TaggingRefusedError();
    try {
      return await call(models.primary);
    } catch (error) {
      if (isMetaAccountRefusal(error)) {
        if (moves < META_KEY_IDS.length) continue;
        throw new TaggingRefusedError();
      }
      // Whatever stops the stand-in moves the file to the backup (owner ruling 2026-12-24).
      const backup = models.fallback;
      if (models.primary === openRouterTwin(assigned.primary) && backup && !backup.trim().endsWith(":batch") && standInFailed(error)) return call(backup);
      throw error;
    }
  }
}

/**
 * One immediate call to a Meta model, moved along the ruled order up to OpenRouter. The backup
 * is the caller's. The key argument is ignored: this picks the key itself.
 */
export async function metaRoutedCompletion(_apiKey: string, request: ChatCompletionRequest, timeoutMs?: number): Promise<ChatCompletionResult> {
  let refusal: Error | undefined;
  for (const id of META_KEY_IDS) {
    if (isRefused(id, Date.now())) continue;
    const key = await getSharedPopdamKey(id);
    if (!key) continue;
    try {
      return await withMetaRefusalNoted(key, () => metaChatCompletion(key, request, timeoutMs));
    } catch (error) {
      if (!isMetaAccountRefusal(error)) throw error;
      refusal = error instanceof Error
        ? error
        : Object.assign(new Error("Meta account refused", { cause: error }), error);
    }
  }
  const twin = openRouterTwin(request.model);
  if (!twin || !await requirePooledModel(twin).then(() => true, () => false)) {
    throw refusal ?? new MetaModelApiError(402, "Meta refuses every key, and the same model is not approved for OpenRouter");
  }
  if (refusal) logger.warn("meta: account refused, using the same model through OpenRouter", { model: twin });
  try {
    const result = await chatCompletion(await getOpenRouterApiKey(), { ...request, model: twin }, timeoutMs);
    if (!result.toolCalls?.length && !result.content?.trim()) throw new Error("OpenRouter returned an empty reply");
    return { ...result, providerInfo: { ...result.providerInfo, routedModel: twin } };
  } catch (error) {
    // Preserve the provider error for callers that have no backup.
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { metaTwinFailed: true });
  }
}

/** Only an exhausted account route, never a direct Meta content refusal, moves to step four. */
export function metaRouteNeedsBackup(error: unknown): boolean {
  return isMetaAccountRefusal(error) || (error as { metaTwinFailed?: boolean } | null)?.metaTwinFailed === true;
}

/** The model to record for an answer of metaRoutedCompletion: the one that really answered. */
export function answeringModel(assigned: string, providerInfo?: OpenRouterProviderInfo): string {
  return providerInfo?.routedModel ?? assigned;
}

/** Errors of metaRoutedCompletion that another attempt on the same route cannot fix. */
export function isTerminalMetaRouteError(error: unknown): boolean {
  return isTerminalMetaModelApiError(error) || isTerminalOpenRouterError(error) || metaRouteNeedsBackup(error);
}

/** A run just ended on a refusal: look for tagging work now instead of at the next check. */
export function requestTaggingRestart(): void { restartWanted = true; }
export function takeTaggingRestart(): boolean {
  const wanted = restartWanted;
  restartWanted = false;
  return wanted;
}

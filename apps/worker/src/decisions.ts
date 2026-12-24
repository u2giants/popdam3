/**
 * Decision-model client: single-choice sorting (ERP product categories) and
 * yes/no questions about a picture (character pre-fill).
 *
 * Decision models answer a structured `choice` question in one forward pass
 * with a probability for every option and no generated text. Two routes:
 * - OpenRouter Decisions API (`https://openrouter.ai/api/alpha/decisions`),
 *   e.g. `liquid/d1.3-ultra`. Provider choice follows the shared provider
 *   registry like every other OpenRouter call (popcre/shared-db#7499).
 * - SubQ Decisions API (`https://api.subq.ai/v1/systemone`) for
 *   `subq-direct/subq-snap-*` models.
 *
 * Chosen by the 2026-12-08 bake-off (docs/bake-offs/2026-12-08-erp-sorting-decision-model.md).
 */
import { getProviderRegistryDirective, mergeProviderWithRegistry, PROVIDER_REGISTRY_UNAVAILABLE } from "./provider-registry.js";
import { requirePooledModel } from "./model-pool.js";
import { isSubqDirectModel, subqProviderModelId } from "./subq.js";

const OPENROUTER_DECISIONS_URL = "https://openrouter.ai/api/alpha/decisions";
const SUBQ_DECISIONS_URL = "https://api.subq.ai/v1/systemone";

/** True for model ids served only by a Decisions API (never chat completions). */
export function isDecisionModel(model: string | null | undefined): boolean {
  if (typeof model !== "string") return false;
  const m = model.trim();
  if (isSubqDirectModel(m)) return subqProviderModelId(m).startsWith("subq-snap");
  return m.startsWith("liquid/d1") || m.startsWith("google/gemini-decision") || m.startsWith("baseten/bison");
}

export interface DecisionChoice {
  choice: string;
  probability: number;
}

export class DecisionError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "DecisionError";
  }
}

export async function decideChoice(opts: {
  model: string;
  apiKey: string;
  state: string;
  instructions: string;
  criteria: Record<string, string>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<DecisionChoice> {
  await requirePooledModel(opts.model);
  const fetchImpl = opts.fetchImpl ?? fetch;
  const subq = isSubqDirectModel(opts.model);
  const body: Record<string, unknown> = {
    model: subq ? subqProviderModelId(opts.model) : opts.model,
    state: opts.state,
    questions: { answer: { type: "choice", instructions: opts.instructions, criteria: opts.criteria } },
  };
  if (!subq) {
    const directive = await getProviderRegistryDirective(opts.model, ["text"]);
    if (!directive.loaded) throw new DecisionError(PROVIDER_REGISTRY_UNAVAILABLE, 503);
    const provider = mergeProviderWithRegistry(undefined, directive);
    if (provider) body.provider = provider;
  }
  let response: Response;
  try {
    response = await fetchImpl(subq ? SUBQ_DECISIONS_URL : OPENROUTER_DECISIONS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
    });
  } catch (e) {
    throw new DecisionError(`Decision call failed: ${e instanceof Error ? e.name : "network error"}`);
  }
  if (!response.ok) throw new DecisionError(`Decision model returned HTTP ${response.status}`, response.status);
  const data = await response.json().catch(() => null) as
    { answers?: { answer?: { choice?: unknown; probabilities?: Record<string, unknown> } } } | null;
  const answer = data?.answers?.answer;
  const choice = answer?.choice;
  if (typeof choice !== "string" || !Object.hasOwn(opts.criteria, choice)) throw new DecisionError("Decision response had no valid choice");
  const probability = answer?.probabilities?.[choice];
  if (typeof probability !== "number" || !(probability >= 0 && probability <= 1)) throw new DecisionError("Decision response had no valid probability");
  return { choice, probability };
}

/**
 * Asks several yes/no questions about one picture and returns the probability of
 * "yes" per question id. OpenRouter only: it is the route that takes a picture
 * with many questions. Every question must come back with a score, or it throws.
 */
export async function decideYesNo(opts: {
  model: string;
  apiKey: string;
  state: string;
  imageDataUrl: string;
  questions: Record<string, string>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<Record<string, number>> {
  if (isSubqDirectModel(opts.model)) throw new DecisionError("Picture questions need an OpenRouter decision model");
  await requirePooledModel(opts.model);
  const directive = await getProviderRegistryDirective(opts.model, ["image"]);
  if (!directive.loaded) throw new DecisionError(PROVIDER_REGISTRY_UNAVAILABLE, 503);
  const ids = Object.keys(opts.questions);
  const body: Record<string, unknown> = {
    model: opts.model,
    state: [{ type: "text", text: opts.state }, { type: "image_url", image_url: { url: opts.imageDataUrl } }],
    questions: Object.fromEntries(ids.map((id, i) => [`c${i}`, { type: "noul", instructions: opts.questions[id] }])),
  };
  const provider = mergeProviderWithRegistry(undefined, directive);
  if (provider) body.provider = provider;
  let response: Response;
  try {
    response = await (opts.fetchImpl ?? fetch)(OPENROUTER_DECISIONS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
    });
  } catch (e) {
    throw new DecisionError(`Decision call failed: ${e instanceof Error ? e.name : "network error"}`);
  }
  if (!response.ok) throw new DecisionError(`Decision model returned HTTP ${response.status}`, response.status);
  const data = await response.json().catch(() => null) as
    { answers?: Record<string, { noul?: unknown; probability?: unknown }> } | null;
  return Object.fromEntries(ids.map((id, i) => {
    const answer = data?.answers?.[`c${i}`];
    const score = answer?.noul ?? answer?.probability;
    if (typeof score !== "number" || !Number.isFinite(score)) throw new DecisionError("Decision response is missing a score");
    return [id, Math.min(1, Math.max(0, score))];
  }));
}

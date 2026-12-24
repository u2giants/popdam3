import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import { modelPoolRefusal } from "../model-pool-core.ts";
import { centralKeyError, loadCentralPopdamKeys } from "../shared-ai-config.ts";

const DEFAULT_MODEL = "gpt-5.6-luna";
const FEATURE_KEY = "grid_ai_helper";
const ATTEMPT_TIMEOUT_MS = 15_000;
const ANTHROPIC_EFFORT = "low";
type Field = { key: string; label: string };

function isValidPlan(plan: unknown, fields: Field[]): boolean {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return false;
  const { field, value, summary } = plan as Record<string, unknown>;
  return Object.keys(plan).length === 3 &&
    Object.hasOwn(plan, "value") &&
    fields.some((allowed) => allowed.key === field) &&
    typeof summary === "string" &&
    (value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value));
}

function outputText(payload: Record<string, unknown>): string {
  if (typeof payload.output_text === "string") return payload.output_text;
  for (const item of (Array.isArray(payload.output) ? payload.output : []) as Array<Record<string, unknown>>) {
    for (const part of (Array.isArray(item.content) ? item.content : []) as Array<Record<string, unknown>>) {
      if (typeof part.text === "string") return part.text;
    }
  }
  return "";
}

export async function handlePlanGridBulkEdit(body: Record<string, unknown>) {
  const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
  const page = typeof body.page === "string" ? body.page.slice(0, 80) : "grid";
  const fields = (Array.isArray(body.fields) ? body.fields : [])
    .filter((field): field is Field => Boolean(field) && typeof field === "object" && typeof field.key === "string" && typeof field.label === "string")
    .slice(0, 120);
  if (!instruction || !fields.length) return err("Instruction and editable fields are required", 400);

  const client = serviceClient();
  // Central-only: provider keys come ONLY from the POP Admin Portal sealed store.
  // Bake-off 2026-12-10 (docs/bake-offs/2026-12-10-grid-helper-model-bakeoff.md):
  // Claude Haiku 5.5 is primary; the Portal assignment's fallback runs when it fails.
  const central = await loadCentralPopdamKeys(client);
  const assignment = central.runtime?.assignments?.find((a) => a.feature_key === FEATURE_KEY);
  const routes = [assignment?.primary_model || `openai/${DEFAULT_MODEL}`, assignment?.fallback_model]
    .filter((m): m is string => typeof m === "string" && m.trim().length > 0);
  // Model Pool enforcement (docs/MODEL_RULES.md): an unticked model never runs, and a refusal never fails over.
  const { data: poolRow, error: poolError } = await client.from("admin_config").select("value").eq("key", "AI_MODEL_POOL").maybeSingle();
  const pool = poolError ? null : poolRow?.value ?? null;
  const system =
    "Convert one bulk spreadsheet edit request into exactly one allowed field and one literal replacement value. Never broaden scope, calculate values, or return more than one edit.";
  const user = JSON.stringify({ page, instruction, allowed_fields: fields });
  const schema = {
    type: "object",
    properties: {
      field: { type: "string", enum: fields.map((field) => field.key) },
      value: { type: ["string", "number", "boolean", "null"] },
      summary: { type: "string" },
    },
    required: ["field", "value", "summary"],
    additionalProperties: false,
  };

  let lastError: Response | null = null;
  for (const model of routes) {
    const refusal = modelPoolRefusal(model, pool);
    if (refusal) return err(refusal, 400);
    const route = parseRoute(model);
    const keyProvider = route.straitly ? "straitly" : route.provider;
    const apiKey = central.keys.get(keyProvider) ?? "";
    if (!apiKey) {
      lastError = err(centralKeyError(keyProvider, central.status[keyProvider]), 503);
      continue;
    }
    let result: PlanResult;
    try {
      const signal = AbortSignal.timeout(ATTEMPT_TIMEOUT_MS);
      result = route.provider === "anthropic"
        ? await callAnthropic(apiKey, route.model, system, user, schema, signal, route.straitly)
        : await callOpenAi(apiKey, route.model, system, user, schema, signal, route.straitly);
    } catch {
      lastError = err(`Grid helper request failed for ${route.provider}`, 502);
      continue;
    }
    if ("error" in result) {
      lastError = err(result.error, 502);
      continue;
    }
    const plan = result.plan;
    if (!isValidPlan(plan, fields)) {
      lastError = err("AI returned an invalid edit plan", 502);
      continue;
    }
    return json({ ok: true, model: route.model, reasoning_effort: route.provider === "openai" ? "medium" : ANTHROPIC_EFFORT, plan });
  }
  return lastError ?? err("No grid helper model is configured", 503);
}

type Route = { provider: "openai" | "anthropic"; model: string; straitly: boolean };
const STRAITLY_ORIGIN = "https://api.straitly.ai";
/** Owner decision 2026-12-11: every Luna/Haiku call goes through Straitly. */
export function isStraitlyForcedModel(model: string): boolean {
  return /(^|[/-])(luna|haiku)([-.:]|$)/i.test(model.trim());
}
type PlanResult = { plan: unknown } | { error: string };

/** "anthropic-direct/claude-haiku-5-5" or "anthropic/…" → Anthropic; anything else → OpenAI direct. */
export function parseRoute(model: string): Route {
  const trimmed = model.trim();
  const prefix = trimmed.includes("/") ? trimmed.slice(0, trimmed.indexOf("/")) : "";
  const bare = trimmed.replace(/^[^/]+\//, "");
  if (prefix === "anthropic-direct" || prefix === "anthropic") {
    const anthropicModel = bare.replace(/\./g, "-");
    return { provider: "anthropic", model: anthropicModel, straitly: isStraitlyForcedModel(anthropicModel) };
  }
  return { provider: "openai", model: bare, straitly: isStraitlyForcedModel(bare) };
}

async function callOpenAi(
  apiKey: string,
  model: string,
  system: string,
  user: string,
  schema: unknown,
  signal: AbortSignal,
  straitly = false,
): Promise<PlanResult> {
  const response = await fetch(`${straitly ? STRAITLY_ORIGIN : "https://api.openai.com"}/v1/responses`, {
    method: "POST",
    signal,
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      reasoning: { effort: "medium" },
      input: [{ role: "system", content: system }, { role: "user", content: user }],
      text: { format: { type: "json_schema", name: "grid_bulk_edit", strict: true, schema } },
    }),
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) return { error: `OpenAI API error: ${response.status}` };
  try {
    return { plan: JSON.parse(outputText(payload)) };
  } catch {
    return { error: "AI returned an invalid edit plan" };
  }
}

async function callAnthropic(
  apiKey: string,
  model: string,
  system: string,
  user: string,
  schema: unknown,
  signal: AbortSignal,
  straitly = false,
): Promise<PlanResult> {
  const response = await fetch(`${straitly ? STRAITLY_ORIGIN : "https://api.anthropic.com"}/v1/messages`, {
    method: "POST",
    signal,
    headers: {
      "x-api-key": apiKey,
      ...(straitly ? { Authorization: `Bearer ${apiKey}` } : {}),
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      output_config: { effort: ANTHROPIC_EFFORT },
      system,
      messages: [{ role: "user", content: user }],
      tools: [{ name: "grid_bulk_edit", description: "Return the single bulk edit.", input_schema: schema }],
      tool_choice: { type: "tool", name: "grid_bulk_edit" },
    }),
  });
  const payload = await response.json().catch(() => ({})) as { content?: Array<{ type?: string; input?: unknown }> };
  if (!response.ok) return { error: `Anthropic API error: ${response.status}` };
  const input = payload.content?.find((part) => part.type === "tool_use")?.input;
  return { plan: input };
}

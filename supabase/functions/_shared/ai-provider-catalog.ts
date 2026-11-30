export interface CatalogEntry {
  id: string;
  name: string;
  context_length: number | null;
  input_modalities: string[];
  image_input: boolean | null;
  supports_tools: boolean;
  supports_tool_choice: boolean;
  tool_choice_modes: string[];
  supports_structured_outputs: boolean;
  supports_response_format: boolean;
  capability_source: string;
  applied_override: Record<string, unknown> | null;
  pricing: Record<string, unknown> | null;
}

export interface OpenRouterTwinInfo {
  id: string;
  name: string | null;
  context_length: number | null;
  input_modalities: string[];
  supported_parameters: string[];
  pricing: Record<string, unknown> | null;
}

export interface OpenRouterPublicIndex {
  byRawId: Map<string, OpenRouterTwinInfo>;
  byNormalizedKey: Map<string, OpenRouterTwinInfo>;
}

const DEFAULT_SCALEDOWN_PRICING: Record<string, unknown> = {
  prompt: "0.00000005",
  completion: "0",
};

/** All four published ScaleDown task models. */
export const SCALEDOWN_DIRECT_MODELS: readonly CatalogEntry[] = [
  {
    id: "scaledown/classify",
    name: "ScaleDown: Classify (direct API)",
    context_length: null,
    input_modalities: ["text"],
    image_input: false,
    supports_tools: false,
    supports_tool_choice: false,
    tool_choice_modes: [],
    supports_structured_outputs: false,
    supports_response_format: false,
    capability_source: "direct_provider",
    applied_override: null,
    pricing: DEFAULT_SCALEDOWN_PRICING,
  },
  {
    id: "scaledown/compress",
    name: "ScaleDown: Compress (direct API)",
    context_length: null,
    input_modalities: ["text"],
    image_input: false,
    supports_tools: false,
    supports_tool_choice: false,
    tool_choice_modes: [],
    supports_structured_outputs: false,
    supports_response_format: false,
    capability_source: "direct_provider",
    applied_override: null,
    pricing: DEFAULT_SCALEDOWN_PRICING,
  },
  {
    id: "scaledown/extract",
    name: "ScaleDown: Extract (direct API)",
    context_length: null,
    input_modalities: ["text"],
    image_input: false,
    supports_tools: false,
    supports_tool_choice: false,
    tool_choice_modes: [],
    supports_structured_outputs: false,
    supports_response_format: false,
    capability_source: "direct_provider",
    applied_override: null,
    pricing: DEFAULT_SCALEDOWN_PRICING,
  },
  {
    id: "scaledown/summarize",
    name: "ScaleDown: Summarize (direct API)",
    context_length: null,
    input_modalities: ["text", "image"],
    image_input: true,
    supports_tools: false,
    supports_tool_choice: false,
    tool_choice_modes: [],
    supports_structured_outputs: false,
    supports_response_format: false,
    capability_source: "direct_provider",
    applied_override: null,
    pricing: DEFAULT_SCALEDOWN_PRICING,
  },
];

export function usablePricing(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const pricing = value as Record<string, unknown>;
  const prompt = pricing.prompt;
  const completion = pricing.completion;
  const hasPrompt = typeof prompt === "number" || (typeof prompt === "string" && prompt.trim().length > 0);
  const hasCompletion = typeof completion === "number" ||
    (typeof completion === "string" && completion.trim().length > 0);
  return hasPrompt || hasCompletion ? pricing : null;
}

/**
 * Normalizes a bare model id so a direct provider's spelling matches OpenRouter's:
 * lowercase, no "~", no ":variant", dots as dashes, and no "-latest" or trailing date.
 */
export function normalizeModelMatchKey(name: string): string {
  return String(name || "")
    .toLowerCase()
    .replace(/^~/, "")
    .split(":")[0]
    .replace(/\./g, "-")
    .replace(/-latest$/, "")
    .replace(/-\d{8}$/, "")
    .replace(/-\d{4}-\d{2}-\d{2}$/, "");
}

function toTwinInfo(item: Record<string, unknown>): OpenRouterTwinInfo | null {
  const id = String(item.id ?? "");
  if (!id) return null;
  const arch = item.architecture as Record<string, unknown> | undefined;
  const params = Array.isArray(item.supported_parameters) ? item.supported_parameters.filter((p): p is string => typeof p === "string") : [];
  const inputModalities = Array.isArray(arch?.input_modalities) ? arch.input_modalities.filter((m): m is string => typeof m === "string") : [];
  return {
    id,
    name: typeof item.name === "string" ? item.name : null,
    context_length: typeof item.context_length === "number" ? item.context_length : null,
    input_modalities: inputModalities,
    supported_parameters: params,
    pricing: usablePricing(item.pricing),
  };
}

export function buildOpenRouterPublicIndex(
  items: ReadonlyArray<Record<string, unknown>>,
): OpenRouterPublicIndex {
  const byRawId = new Map<string, OpenRouterTwinInfo>();
  const byNormalizedKey = new Map<string, OpenRouterTwinInfo>();
  for (const item of items) {
    const info = toTwinInfo(item);
    if (!info) continue;
    if (!byRawId.has(info.id)) byRawId.set(info.id, info);
    const clean = info.id.replace(/^~/, "");
    const slash = clean.indexOf("/");
    if (slash < 0) continue;
    const key = `${clean.slice(0, slash).toLowerCase()}/${normalizeModelMatchKey(clean.slice(slash + 1))}`;
    if (!byNormalizedKey.has(key)) byNormalizedKey.set(key, info);
  }
  return { byRawId, byNormalizedKey };
}

export function lookupOpenRouterTwin(
  index: OpenRouterPublicIndex,
  vendor: string,
  bareId: string,
  accountItems: ReadonlyArray<Record<string, unknown>> = [],
): OpenRouterTwinInfo | null {
  const cleaned = String(bareId || "").replace(/^~/, "").split(":")[0];
  if (!cleaned) return null;
  const normalizedVendor = vendor.toLowerCase();
  const family = cleaned.replace(/-(?:\d{1,2}|\d{4}|\d{6}|\d{8}|\d+\.\d+)$/, "");
  const candidates = family === cleaned ? [cleaned, `${cleaned}-1`] : [cleaned, family];

  for (const candidate of candidates) {
    const exactId = `${normalizedVendor}/${candidate}`;
    const accountMatch = accountItems.find((item) => String(item.id) === exactId);
    if (accountMatch) {
      const info = toTwinInfo(accountMatch);
      if (info) return info;
    }
    const rawMatch = index.byRawId.get(exactId);
    if (rawMatch) return rawMatch;

    const normKey = `${normalizedVendor}/${normalizeModelMatchKey(candidate)}`;
    const normMatch = index.byNormalizedKey.get(normKey);
    if (normMatch) return normMatch;
  }
  return null;
}

function buildEntryFromTwin(
  fullId: string,
  displayName: string,
  twin: OpenRouterTwinInfo | null,
  defaults: {
    input_modalities: string[];
    image_input: boolean;
    supports_tools: boolean;
    supports_structured_outputs: boolean;
    supports_response_format: boolean;
    pricing?: Record<string, unknown> | null;
  },
): CatalogEntry {
  const hasTwinModalities = !!twin && twin.input_modalities.length > 0;
  const inputModalities = hasTwinModalities ? twin.input_modalities : defaults.input_modalities;
  const imageInput = hasTwinModalities ? inputModalities.includes("image") : defaults.image_input;
  const hasTwinParams = !!twin && twin.supported_parameters.length > 0;
  const supportsTools = hasTwinParams ? twin.supported_parameters.includes("tools") : defaults.supports_tools;
  const supportsToolChoice = hasTwinParams ? twin.supported_parameters.includes("tool_choice") : defaults.supports_tools;
  const supportsStructuredOutputs = hasTwinParams ? twin.supported_parameters.includes("structured_outputs") : defaults.supports_structured_outputs;
  const supportsResponseFormat = hasTwinParams ? twin.supported_parameters.includes("response_format") : defaults.supports_response_format;

  return {
    id: fullId,
    name: displayName,
    context_length: twin?.context_length ?? null,
    input_modalities: inputModalities,
    image_input: imageInput,
    supports_tools: supportsTools,
    supports_tool_choice: supportsToolChoice,
    tool_choice_modes: supportsToolChoice ? ["named", "required", "auto"] : [],
    supports_structured_outputs: supportsStructuredOutputs,
    supports_response_format: supportsResponseFormat,
    capability_source: "direct_provider",
    applied_override: null,
    pricing: twin?.pricing ?? defaults.pricing ?? null,
  };
}

function openAiDefaults(bareId: string) {
  const nonChat = /(?:embed|whisper|tts|dall-e|moderation|transcribe|sora|babbage|davinci|audio)/i
    .test(bareId);
  if (nonChat) {
    return {
      input_modalities: ["text"],
      image_input: false,
      supports_tools: false,
      supports_structured_outputs: false,
      supports_response_format: false,
    };
  }
  const visionCapable = /^(?:gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|gpt-6|chatgpt|o1|o3|o4)/i.test(bareId) &&
    !/^(?:o1-mini|o1-preview|gpt-3\.5)/i.test(bareId);
  return {
    input_modalities: visionCapable ? ["text", "image"] : ["text"],
    image_input: visionCapable,
    supports_tools: true,
    supports_structured_outputs: !/^gpt-3\.5/i.test(bareId),
    supports_response_format: true,
  };
}

export function mapOpenAiDirectModels(
  payload: unknown,
  openRouterIndex: OpenRouterPublicIndex,
  accountItems: ReadonlyArray<Record<string, unknown>> = [],
): CatalogEntry[] {
  const rawModels = (payload as { data?: unknown })?.data;
  if (!Array.isArray(rawModels)) return [];
  const mapped: CatalogEntry[] = [];
  for (const raw of rawModels) {
    const bareId = String((raw as { id?: unknown })?.id ?? "").trim();
    if (!bareId) continue;
    const rawName = String(
      (raw as { name?: unknown; display_name?: unknown })?.name ??
        (raw as { display_name?: unknown })?.display_name ??
        bareId,
    ).trim();
    const twin = lookupOpenRouterTwin(openRouterIndex, "openai", bareId, accountItems);
    const displayName = rawName && rawName !== bareId
      ? `${rawName} (direct API)`
      : `${twin?.name ? twin.name.replace(/^OpenAI:\s*/i, "") : bareId} (direct API)`;
    mapped.push(
      buildEntryFromTwin(
        `openai-direct/${bareId}`,
        displayName,
        twin,
        openAiDefaults(bareId),
      ),
    );
  }
  return mapped.sort((a, b) => a.id.localeCompare(b.id));
}

export function mapAnthropicDirectModels(
  payload: unknown,
  openRouterIndex: OpenRouterPublicIndex,
  accountItems: ReadonlyArray<Record<string, unknown>> = [],
): CatalogEntry[] {
  const rawModels = (payload as { data?: unknown })?.data;
  if (!Array.isArray(rawModels)) return [];
  const mapped: CatalogEntry[] = [];
  for (const raw of rawModels) {
    const bareId = String((raw as { id?: unknown })?.id ?? "").trim();
    if (!bareId) continue;
    const displayNameRaw = String(
      (raw as { display_name?: unknown; name?: unknown })?.display_name ??
        (raw as { name?: unknown })?.name ??
        bareId,
    ).trim();
    const twin = lookupOpenRouterTwin(openRouterIndex, "anthropic", bareId, accountItems);
    const visionCapable = !/^claude-2/i.test(bareId);
    mapped.push(
      buildEntryFromTwin(
        `anthropic-direct/${bareId}`,
        `${displayNameRaw || bareId} (direct API)`,
        twin,
        {
          input_modalities: visionCapable ? ["text", "image"] : ["text"],
          image_input: visionCapable,
          supports_tools: true,
          supports_structured_outputs: true,
          supports_response_format: true,
        },
      ),
    );
  }
  return mapped.sort((a, b) => a.id.localeCompare(b.id));
}

export function mapMetaDirectModels(
  payload: unknown,
  fallbackModels: ReadonlyArray<CatalogEntry>,
  openRouterIndex: OpenRouterPublicIndex,
  accountItems: ReadonlyArray<Record<string, unknown>> = [],
): CatalogEntry[] {
  const byId = new Map<string, CatalogEntry>(fallbackModels.map((m) => [m.id, m]));
  const rawModels = (payload as { data?: unknown })?.data;
  if (Array.isArray(rawModels)) {
    for (const raw of rawModels) {
      const bareId = String((raw as { id?: unknown })?.id ?? "").trim();
      if (!bareId) continue;
      const fullId = bareId.startsWith("meta-direct/") ? bareId : `meta-direct/${bareId}`;
      if (byId.has(fullId)) continue;
      const rawName = String(
        (raw as { name?: unknown; display_name?: unknown })?.name ??
          (raw as { display_name?: unknown })?.display_name ??
          bareId,
      ).trim();
      const twin = lookupOpenRouterTwin(openRouterIndex, "meta", bareId, accountItems);
      byId.set(
        fullId,
        buildEntryFromTwin(fullId, `${rawName || bareId} (direct API)`, twin, {
          input_modalities: ["text", "image"],
          image_input: true,
          supports_tools: true,
          supports_structured_outputs: true,
          supports_response_format: true,
        }),
      );
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function mapScaleDownDirectModels(
  payload: unknown,
  openRouterIndex: OpenRouterPublicIndex,
  accountItems: ReadonlyArray<Record<string, unknown>> = [],
): CatalogEntry[] {
  const byId = new Map<string, CatalogEntry>();
  const rawModels = (payload as { data?: unknown })?.data;
  if (Array.isArray(rawModels) && rawModels.length > 0) {
    for (const raw of rawModels) {
      const bareId = String((raw as { id?: unknown })?.id ?? "").trim().replace(/^scaledown\//, "");
      if (!bareId) continue;
      const fullId = `scaledown/${bareId}`;
      const preset = SCALEDOWN_DIRECT_MODELS.find((m) => m.id === fullId);
      const twin = lookupOpenRouterTwin(openRouterIndex, "scaledown", bareId, accountItems);
      const rawName = String(
        (raw as { name?: unknown; display_name?: unknown })?.name ??
          (raw as { display_name?: unknown })?.display_name ??
          "",
      ).trim();
      if (preset) {
        byId.set(fullId, { ...preset, pricing: twin?.pricing ?? preset.pricing });
      } else {
        byId.set(
          fullId,
          buildEntryFromTwin(fullId, rawName || `ScaleDown: ${bareId} (direct API)`, twin, {
            input_modalities: bareId === "summarize" ? ["text", "image"] : ["text"],
            image_input: bareId === "summarize",
            supports_tools: false,
            supports_structured_outputs: false,
            supports_response_format: false,
            pricing: DEFAULT_SCALEDOWN_PRICING,
          }),
        );
      }
    }
  }
  if (byId.size === 0) {
    for (const preset of SCALEDOWN_DIRECT_MODELS) {
      const bareId = preset.id.slice("scaledown/".length);
      const twin = lookupOpenRouterTwin(openRouterIndex, "scaledown", bareId, accountItems);
      byId.set(preset.id, { ...preset, pricing: twin?.pricing ?? preset.pricing });
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

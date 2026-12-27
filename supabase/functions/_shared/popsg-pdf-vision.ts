// Bounded Meta transcription for PopSG (content lease) and PopDAM (active PDF work).
// Provider credentials stay on the server; agents send only the rendered page.
export const POPSG_PDF_VISION_MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const TRANSCRIPTION_PROMPT =
  "Transcribe only text that is visually legible. Preserve reading order where possible. Do not infer, complete, correct, or invent unclear text. Omit unreadable text. Return only the transcription.";

// The answer plus room for the model's thinking, which counts against the limit.
const MAX_OUTPUT_TOKENS = 4096 + 16_384;

export interface PopSgPdfLease {
  status: string;
  claimed_by: string | null;
  claim_expires_at: string | null;
  content_identity: string;
}

export function assertPopSgPdfVisionLease(lease: PopSgPdfLease | null, agentId: string, identity: string, now = Date.now()): void {
  const expires = Date.parse(lease?.claim_expires_at ?? "");
  if (
    !lease || lease.status !== "claimed" || lease.claimed_by !== agentId ||
    lease.content_identity !== identity || !Number.isFinite(expires) || expires <= now
  ) {
    throw new Error("PopSG PDF transcription requires this agent's current content lease");
  }
}

export function validatePopSgPdfPage(image: unknown): asserts image is string {
  if (
    typeof image !== "string" || !image || image.length > Math.ceil(POPSG_PDF_VISION_MAX_IMAGE_BYTES / 3) * 4 ||
    image.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)
  ) {
    throw new Error("PDF transcription requires a bounded base64 PNG page");
  }
  const signature = atob(image.slice(0, 12)).slice(0, 8);
  if (signature !== "\x89PNG\r\n\x1a\n") throw new Error("PDF transcription requires a PNG page");
}

interface PageDependencies {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export class PdfPageRefusedError extends Error {}

function checkPagePolicy(text: string, status: number): void {
  if (/content[_ -]?(filter|policy)|safety|moderation/i.test(text)) {
    throw new PdfPageRefusedError(`PDF transcription provider refused the page (HTTP ${status})`);
  }
}

/** A provider answered with an error status. */
export class PdfProviderHttpError extends Error {
  constructor(readonly status: number, readonly accountRefused = false) {
    super(`PDF transcription provider failed (HTTP ${status})`);
  }
}

/** Meta's name for a model -> OpenRouter's name for the same model. */
export function openRouterPdfModel(model: string): string {
  return `meta/${model.slice("meta-direct/".length)}`;
}

/**
 * Owner ruling 2026-12-25 (Q135): when Meta refuses the account (key, billing or limit), the page
 * goes to the second Meta key, then to the same model through OpenRouter on hosts that keep no
 * text. The caller's backup model comes after that. A refused page is never sent on.
 */
export async function transcribePdfPageAlongRoute(
  model: string,
  keys: { meta: readonly string[]; openRouter?: string },
  image: string,
  dependencies: PageDependencies = {},
): Promise<string> {
  let refusal: unknown;
  for (const key of keys.meta) {
    try {
      return await transcribePopSgPdfPage(model, key, image, dependencies);
    } catch (error) {
      if (!(error instanceof PdfProviderHttpError && error.accountRefused)) throw error;
      refusal = error;
    }
  }
  if (!keys.openRouter) throw refusal ?? new Error("PDF transcription provider is not configured");
  return await transcribeWithOpenRouter(model, keys.openRouter, image, dependencies);
}

async function transcribeWithOpenRouter(model: string, apiKey: string, image: string, dependencies: PageDependencies): Promise<string> {
  validatePopSgPdfPage(image);
  const response = await (dependencies.fetch ?? fetch)("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(55_000),
    body: JSON.stringify({
      model: openRouterPdfModel(model),
      messages: [{
        role: "user",
        content: [
          { type: "image_url", image_url: { url: `data:image/png;base64,${image}` } },
          { type: "text", text: TRANSCRIPTION_PROMPT },
        ],
      }],
      max_tokens: MAX_OUTPUT_TOKENS,
      provider: { zdr: true, data_collection: "deny" },
    }),
  });
  if (!response.ok) {
    checkPagePolicy(await response.text(), response.status);
    throw new PdfProviderHttpError(response.status);
  }
  const result = await response.json() as { choices?: Array<{ finish_reason?: string; message?: { content?: unknown; refusal?: string | null } }> };
  const choice = result.choices?.[0];
  if (choice?.message?.refusal || choice?.finish_reason === "content_filter") throw new PdfPageRefusedError("PDF transcription provider refused the page");
  if (choice?.finish_reason === "length") throw new Error("PDF transcription provider returned an incomplete response");
  const text = typeof choice?.message?.content === "string" ? choice.message.content.trim() : "";
  if (!text) throw new Error("PDF transcription provider returned no readable text");
  return text;
}

export async function transcribePopSgPdfPage(
  model: string,
  apiKey: string,
  image: string,
  dependencies: PageDependencies = {},
): Promise<string> {
  validatePopSgPdfPage(image);
  if (!model.startsWith("meta-direct/") || !model.slice("meta-direct/".length).trim()) {
    throw new Error("PDF transcription requires the configured direct Meta model");
  }
  if (!apiKey) throw new Error("PDF transcription provider is not configured");
  const request = dependencies.fetch ?? fetch;
  const sleep = dependencies.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = dependencies.now ?? Date.now;
  const deadline = now() + 55_000;
  const delays = [1_000, 2_000, 4_000, 8_000];
  const body = JSON.stringify({
    model: model.slice("meta-direct/".length),
    input: [{
      role: "user",
      content: [
        { type: "input_image", image_url: `data:image/png;base64,${image}` },
        { type: "input_text", text: TRANSCRIPTION_PROMPT },
      ],
    }],
    max_output_tokens: MAX_OUTPUT_TOKENS,
  });
  let response: Response;
  for (let attempt = 0;; attempt++) {
    const remaining = deadline - now();
    if (remaining <= 0) throw new Error("PDF transcription provider exceeded its bounded deadline");
    response = await request("https://api.meta.ai/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(remaining),
    });
    if (response.ok) break;
    // Contributor capacity may appear as model_not_found/503. Retry the same
    // model and identical page, never expose its raw error.
    const text = await response.text();
    checkPagePolicy(text, response.status);
    const capacity = response.status === 503 || (response.status === 404 && /model_not_found|model not found/i.test(text));
    const delay = delays[attempt];
    if (!capacity || delay === undefined || now() + delay >= deadline) {
      const accountRefused = [401, 402, 403, 429].includes(response.status);
      throw new PdfProviderHttpError(response.status, accountRefused);
    }
    await sleep(delay);
  }
  const result = await response.json() as {
    status?: string;
    incomplete_details?: { reason?: string };
    output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  if (result.incomplete_details?.reason === "content_filter") throw new PdfPageRefusedError("PDF transcription provider refused the page");
  if (result.status !== "completed" || !Array.isArray(result.output)) {
    throw new Error("PDF transcription provider returned an incomplete response");
  }
  const parts = result.output.filter((entry) => entry.type === "message").flatMap((entry) => entry.content ?? []);
  if (parts.some((part) => part.type === "refusal")) throw new PdfPageRefusedError("PDF transcription provider refused the page");
  const text = parts.filter((part) => part.type === "output_text" && typeof part.text === "string").map((part) => part.text).join("").trim();
  if (!text) throw new Error("PDF transcription provider returned no readable text");
  return text;
}

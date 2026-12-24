import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  keys: new Map<string, string>([["anthropic", "test-anthropic"], ["openai", "test-openai"], ["straitly", "test-straitly"]]),
  primary: "anthropic-direct/claude-haiku-5-5" as string | null,
  fallback: "openai/gpt-6-luna" as string | null,
  pool: null as unknown,
}));

vi.mock("../http.ts", () => ({
  json: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }),
  err: (error: string, status = 400) => new Response(JSON.stringify({ ok: false, error }), { status }),
}));
vi.mock("../service-client.ts", () => ({
  serviceClient: () => ({}),
}));
vi.mock("../shared-ai-config.ts", () => ({
  loadCentralPopdamKeys: async () => ({
    keys: fixture.keys,
    status: { anthropic: fixture.keys.has("anthropic") ? "ok" : "missing", openai: fixture.keys.has("openai") ? "ok" : "missing" },
    updatedAt: {},
    runtime: {
      assignments: [{ feature_key: "grid_ai_helper", primary_model: fixture.primary, fallback_model: fixture.fallback }],
      pool: Object.entries(fixture.pool ?? {}).map(([provider_endpoint, allowed_model_ids]) => ({ provider_endpoint, allowed_model_ids })),
    },
  }),
  centralKeyError: (provider: string, status: string) => `CENTRAL_AI_KEY_UNAVAILABLE: ${provider} ${status}`,
}));

import { handlePlanGridBulkEdit, parseRoute } from "./grid-ai-handler.ts";

const body = { page: "orders", instruction: "set status to Approved", fields: [{ key: "status", label: "Status" }] };
const anthropicOk = () =>
  new Response(JSON.stringify({ content: [{ type: "tool_use", input: { field: "status", value: "Approved", summary: "s" } }] }), { status: 200 });
const openAiOk = () => new Response(JSON.stringify({ output_text: JSON.stringify({ field: "status", value: "Approved", summary: "s" }) }), { status: 200 });

beforeEach(() => {
  fixture.keys = new Map([["anthropic", "test-anthropic"], ["openai", "test-openai"], ["straitly", "test-straitly"]]);
  fixture.primary = "anthropic-direct/claude-haiku-5-5";
  fixture.fallback = "openai/gpt-6-luna";
  fixture.pool = { "anthropic-direct": ["anthropic-direct/claude-haiku-5-5"], openrouter: ["openai/gpt-6-luna"] };
  vi.unstubAllGlobals();
});

describe("parseRoute", () => {
  it("routes Anthropic ids to Anthropic direct with dashed versions", () => {
    expect(parseRoute("anthropic-direct/claude-haiku-5-5")).toEqual({ provider: "anthropic", model: "claude-haiku-5-5", straitly: true });
    expect(parseRoute("anthropic/claude-haiku-5.5")).toEqual({ provider: "anthropic", model: "claude-haiku-5-5", straitly: true });
    expect(parseRoute("openai/gpt-6-luna")).toEqual({ provider: "openai", model: "gpt-6-luna", straitly: true });
    expect(parseRoute("anthropic/claude-sonnet-5-5")).toEqual({ provider: "anthropic", model: "claude-sonnet-5-5", straitly: false });
    expect(parseRoute("openai/gpt-6-sol")).toEqual({ provider: "openai", model: "gpt-6-sol", straitly: false });
  });
});

describe("handlePlanGridBulkEdit", () => {
  it.each([null, { openrouter: ["openai/gpt-6-luna"] }])("refuses a model outside the Model Pool without failing over (%j)", async (pool) => {
    fixture.pool = pool;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handlePlanGridBulkEdit(body);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("Model Pool");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the Anthropic primary with a forced tool call", async () => {
    const fetchMock = vi.fn().mockResolvedValue(anthropicOk());
    vi.stubGlobal("fetch", fetchMock);
    const response = await handlePlanGridBulkEdit(body);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ model: "claude-haiku-5-5", plan: { field: "status", value: "Approved" } });
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.straitly.ai/v1/messages");
    expect(JSON.parse(request.body).tool_choice).toEqual({ type: "tool", name: "grid_bulk_edit" });
    expect(JSON.parse(request.body).output_config).toEqual({ effort: "low" });
  });

  it("falls back to the assigned OpenAI model when the primary fails", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: {} }), { status: 529 }))
      .mockResolvedValueOnce(openAiOk());
    vi.stubGlobal("fetch", fetchMock);
    const response = await handlePlanGridBulkEdit(body);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ model: "gpt-6-luna" });
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.straitly.ai/v1/responses");
  });

  it("returns the last error when every route fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 429 })));
    const response = await handlePlanGridBulkEdit(body);
    expect(response.status).toBe(502);
    expect(await response.text()).toContain("OpenAI API error: 429");
  });

  it("uses a fresh timeout for the fallback after a transport failure", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("connection reset")).mockResolvedValueOnce(openAiOk());
    vi.stubGlobal("fetch", fetchMock);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      const response = await handlePlanGridBulkEdit(body);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ model: "gpt-6-luna" });
      expect(timeout.mock.calls).toEqual([[15_000], [15_000]]);
      expect(fetchMock.mock.calls[0][1].signal).toBe(timeout.mock.results[0].value);
      expect(fetchMock.mock.calls[1][1].signal).toBe(timeout.mock.results[1].value);
    } finally {
      timeout.mockRestore();
    }
  });

  it("fails loudly with a named error when a central key is missing", async () => {
    fixture.keys = new Map();
    fixture.fallback = null;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handlePlanGridBulkEdit(body);
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("CENTRAL_AI_KEY_UNAVAILABLE: straitly");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { field: "secret", value: 1, summary: "s" },
    { field: "status", summary: "s" },
    { field: "status", value: null, summary: {} },
    { field: "status", value: [], summary: "s" },
  ])("falls back after an invalid Anthropic plan (%j)", async (input) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ content: [{ type: "tool_use", input }] })))
      .mockResolvedValueOnce(openAiOk());
    vi.stubGlobal("fetch", fetchMock);
    const response = await handlePlanGridBulkEdit(body);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ model: "gpt-6-luna" });
  });
});

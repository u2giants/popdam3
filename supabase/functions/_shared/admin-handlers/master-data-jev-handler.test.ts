import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  apiKey: "test-openrouter-key",
  pool: { value: { openrouter: ["liquid/d1.3-ultra"] } } as { value: unknown } | null,
  poolError: null as { message: string } | null,
}));

vi.mock("../http.ts", () => ({
  json: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }),
  err: (error: string, status = 400) => new Response(JSON.stringify({ ok: false, error }), { status }),
}));

vi.mock("../service-client.ts", () => ({
  serviceClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: fixture.pool, error: fixture.poolError }) }),
      }),
    }),
  }),
}));

// Central-only: the OpenRouter key comes from the POP Admin Portal sealed store.
vi.mock("../shared-ai-config.ts", () => ({
  loadCentralPopdamKeys: async () => ({
    keys: new Map(fixture.apiKey ? [["openrouter", fixture.apiKey]] : []),
    status: { openrouter: fixture.apiKey ? "ok" : "missing" },
    updatedAt: {},
    runtime: null,
  }),
  centralKeyError: (provider: string, status: string) => `CENTRAL_AI_KEY_UNAVAILABLE: ${provider} ${status}`,
}));

import { handleRankMasterDataMatchCandidates, parseJevCandidateRanking } from "./master-data-jev-handler.ts";

const candidates = [
  { target_id: "first", target_label: "Disney" },
  { target_id: "second", target_label: "Disney Consumer Products" },
];

beforeEach(() => {
  fixture.apiKey = "test-openrouter-key";
  fixture.pool = { value: { openrouter: ["liquid/d1.3-ultra"] } };
  fixture.poolError = null;
  vi.unstubAllGlobals();
});

describe("parseJevCandidateRanking", () => {
  it("maps a typed Jev choice back to its candidate index", () => {
    expect(parseJevCandidateRanking({
      type: "choice",
      choice: "candidate_1",
      probabilities: { candidate_0: 0.15, candidate_1: 0.8, no_match: 0.05 },
      confidence: 0.75,
    }, 2)).toEqual({ choice_index: 1, probabilities: [0.15, 0.8], confidence: 0.75 });
  });

  it("preserves an explicit no-match decision", () => {
    expect(
      parseJevCandidateRanking({
        type: "choice",
        choice: "no_match",
        probabilities: { candidate_0: 0.1, candidate_1: 0.1, no_match: 0.8 },
        confidence: 0.7,
      }, 2).choice_index,
    ).toBeNull();
  });

  it("does not recommend a low-confidence choice", () => {
    expect(
      parseJevCandidateRanking({
        type: "choice",
        choice: "candidate_1",
        probabilities: { candidate_0: 0.2, candidate_1: 0.75, no_match: 0.05 },
        confidence: 0.4,
      }, 2).choice_index,
    ).toBeNull();

    expect(
      parseJevCandidateRanking({
        type: "choice",
        choice: "candidate_1",
        probabilities: { candidate_0: 0.3, candidate_1: 0.55, no_match: 0.15 },
        confidence: 0.9,
      }, 2).choice_index,
    ).toBeNull();
  });

  it("rejects missing or out-of-range candidate probabilities", () => {
    expect(() =>
      parseJevCandidateRanking({
        type: "choice",
        choice: "candidate_0",
        probabilities: { candidate_0: 1.2, candidate_1: 0, no_match: 0 },
        confidence: 1,
      }, 2)
    ).toThrow("omitted a candidate probability");
  });
});

describe("handleRankMasterDataMatchCandidates", () => {
  it("uses the decisions endpoint with a pinned model and privacy routing", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: "liquid/d1.3-ultra-20261130",
          answers: {
            match: {
              type: "choice",
              choice: "candidate_1",
              probabilities: { candidate_0: 0.15, candidate_1: 0.8, no_match: 0.05 },
              confidence: 0.75,
            },
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleRankMasterDataMatchCandidates({
      field_key: "licensor",
      raw_value: "Disney Products",
      candidates,
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      ranking: { choice_index: 1, probabilities: [0.15, 0.8], confidence: 0.75 },
    });

    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/alpha/decisions");
    const body = JSON.parse(request.body);
    expect(body).toMatchObject({
      model: "liquid/d1.3-ultra",
      provider: { zdr: true, data_collection: "deny" },
    });
    expect(body.questions.match.criteria).toHaveProperty("no_match");
  });

  it("fails loudly with a named error when the central OpenRouter key is missing", async () => {
    fixture.apiKey = "";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handleRankMasterDataMatchCandidates({ field_key: "licensor", raw_value: "Disney", candidates });
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("CENTRAL_AI_KEY_UNAVAILABLE");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["disabled", { value: { openrouter: ["liquid/d1.3-ultra-20261130"] } }, null, 403],
    ["missing", null, null, 403],
    ["unreadable", null, { message: "down" }, 503],
  ])("sends nothing when the Model Pool entry is %s", async (_case, pool, poolError, status) => {
    fixture.pool = pool;
    fixture.poolError = poolError;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handleRankMasterDataMatchCandidates({ field_key: "licensor", raw_value: "Disney", candidates });
    expect(response.status).toBe(status);
    expect(await response.text()).toContain("Model Pool");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects unsupported fields before making a model call", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handleRankMasterDataMatchCandidates({
      field_key: "sku",
      raw_value: "ABC123",
      candidates,
    });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("assesses one existing candidate against no-match", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: "liquid/d1.3-ultra-20261130",
          answers: {
            match: {
              type: "choice",
              choice: "candidate_0",
              probabilities: { candidate_0: 0.9, no_match: 0.1 },
              confidence: 0.9,
            },
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleRankMasterDataMatchCandidates({
      field_key: "customer",
      raw_value: "Disney Products",
      candidates: [candidates[0]],
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ranking: { choice_index: 0, probabilities: [0.9], confidence: 0.9 },
    });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).questions.match.criteria).toEqual({
      candidate_0: "Disney",
      no_match: "None of the candidates is clearly the same entity as the raw value.",
    });
  });
});

describe("OpenRouter Decisions live contract", () => {
  it.skipIf(!process.env.OPENROUTER_API_KEY)(
    "accepts Liquid D1.3 Ultra choice questions with privacy routing",
    async () => {
      const apiKey = (process.env.OPENROUTER_API_KEY ?? "")
        .replace(/[\r\n"' ]/g, "")
        .replace(/^OPENROUTER_API_KEY=/, "");
      const response = await fetch("https://openrouter.ai/api/alpha/decisions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "liquid/d1.3-ultra",
          state: { field: "customer", raw_value: "Acme Incorporated" },
          questions: {
            match: {
              type: "choice",
              instructions: "Choose the candidate that identifies the same company, or no_match.",
              criteria: {
                candidate_0: "ACME Inc",
                no_match: "No credible match",
              },
            },
          },
          provider: { zdr: true, data_collection: "deny" },
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(parseJevCandidateRanking(payload.answers?.match ?? {}, 1).choice_index).toBe(0);
    },
    20_000,
  );
});

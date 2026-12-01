import { expect, it } from "vitest";
import { getPopSGQueryEmbedding, zeroResultFallback } from "./popsg-query-embedding.ts";
import { addNameToVocabulary, createSpellingContext } from "./search-spelling.ts";

it("PopSG hybrid awaits the catalog and embeds ordinary words", async () => {
  let calls = 0;
  const result = await getPopSGQueryEmbedding("hybrid", "friendly animal", async () => ({ data: [], error: null }), () => {
    calls++;
    return Promise.resolve([1]);
  });
  expect(calls).toBe(1);
  expect(result).toEqual({ embedding: [1], skipped: null, corrected: null });
});
it("PopSG product codes intentionally skip embedding", async () => {
  const result = await getPopSGQueryEmbedding("hybrid", "TEST123", async () => ({ data: [{ id: "1" }], error: null }), () => {
    throw new Error("must not embed");
  });
  expect(result).toEqual({ embedding: null, skipped: "product_code", corrected: null });
});
it("PopSG keyword mode never calls the catalog or embedding service", async () => {
  const result = await getPopSGQueryEmbedding("keyword", "words", () => {
    throw new Error("must not lookup");
  }, () => {
    throw new Error("must not embed");
  });
  expect(result).toEqual({ embedding: null, skipped: null, corrected: null });
});
it("PopSG hybrid embedding outage fails rather than returning keyword results", async () => {
  await expect(getPopSGQueryEmbedding("hybrid", "words", async () => ({ data: [], error: null }), () => Promise.resolve(null)))
    .rejects.toThrow("Search unavailable");
});
it("PopSG hybrid embeds the typed words while spelling runs", async () => {
  const seen: string[] = [];
  const result = await getPopSGQueryEmbedding("hybrid", "harry poter", async () => ({ data: [], error: null }), (q) => {
    seen.push(q);
    return Promise.resolve([1]);
  }, async () => ({ corrected: null, meaningful: true }));
  expect(seen).toEqual(["harry poter"]);
  expect(result).toEqual({ embedding: [1], skipped: null, corrected: null });
});
it("PopSG hybrid skips pictures for words with no catalog meaning", async () => {
  const result = await getPopSGQueryEmbedding(
    "hybrid",
    "xqzvplm",
    async () => ({ data: [], error: null }),
    () => Promise.resolve([1]),
    async () => ({ corrected: null, meaningful: false }),
  );
  expect(result).toEqual({ embedding: null, skipped: "not_meaningful", corrected: null });
});
it("PopSG name expansion needs a clear winner", async () => {
  const { nameExpansion } = await import("./popsg-query-embedding.ts");
  const names = { names: ["Harry Potter", "Harry Potter TV Series", "Mickey"], vectors: [[1, 0, 0], [0.8, 0.6, 0], [0, 0, 1]] };
  expect(nameExpansion([1, 0.05, 0], names)).toBe("Harry Potter");
  expect(nameExpansion([0.95, 0.31, 0], names)).toBeNull();
  expect(nameExpansion([0.5, 0.5, 0.5], names)).toBeNull();
  expect(nameExpansion(null, names)).toBeNull();
  expect(nameExpansion([1, 0, 0], null)).toBeNull();
});

it("empty-result fallback prefers the longest known name inside the words, then the nearest spelling", () => {
  const names = new Set(["example hero", "hero", "sidekick"]);
  const vocabulary = new Map([["example", 1], ["hero", 1], ["sidekick", 1], ["sidekicks", 1]]);
  expect(zeroResultFallback("Sidekick Example-Hero", names, vocabulary)?.fallback).toBe("example hero");
  expect(zeroResultFallback("amazing hero", names, vocabulary)?.fallback).toBe("hero");
  expect(zeroResultFallback("sidekicks", names, vocabulary)?.fallback).toBe("sidekick");
  expect(zeroResultFallback("exampel", names, vocabulary)?.fallback).toBe("example");
  expect(zeroResultFallback("example hero", names, vocabulary)?.fallback).toBe("hero");
  expect(zeroResultFallback("zzzzqq", names, vocabulary)).toBeNull();
  expect(zeroResultFallback("zzzzqq", names, null)).toBeNull();
  expect(zeroResultFallback("", names, vocabulary)).toBeNull();
});

it("fallback kind: a name plus other words is listed after all-word matches unless a product word narrows it", () => {
  const names = new Set(["example hero", "hero"]);
  const vocabulary = new Map([["example", 1], ["hero", 1]]);
  const products = new Set(["canvas"]);
  expect(zeroResultFallback("amazing hero", names, vocabulary, products)).toEqual({ fallback: "hero", kind: "name" });
  expect(zeroResultFallback("hero canvas", names, vocabulary, products)).toEqual({ fallback: "hero", kind: "narrowed_name" });
  expect(zeroResultFallback("amazing example hero canvas", names, vocabulary, products)?.kind).toBe("narrowed_name");
  expect(zeroResultFallback("example hero", names, vocabulary, products)).toEqual({ fallback: "hero", kind: "narrowed_name" });
  expect(zeroResultFallback("exampel", names, vocabulary, products)).toEqual({ fallback: "example", kind: "spelling" });
});

it("empty-result fallback prefers a whole name over a joined two-word form on a tie", () => {
  const names = new Set(["heroman", "hero ben"]);
  const vocabulary = new Map([["heroben", 1], ["heroman", 1], ["hero", 1]]);
  expect(zeroResultFallback("heromen", names, vocabulary)?.fallback).toBe("heroman");
});

it("returns the spelling fix with the embedding so no second call is needed (#1430 Step 8)", async () => {
  const lookup = async () => ({ data: [], error: null });
  const embed = async () => [0.1];
  const fixed = await getPopSGQueryEmbedding("hybrid", "wordz", lookup, embed, async () => ({ corrected: "words", meaningful: true }));
  expect(fixed).toEqual({ embedding: [0.1], skipped: null, corrected: "words" });
  const gibberish = await getPopSGQueryEmbedding("hybrid", "qqq", lookup, embed, async () => ({ corrected: "x", meaningful: false }));
  expect(gibberish.corrected).toBeNull();
  const keyword = await getPopSGQueryEmbedding("keyword", "wordz", lookup, embed);
  expect(keyword.corrected).toBeNull();
});

it("empty-result fallback uses catalog context to break multi-word spelling ties", () => {
  const names = new Set(["blue panda", "red pando"]);
  const vocabulary = new Map<string, number>();
  const context = createSpellingContext();
  for (const name of ["Blue Panda", "Red Pando"]) {
    addNameToVocabulary(vocabulary, name, 1_000_000, context);
  }
  expect(zeroResultFallback("red pandz", names, vocabulary, new Set(), context)).toEqual({
    fallback: "red pando",
    kind: "spelling",
  });
});

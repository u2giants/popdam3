/**
 * Query-embedding orchestration for dam-search-ai.
 *
 * The SigLIP2 service (apps/text-embed) runs one CPU forward pass per request
 * and concurrent requests queue behind each other (measured 2026-11-08, #804:
 * a solo call p50 570 ms / p95 1383 ms; two concurrent calls answered ~2.9 s
 * each). Search used to fan the query's product-phrase variants out as one
 * HTTP call each, serialising them on the service and paying 1–3 s of tail.
 * Batched into ONE request they share a single forward pass and a single
 * latency draw. Embeddings are deterministic, so a bounded per-isolate cache
 * also serves repeated searches and the eval harness's warm-up pass for free.
 */
/** Why a batch answered without text-meaning vectors (the service's `text_error`, plus its `took_ms`). */
export type TextMissing = { reason: "timeout" | "failed" | "unknown"; tookMs: number | null };

export type BatchEmbedOutcome =
  | {
    status: "ok";
    vectors: number[][];
    /** popdam3#1037 Step 6: text-meaning (Qwen3) vectors from the same call, when the service sends them. */
    textVectors?: (number[] | null)[];
    textModel?: string | null;
    textMissing?: TextMissing;
  }
  | { status: "absent" }
  | { status: "failed" };

export interface QueryEmbedTransport {
  /** One batched round trip. "absent" = service predates the batch endpoint. */
  embedBatch(texts: string[]): Promise<BatchEmbedOutcome>;
  /** Single-text round trip with its own retry (pre-batch behavior). */
  embedOne(text: string): Promise<number[] | null>;
}

export interface QueryEmbedder {
  embed(text: string): Promise<number[] | null>;
  embedAll(texts: string[]): Promise<Map<string, number[] | null>>;
  /** Picture AND text-meaning vectors for every text from ONE batched call (#804, #1037). */
  /** A cached text vector from a model other than `expectedModel` counts as a miss. */
  embedAllWithText(texts: string[], expectedModel?: string | null): Promise<EmbedWithText>;
}

export interface TextVector {
  vector: number[];
  model: string;
}

export interface EmbedWithText {
  vectors: Map<string, number[] | null>;
  textVectors: Map<string, TextVector | null>;
  textMissing?: TextMissing;
}

const MAX_BATCH_SIZE = 16;
const MAX_CACHE_ENTRIES = 256;

export function createQueryEmbedder(transport: QueryEmbedTransport): QueryEmbedder {
  // Map preserves insertion order: oldest entry is the first key; a read
  // refreshes recency so the eviction is LRU, not FIFO.
  const cache = new Map<string, number[]>();
  const cached = (text: string): number[] | null => {
    const vector = cache.get(text) ?? null;
    if (vector) {
      cache.delete(text);
      cache.set(text, vector);
    }
    return vector;
  };
  const remember = (text: string, vector: number[] | null) => {
    if (!vector) return;
    if (!cache.has(text) && cache.size >= MAX_CACHE_ENTRIES) {
      cache.delete(cache.keys().next().value as string);
    }
    cache.set(text, vector);
  };

  // Two simultaneous cold misses for the same texts share ONE batch call instead of
  // queueing two forward passes on the service (#1430). The entry lives only while
  // the call is in flight, so a failed outcome is never cached. The transport takes
  // no caller signal, so one caller giving up cannot fail another.
  const inFlight = new Map<string, Promise<BatchEmbedOutcome>>();
  const requestBatches = async (texts: string[]): Promise<BatchEmbedOutcome> => {
    if (texts.length <= MAX_BATCH_SIZE) return transport.embedBatch(texts);
    const vectors: number[][] = [];
    const textVectors: (number[] | null)[] = [];
    let textModel: string | null = null;
    let textMissing: TextMissing | undefined;
    for (let start = 0; start < texts.length; start += MAX_BATCH_SIZE) {
      const chunk = texts.slice(start, start + MAX_BATCH_SIZE);
      const outcome = await transport.embedBatch(chunk);
      if (outcome.status !== "ok") return outcome;
      if (textModel && outcome.textModel && textModel !== outcome.textModel) return { status: "failed" };
      textModel = outcome.textModel ?? textModel;
      textMissing ??= outcome.textMissing;
      vectors.push(...outcome.vectors);
      textVectors.push(...chunk.map((_, index) => outcome.textVectors?.[index] ?? null));
    }
    return { status: "ok", vectors, textVectors, textModel, ...(textMissing ? { textMissing } : {}) };
  };
  const embedBatch = async (texts: string[]): Promise<BatchEmbedOutcome> => {
    const sorted = [...new Set(texts)].sort();
    const key = JSON.stringify(sorted);
    let shared = inFlight.get(key);
    if (!shared) {
      shared = requestBatches(sorted).finally(() => inFlight.delete(key));
      inFlight.set(key, shared);
    }
    const outcome = await shared;
    if (outcome.status !== "ok") return outcome;
    const at = texts.map((text) => sorted.indexOf(text));
    return {
      ...outcome,
      vectors: at.map((index) => outcome.vectors[index]),
      ...(outcome.textVectors ? { textVectors: at.map((index) => outcome.textVectors![index] ?? null) } : {}),
    };
  };

  const textCache = new Map<string, TextVector>();
  const cachedText = (text: string): TextVector | null => {
    const hit = textCache.get(text) ?? null;
    if (hit) {
      textCache.delete(text);
      textCache.set(text, hit);
    }
    return hit;
  };
  const rememberText = (text: string, value: TextVector | null) => {
    if (!value) return;
    if (!textCache.has(text) && textCache.size >= MAX_CACHE_ENTRIES) {
      textCache.delete(textCache.keys().next().value as string);
    }
    textCache.set(text, value);
  };

  return {
    async embedAllWithText(texts, expectedModel) {
      const vectors = new Map<string, number[] | null>();
      const textVectors = new Map<string, TextVector | null>();
      const misses: string[] = [];
      for (const text of new Set(texts)) {
        const picture = cached(text);
        const hit = cachedText(text);
        // After an admin changes the text model, an old vector would fail every repeat (#1052).
        const meaning = hit && expectedModel && hit.model !== expectedModel ? null : hit;
        vectors.set(text, picture);
        textVectors.set(text, meaning);
        if (!picture || !meaning) misses.push(text);
      }
      if (!misses.length) return { vectors, textVectors };
      const outcome = await embedBatch(misses);
      // Only the batch endpoint carries text vectors: an absent endpoint or a failure leaves
      // them null and the caller fails the search when the text leg is required (D4).
      if (outcome.status !== "ok") {
        for (const text of misses) {
          if (!cached(text)) vectors.set(text, null);
        }
        return { vectors, textVectors };
      }
      misses.forEach((text, index) => {
        const vector = outcome.vectors[index] ?? null;
        vectors.set(text, vector);
        remember(text, vector);
        const textVector = outcome.textVectors?.[index] ?? null;
        const meaning = textVector && outcome.textModel ? { vector: textVector, model: outcome.textModel } : null;
        textVectors.set(text, meaning);
        rememberText(text, meaning);
      });
      return { vectors, textVectors, ...(outcome.textMissing ? { textMissing: outcome.textMissing } : {}) };
    },

    async embed(text) {
      const hit = cached(text);
      if (hit) return hit;
      const vector = await transport.embedOne(text);
      remember(text, vector);
      return vector;
    },

    async embedAll(texts) {
      const out = new Map<string, number[] | null>();
      const misses: string[] = [];
      for (const text of new Set(texts)) {
        const hit = cached(text);
        if (hit) out.set(text, hit);
        else {
          out.set(text, null);
          misses.push(text);
        }
      }
      if (!misses.length) return out;

      const outcome = await embedBatch(misses);
      if (outcome.status === "ok") {
        misses.forEach((text, index) => {
          const vector = outcome.vectors[index] ?? null;
          out.set(text, vector);
          remember(text, vector);
        });
        return out;
      }
      if (outcome.status === "failed") return out; // caller fails the search, never merges partial

      // Old service without the batch endpoint: per-text calls, same as before.
      await Promise.all(
        misses.map(async (text) => {
          const vector = await transport.embedOne(text);
          out.set(text, vector);
          remember(text, vector);
        }),
      );
      return out;
    },
  };
}

import { requiredEnv } from "../_shared/env.ts";
import { logger } from "../_shared/logger.ts";
import { setRequestAction } from "../_shared/request-context.ts";
import { isLiveName } from "../_shared/retired-labels.ts";
import { createClient } from "../_shared/supabase-js.ts";
import { corsServe, err, json } from "../_shared/http.ts";
import { readJsonObject } from "../_shared/request-error.ts";
import { asJson, asVector, type Database, orNull, typedServiceClient } from "../_shared/typed-client.ts";
import { authenticateUser } from "../_shared/admin-auth.ts";
import { rolesGrantAdmin } from "../_shared/auth-policy.ts";
import { parseSemanticFloor, SEARCH_MIN_SEMANTIC_SCORE_KEY } from "../_shared/semantic-floor.ts";
import { unwrapConfigValue } from "../_shared/config-utils.ts";
import { loadDamSearchMode, requireDamAccess, searchAccessStatus } from "../_shared/search-access.ts";
import { expandProductQueries } from "../_shared/search-query-expand.ts";
import { getPopSGQueryEmbedding, nameExpansion, type NameVectors, validNameVectors, zeroResultFallback } from "../_shared/popsg-query-embedding.ts";
import { hasCatalogCodeFormat } from "../_shared/catalog-code-format.ts";
import { withSearchLookupBudget } from "../_shared/search-request-budget.ts";
import { isProductCodeSearch } from "../_shared/product-code.ts";
import {
  addNameToVocabulary,
  checkSpelling,
  createSpellingContext,
  RARE_WORD_DOCS,
  type SpellingContext,
  type SpellingLookup,
  VOCABULARY_BUDGET_MS,
} from "../_shared/search-spelling.ts";
import { mergeSearchPages, type SearchHit, type SearchPage } from "../_shared/dam-search-merge.ts";
import { type BatchEmbedOutcome, createQueryEmbedder, type EmbedWithText, type TextMissing } from "../_shared/query-embed-batch.ts";
import { type LicensorName, namedLicensorIds, withSemanticLicensorScope } from "../_shared/named-licensors.ts";
import { buildNameIndex, namedCharacterScope, namedLookupKeys, type NamedScope, namedSearchPhrases, withNamedScope } from "../_shared/named-characters.ts";

/**
 * Query embeddings must use the SAME model as document picture vectors:
 * google/siglip2-base-patch16-naflex text tower → 768, L2-normalized.
 * Hosted by apps/text-embed (TEXT_EMBED_URL). Never mix gte-small/384 here.
 */
const SIGLIP2_MODEL = "google/siglip2-base-patch16-naflex";
const SIGLIP2_DIM = 768;
const TEXT_MEANING_DIM = 1024;
export const SEARCH_TEXT_LEG_MODE_KEY = "SEARCH_TEXT_LEG_MODE";
export const SEARCH_TEXT_EMBEDDING_MODEL_KEY = "SEARCH_TEXT_EMBEDDING_MODEL";
/**
 * Text-meaning floor (#1037 O3, tuned on the scorecard Nov 18, 2026). Below 0.45 the model does not
 * know the words: a name it never saw ("groot") scored 0.42 against unrelated products and
 * outranked every exact match. A 0.08 margin under the best in-scope score keeps products that say
 * every typed word ("pooh sign", 0.62-0.66) and drops look-alikes of the product word (other
 * characters' signs, 0.54-0.57) that the database default of 0.10 let in; 0.05 starved misspelled
 * searches, which lean on this leg.
 */
export const TEXT_MIN_SCORE = 0.45;
export const TEXT_SCORE_MARGIN = 0.08;
/** Optional admin_config overrides (numbers 0-1), so the floor is tuned on the scorecard without a deploy. */
export const SEARCH_TEXT_MIN_SCORE_KEY = "SEARCH_TEXT_MIN_SCORE";
export const SEARCH_TEXT_SCORE_MARGIN_KEY = "SEARCH_TEXT_SCORE_MARGIN";

const VOCABULARY_TTL_MS = 60 * 60 * 1000;
// Measured live 2026-11-18: under load the name lookup took ~1.5 s and every typed search
// answered "Search unavailable"; the request deadline also limits this lookup.
const NAME_SCOPE_TIMEOUT_MS = 5000;
const LICENSOR_READ_TIMEOUT_MS = 3000;
const PRODUCT_WORDS = [
  "canvas",
  "hamper",
  "mat",
  "doormat",
  "coir",
  "rug",
  "clock",
  "chest",
  "storage",
  "frame",
  "framed",
  "plaque",
  "banner",
  "lenticular",
  "glass",
  "tray",
  "desk",
  "print",
  "sign",
];
const PRODUCT_WORD_SET: ReadonlySet<string> = new Set(PRODUCT_WORDS);
type VocabularyData = { words: Map<string, number>; context: SpellingContext };
let vocabularyCache: { expires: number; data: Promise<VocabularyData> } | null = null;
/** Exact licensor, property and character names, filled with the spelling vocabulary. */
let knownFullNames = new Set<string>();
const normalizeName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const SPELLING_NAMES_KEY = "SEARCH_SPELLING_NAMES_V2";

async function loadNames(table: "licensor" | "property" | "character", signal: AbortSignal): Promise<string[]> {
  // Pages load in parallel: ~15k characters paged one by one overran the spelling budget.
  const pageSize = 1000;
  const { count, error: countError } = await typedServiceClient().schema("core").from(table).select("id", { count: "exact", head: true }).abortSignal(signal);
  if (countError) throw new Error(countError.message);
  const pages = await Promise.all(Array.from({ length: Math.ceil((count ?? 0) / pageSize) }, async (_, page) => {
    const from = page * pageSize;
    const { data, error } = await typedServiceClient().schema("core").from(table).select("name,status").order("id").range(from, from + pageSize - 1)
      .abortSignal(
        signal,
      );
    if (error) throw new Error(error.message);
    return (data ?? []) as Record<string, unknown>[];
  }));
  return pages.flat().flatMap((row) => isLiveName(row.name, row.status) ? [row.name] : []);
}

/** Live name load from the core tables, saved as one admin_config row for cold starts. */
async function rebuildSpellingNames(signal: AbortSignal): Promise<string[]> {
  const names = (await Promise.all([
    loadNames("licensor", signal),
    loadNames("property", signal),
    loadNames("character", signal),
  ])).flat();
  // Search has its names either way; an unsaved copy is only slower next time.
  const { error } = await typedServiceClient().from("admin_config").upsert({
    key: SPELLING_NAMES_KEY,
    value: { built_at: new Date().toISOString(), names },
    updated_at: new Date().toISOString(),
  });
  if (error) logger.error("Spelling names not saved", { error });
  return names;
}

/**
 * One saved row instead of ~17 page reads, so a cold isolate answers inside the
 * spelling budget. A stale row is used as is and refreshed in the background.
 */
async function spellingNames(signal: AbortSignal): Promise<string[]> {
  const { data, error } = await typedServiceClient().from("admin_config").select("value")
    .eq("key", SPELLING_NAMES_KEY).abortSignal(signal).maybeSingle();
  if (error) logger.error("Saved spelling names not read; loading them from their tables", { error });
  const saved = unwrapConfigValue(data?.value) as { built_at?: string; names?: unknown } | null;
  if (!Array.isArray(saved?.names)) return await rebuildSpellingNames(signal);
  if (!saved.built_at || Date.now() - Date.parse(saved.built_at) > VOCABULARY_TTL_MS) {
    const refresh = rebuildSpellingNames(AbortSignal.timeout(30_000)).catch((error) => {
      logger.error("Spelling name refresh failed", { error });
    });
    (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(refresh);
  }
  return saved.names.filter((name): name is string => typeof name === "string");
}

/**
 * Licensor ids and names, cached hourly (a few dozen rows). Fails open to an empty list:
 * a failed read only skips the licensor scope for that search (#892), it never fails it.
 */
/** Test hook: forget cached licensor names. */
export function resetLicensorCacheForTests() {
  licensorCache = null;
}
let licensorCache: { expires: number; value: Promise<LicensorName[]> } | null = null;
function licensorNames(): Promise<LicensorName[]> {
  if (licensorCache && licensorCache.expires > Date.now()) return licensorCache.value;
  const value = (async () => {
    // Recorded aliases ("Peanuts" for "Peanuts Worldwide") name a licensor too (#897).
    const core = typedServiceClient().schema("core");
    const [licensors, aliases] = await Promise.all([
      core.from("licensor").select("id,name").abortSignal(AbortSignal.timeout(LICENSOR_READ_TIMEOUT_MS)),
      core.from("licensor_alias").select("licensor_id,alias").abortSignal(AbortSignal.timeout(LICENSOR_READ_TIMEOUT_MS)),
    ]);
    if (licensors.error) throw new Error(licensors.error.message);
    const rows = (data: unknown, idKey: string, nameKey: string) =>
      ((data ?? []) as Record<string, unknown>[]).flatMap((row) =>
        typeof row[idKey] === "string" && typeof row[nameKey] === "string" ? [{ id: row[idKey] as string, name: row[nameKey] as string }] : []
      );
    // A failed alias read keeps the canonical names: scoping by name still works.
    if (aliases.error) logger.error("Licensor alias read failed; scoping by canonical names only", { error: aliases.error });
    const names = [...rows(licensors.data, "id", "name"), ...(aliases.error ? [] : rows(aliases.data, "licensor_id", "alias"))];
    // Never keep an empty answer for the hour: the next search reads again.
    if (names.length === 0) licensorCache = null;
    return names;
  })().catch((error) => {
    logger.error("Licensor names read failed; searching without licensor scope", { error });
    licensorCache = null;
    return [];
  });
  licensorCache = { expires: Date.now() + VOCABULARY_TTL_MS, value };
  return value;
}

function namedRows<K extends string>(rows: unknown, fields: readonly K[]): rows is Array<Record<K, string>> {
  return Array.isArray(rows) && rows.every((row: unknown) =>
    row !== null && typeof row === "object" &&
    fields.every((field) => typeof (row as Record<string, unknown>)[field] === "string")
  );
}

/** A required lookup for typed names. Null means unavailable, while {} is a valid unscoped search. */
async function loadNamedScope(texts: ReadonlyArray<string | null>, requestSignal: AbortSignal): Promise<NamedScope | null> {
  const phrases = namedSearchPhrases(texts);
  if (!phrases.length) return {};
  if (requestSignal.aborted) return null;
  const controller = new AbortController();
  const abort = () => controller.abort(requestSignal.reason);
  requestSignal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), NAME_SCOPE_TIMEOUT_MS);
  try {
    // Names spelled with other spacing ("spider man" for "spiderman") come from the spelling
    // vocabulary, which checkSpelling has loaded by now; without it only exact spacing matches.
    const { data, error } = await typedServiceClient().rpc("get_dam_search_named_rows", { p_keys: namedLookupKeys(phrases, knownFullNames) })
      .abortSignal(controller.signal);
    if (error || controller.signal.aborted || !data || typeof data !== "object") return null;
    const { characters, aliases, properties, propertyCharacters, licensorNames } = data as Record<string, unknown>;
    if (
      !namedRows(characters, ["id", "name"]) || !namedRows(aliases, ["characterId", "alias"]) ||
      !namedRows(properties, ["id", "name"]) ||
      !namedRows(propertyCharacters, ["propertyId", "characterId"]) ||
      !Array.isArray(licensorNames) || !licensorNames.every((name) => typeof name === "string")
    ) return null;
    return namedCharacterScope(
      texts,
      buildNameIndex({
        characters,
        aliases,
        properties,
        propertyCharacters,
        licensorNames,
        productWords: PRODUCT_WORDS,
        knownNames: knownFullNames,
      }),
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    requestSignal.removeEventListener("abort", abort);
  }
}

/** PopSG licensor/property name vectors (scripts/popsg-name-vectors.mjs), cached hourly. */
let nameVectorCache: { expires: number; value: Promise<NameVectors | null> } | null = null;
function popsgNameVectors(): Promise<NameVectors | null> {
  if (nameVectorCache && nameVectorCache.expires > Date.now()) return nameVectorCache.value;
  const value = (async () => {
    const { data, error } = await typedServiceClient().from("admin_config").select("value")
      .eq("key", "POPSG_NAME_VECTORS").maybeSingle();
    if (error || !data) return null;
    const stored = unwrapConfigValue<{ model?: unknown }>(data.value);
    return stored?.model === SIGLIP2_MODEL && validNameVectors(stored, SIGLIP2_DIM) ? stored : null;
  })().catch(() => null);
  nameVectorCache = { expires: Date.now() + VOCABULARY_TTL_MS, value };
  return value;
}

/** Per-isolate LRU of successful spelling document counts (#1430). */
const COUNT_DOCS_MAX = 512;
const COUNT_DOCS_TTL_MS = 5 * 60_000;
const countDocsCache = new Map<string, { count: number; expires: number }>();
export function resetCountDocsCacheForTests() {
  countDocsCache.clear();
}

function loadVocabularyData(): Promise<VocabularyData> {
  if (vocabularyCache && vocabularyCache.expires > Date.now()) return vocabularyCache.data;
  const data = (async () => {
    const words = new Map<string, number>();
    const context = createSpellingContext();
    for (const word of PRODUCT_WORDS) {
      words.set(word, 1_000_000);
      if (word.length >= 4) {
        context.standaloneWords.add(word);
        context.wordFrequency.set(word, 1);
      }
    }
    const fullNames = new Set<string>();
    for (const name of await spellingNames(AbortSignal.timeout(VOCABULARY_BUDGET_MS))) {
      // Canonical names have equal authority; core.character has no usage_count.
      addNameToVocabulary(words, name, 1_000_000, context);
      fullNames.add(normalizeName(name));
    }
    knownFullNames = fullNames;
    return { words, context };
  })();
  data.catch(() => {
    vocabularyCache = null;
  });
  vocabularyCache = { expires: Date.now() + VOCABULARY_TTL_MS, data };
  return data;
}

/** Licensor, property and character names plus product words, refreshed hourly. */
const spellingLookup: SpellingLookup = {
  vocabulary() {
    return loadVocabularyData().then((data) => data.words);
  },
  context() {
    return loadVocabularyData().then((data) => data.context);
  },
  async countDocs(word, signal) {
    // Successful counts only: an error, abort or timeout is never cached (#1430).
    const hit = countDocsCache.get(word);
    if (hit && hit.expires > Date.now()) {
      countDocsCache.delete(word);
      countDocsCache.set(word, hit);
      return hit.count;
    }
    // dam_search_keys carries the indexed copy of search_tsv (the documents copy lost its
    // index). A count, not a limit: with LIMIT the planner seq-scans for rare words (~20 s).
    // "estimated" is exact while the planner expects at most the API row limit (1000) and the
    // planner's figure above it; only "fewer than 3" matters, and an exact count of a common
    // word ("art": 100k documents) took 4 s and spent the whole spelling budget (#1037).
    const { count, error } = await typedServiceClient()
      .from("dam_search_keys")
      .select("entity_id", { count: "estimated", head: true })
      .textSearch("search_tsv", `'${word.replace(/'/g, "")}'`, { config: "simple" })
      .abortSignal(signal ?? AbortSignal.timeout(1000));
    if (error) throw new Error(error.message);
    const docs = Math.min(count ?? 0, RARE_WORD_DOCS);
    countDocsCache.delete(word);
    countDocsCache.set(word, { count: docs, expires: Date.now() + COUNT_DOCS_TTL_MS });
    while (countDocsCache.size > COUNT_DOCS_MAX) countDocsCache.delete(countDocsCache.keys().next().value!);
    return docs;
  },
};

async function authenticateCaller(req: Request) {
  // Shared helper: exact match on the deployed service key (sb_secret_), plus the
  // signature-verified legacy service_role JWT the Railway worker still sends.
  // Signed-in users never trigger a privileged probe call.
  const result = await authenticateUser(req, {
    parseMode: "strict",
    allowServiceRole: true,
    allowVerifiedLegacyServiceRole: true,
  });
  if (!result.ok) return null;
  if (result.via === "service_role") {
    return { userId: "system", serviceRole: true, isAdmin: () => Promise.resolve(true), client: typedServiceClient() };
  }
  const client = createClient<Database>(
    requiredEnv("SUPABASE_URL"),
    requiredEnv("SUPABASE_ANON_KEY"),
    { global: { headers: { Authorization: req.headers.get("Authorization")! } } },
  );
  // user_roles is read only by admin actions; search never waits on it (#1430).
  const userId = result.userId;
  let admin: Promise<boolean> | null = null;
  const isAdmin = () =>
    admin ??= Promise.resolve(typedServiceClient().from("user_roles").select("role").eq("user_id", userId))
      .then(({ data: roles }) => rolesGrantAdmin(roles));
  return { userId, serviceRole: false, isAdmin, client };
}

/**
 * Embed typed query words with SigLIP2 text tower via apps/text-embed.
 * Batch the query and its variants so each model processes all texts together.
 * Falls back to the single-text endpoint while the old service image runs.
 * One immediate retry: a single slow embed must not silently downgrade a
 * search to keyword-only (that downgrade is itself a result-set change users
 * see between refreshes). Deterministic results are cached per isolate.
 */
/**
 * popdam3#1037 Step 6: SEARCH_TEXT_LEG_MODE ("off" | "on", default off) and the stored text-vector
 * model stamp. Returns null when the config cannot be read (the caller answers 503), and when the
 * mode is on without a model stamp.
 */
export function textLegSettings(
  result: { data?: { key: string; value: unknown }[] | null; error?: unknown },
): { on: boolean; model: string | null; minScore: number; margin: number } | null {
  if (result.error) {
    logger.error("SEARCH_TEXT_LEG_MODE read failed; failing closed", { error: result.error });
    return null;
  }
  const rows = Array.isArray(result.data) ? result.data : [];
  const read = (key: string) => {
    const value = unwrapConfigValue(rows.find((row) => row.key === key)?.value);
    return typeof value === "string" ? value.trim() : null;
  };
  const on = read(SEARCH_TEXT_LEG_MODE_KEY)?.toLowerCase() === "on";
  const model = read(SEARCH_TEXT_EMBEDDING_MODEL_KEY) || null;
  if (on && !model) {
    logger.error("SEARCH_TEXT_LEG_MODE is on but SEARCH_TEXT_EMBEDDING_MODEL is unset");
    return null;
  }
  const unit = (key: string, fallback: number) => {
    const raw = unwrapConfigValue(rows.find((row) => row.key === key)?.value);
    const value = typeof raw === "number" || (typeof raw === "string" && raw.trim()) ? Number(raw) : NaN;
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
  };
  return { on, model, minScore: unit(SEARCH_TEXT_MIN_SCORE_KEY, TEXT_MIN_SCORE), margin: unit(SEARCH_TEXT_SCORE_MARGIN_KEY, TEXT_SCORE_MARGIN) };
}

const newQueryEmbedder = () =>
  createQueryEmbedder({
    async embedBatch(texts) {
      const attempt = async (): Promise<BatchEmbedOutcome> => {
        const base = Deno.env.get("TEXT_EMBED_URL");
        if (!base) {
          logger.error("Text embed URL is not configured; semantic leg skipped");
          return { status: "failed" };
        }
        const key = Deno.env.get("TEXT_EMBED_KEY") ?? "";
        try {
          const res = await fetch(new URL("/embed-text-batch", base), {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(key ? { "X-Embed-Key": key } : {}),
            },
            body: JSON.stringify({ texts: texts.map((text) => text.slice(0, 8000)) }),
            signal: AbortSignal.timeout(4000),
          });
          if (res.status === 404 || res.status === 405) return { status: "absent" };
          if (!res.ok) {
            logger.error("Text embed batch failed", { http_status: res.status });
            return { status: "failed" };
          }
          const payload = await res.json() as {
            ok?: boolean;
            dim?: number;
            model?: string;
            vectors?: number[][];
            text_model?: string;
            text_vectors?: number[][];
            text_error?: unknown;
            took_ms?: unknown;
          };
          if (
            !payload.ok || !Array.isArray(payload.vectors) || payload.vectors.length !== texts.length ||
            payload.vectors.some((v) => !Array.isArray(v) || v.length !== SIGLIP2_DIM)
          ) {
            logger.error("Text embed batch returned bad vectors", { count: payload.vectors?.length ?? 0, text_count: texts.length });
            return { status: "failed" };
          }
          if (payload.model && payload.model !== SIGLIP2_MODEL) {
            queryEmbedder = newQueryEmbedder();
            logger.error("Text embed model mismatch", { model: payload.model });
            return { status: "failed" };
          }
          // popdam3#1037 Step 6: text-meaning vectors ride the same call. A malformed set is
          // dropped (not the picture vectors); the text leg then fails the search when required.
          const textOk = Array.isArray(payload.text_vectors) && payload.text_vectors.length === texts.length &&
            payload.text_vectors.every((v) => Array.isArray(v) && v.length === TEXT_MEANING_DIM) &&
            typeof payload.text_model === "string" && payload.text_model.length > 0;
          if (payload.text_vectors !== undefined && !textOk) {
            logger.error("Text embed batch returned bad text vectors", { count: payload.text_vectors?.length ?? 0 });
          }
          // Why the text vectors are absent: only the service's known values are logged; anything else is "unknown".
          const textMissing: TextMissing | null = textOk ? null : {
            reason: payload.text_error === "timeout" ? "timeout" : payload.text_error === "failed" ? "failed" : "unknown",
            tookMs: typeof payload.took_ms === "number" && Number.isFinite(payload.took_ms) ? payload.took_ms : null,
          };
          return {
            status: "ok",
            vectors: payload.vectors,
            ...(textOk ? { textVectors: payload.text_vectors, textModel: payload.text_model } : {}),
            ...(textMissing ? { textMissing } : {}),
          };
        } catch (e) {
          logger.error("Text embed batch call failed", { error: e });
          return { status: "failed" };
        }
      };
      const first = await attempt();
      if (first.status !== "failed") return first;
      return attempt();
    },
    async embedOne(input) {
      const attempt = async (): Promise<number[] | null> => {
        const base = Deno.env.get("TEXT_EMBED_URL");
        if (!base) {
          logger.error("Text embed URL is not configured; semantic leg skipped");
          return null;
        }
        const key = Deno.env.get("TEXT_EMBED_KEY") ?? "";
        try {
          const res = await fetch(new URL("/embed-text", base), {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(key ? { "X-Embed-Key": key } : {}),
            },
            body: JSON.stringify({ text: input.slice(0, 8000) }),
            signal: AbortSignal.timeout(4000),
          });
          if (!res.ok) {
            logger.error("Text embed failed", { http_status: res.status });
            return null;
          }
          const payload = await res.json() as {
            ok?: boolean;
            dim?: number;
            model?: string;
            vector?: number[];
          };
          if (!payload.ok || !Array.isArray(payload.vector) || payload.vector.length !== SIGLIP2_DIM) {
            logger.error("Text embed returned bad vector", { dim: payload.vector?.length ?? 0 });
            return null;
          }
          if (payload.model && payload.model !== SIGLIP2_MODEL) {
            queryEmbedder = newQueryEmbedder();
            logger.error("Text embed model mismatch", { model: payload.model });
            return null;
          }
          return payload.vector;
        } catch (e) {
          logger.error("Text embed call failed", { error: e });
          return null;
        }
      };
      const first = await attempt();
      if (first) return first;
      return attempt();
    },
  });

let queryEmbedder = newQueryEmbedder();
const embedQueryText = (input: string) => queryEmbedder.embed(input);

/**
 * Per-step search timings (#804), returned as a Server-Timing header and one
 * log line. Measurement only: nothing here changes what a search returns.
 */
function stepTimer() {
  const started = performance.now();
  const steps: Record<string, number> = {};
  let variantsCount: number | undefined;
  function log(status: number) {
    steps.total = performance.now() - started;
    logger.info("search timing", { event: "dam_search_timing", status, steps, variants_count: variantsCount });
  }
  return {
    setVariantsCount(count: number) {
      variantsCount = count;
    },
    add(name: string, ms: number) {
      steps[name] = Math.max(steps[name] ?? 0, ms);
    },
    async time<T>(name: string, work: PromiseLike<T> | (() => PromiseLike<T>)): Promise<T> {
      const t = performance.now();
      try {
        return await (typeof work === "function" ? work() : work);
      } finally {
        this.add(name, performance.now() - t);
      }
    },
    async finish(work: Promise<Response>): Promise<Response> {
      let response: Response;
      try {
        response = await work;
      } catch (error) {
        log(500);
        throw error;
      }
      log(response.status);
      const header = Object.entries(steps).map(([name, ms]) => `${name};dur=${ms.toFixed(1)}`).join(", ");
      const headers = new Headers(response.headers);
      headers.set("Server-Timing", header);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    },
  };
}

/** Most failed documents one admin click may requeue. */
const EMBEDDING_RESET_LIMIT = 1000;

async function handleRequest(req: Request, requestSignal: AbortSignal): Promise<Response> {
  if (req.method !== "POST") return err("Method not allowed", 405);

  const timer = stepTimer();
  const auth = await timer.time("auth", authenticateCaller(req));
  if (!auth) return err("Unauthorized", 401);

  const body = await readJsonObject(req, { allowEmpty: true }) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "search";
  setRequestAction(action);

  if (action === "search-modes") {
    if (auth.serviceRole) return err("A user session is required", 403);
    try {
      const dam = await loadDamSearchMode(
        auth.client,
        () => typedServiceClient().from("admin_config").select("value").eq("key", "SEARCH_MODE").maybeSingle(),
      );
      return json({ ok: true, modes: { dam } });
    } catch (error) {
      return err("Search mode unavailable", searchAccessStatus(error) ?? 503);
    }
  }

  if (action === "popsg-query-embedding") {
    // PopSG users need not have DAM access, so this stays apart from search-modes.
    // search_style_guide_library_v2 enforces its own access; this only reads
    // the two search switches and embeds the words the caller typed.
    if (auth.serviceRole) return err("A user session is required", 403);
    const { data, error } = await typedServiceClient().from("admin_config").select("key, value")
      .in("key", ["POPSG_SEARCH_MODE", "POPSG_SEARCH_MIN_SEMANTIC_SCORE"]);
    if (error) return err("Search mode unavailable", 503);
    const stored = (key: string) => data?.find((row) => row.key === key)?.value;
    const mode = unwrapConfigValue(stored("POPSG_SEARCH_MODE")) === "hybrid" ? "hybrid" : "keyword";
    const query = typeof body.query === "string" ? body.query.trim() : "";
    let semantic;
    try {
      semantic = await getPopSGQueryEmbedding(
        mode,
        query,
        async (pattern) => await typedServiceClient().from("style_groups").select("id").ilike("sku", pattern).limit(1),
        embedQueryText,
        // Same punctuation cleanup as the page's keyword terms (expandFallbackTerms): a word
        // still carrying a comma or bracket counts as known and would never be corrected.
        (text) => checkSpelling(text.replace(/[(),]/g, " "), spellingLookup),
      );
    } catch {
      return err("Search unavailable. Please try again.", 503);
    }
    // Optional help: a missing or stale name list only skips the expansion.
    // An exact known name ("captain america") already searches well; widening it to
    // its property (Avengers) only floods the top. Only inexact words get the help.
    const [vocabulary, spellingContext] = await Promise.all([
      spellingLookup.vocabulary().catch(() => null),
      spellingLookup.context?.().catch(() => undefined) ?? Promise.resolve(undefined),
    ]);
    let expansion: string | null = null;
    if (semantic.embedding && !knownFullNames.has(normalizeName(query))) {
      try {
        expansion = nameExpansion(semantic.embedding, await popsgNameVectors());
      } catch {
        // Continue the search without the optional name match.
      }
    }
    // Kind "name" is listed after the all-word matches (#887); the other kinds
    // are used by the page only when the words as typed find nothing.
    const fallback = mode === "hybrid" && !semantic.skipped && !expansion
      ? zeroResultFallback(query, knownFullNames, vocabulary, PRODUCT_WORD_SET, spellingContext)
      : null;
    return json({
      ok: true,
      mode,
      // The vector stays here: PopSG searches by names only (see getPopSGQueryEmbedding).
      embedding: null,
      skipped: semantic.skipped ?? (mode === "hybrid" && semantic.embedding ? "names_only" : null),
      expansion,
      fallback: fallback?.fallback ?? null,
      fallback_kind: fallback?.kind ?? null,
      corrected: semantic.corrected ?? null,
      min_semantic_score: parseSemanticFloor(stored("POPSG_SEARCH_MIN_SEMANTIC_SCORE")),
    });
  }

  if (action === "embed-batch") {
    return err("embed-batch was retired; document picture vectors come from the GPU image pipeline", 410);
  }

  if (action === "embed-leased") {
    // Document embeddings are picture vectors from thumbnails (SigLIP2 image
    // tower on the GPU runner), not text vectors of search_text. Writing text
    // vectors here would mix modalities and break ranking.
    return err(
      "embed-leased was retired for picture vectors; run the SigLIP2 GPU image re-embed instead",
      410,
    );
  }

  if (action === "embedding-status") {
    if (!(await auth.isAdmin())) return err("Admin authorization required", 403);
    const db = typedServiceClient();
    const { data, error } = await db.rpc("get_dam_search_embedding_status");
    if (error) throw error;
    return json({ ok: true, status: data });
  }

  if (action === "embedding-health") {
    if (!(await auth.isAdmin())) return err("Admin authorization required", 403);
    const { data, error } = await typedServiceClient().rpc("get_search_embedding_health");
    if (error) {
      logger.error("Search embedding health failed", { error });
      return err("Search health unavailable", 503);
    }
    return json({ ok: true, health: data });
  }

  if (action === "reset-embedding-errors") {
    if (!(await auth.isAdmin())) return err("Admin authorization required", 403);
    // The database function resets every unembedded document when given no ids, leased and
    // picture-less ones included, so name a bounded set of failed, idle ones that can succeed (#760).
    const documentType = typeof body.document_type === "string" ? body.document_type : null;
    const db = typedServiceClient();
    let failedDocuments = db.from("dam_search_documents").select("entity_id")
      .is("embedding", null).not("embedding_error", "is", null).not("metadata->>thumbnail_url", "is", null)
      .or(`embedding_lease_expires_at.is.null,embedding_lease_expires_at.lte.${new Date().toISOString()}`);
    if (documentType) failedDocuments = failedDocuments.eq("document_type", documentType);
    const failed = await failedDocuments.limit(EMBEDDING_RESET_LIMIT);
    if (failed.error) throw failed.error;
    const ids = (failed.data ?? []).map((row: { entity_id: string }) => row.entity_id);
    if (!ids.length) return json({ ok: true, reset: 0, limit: EMBEDDING_RESET_LIMIT });
    const { data, error } = await db.rpc("reset_dam_search_embedding_errors", { p_document_type: orNull(documentType), p_entity_ids: ids });
    if (error) throw error;
    return json({ ok: true, reset: data, limit: EMBEDDING_RESET_LIMIT });
  }

  if (action === "search") {
    return timer.finish(
      (async () => {
        const query = typeof body.query === "string" ? body.query.trim() : "";
        if (!query) return err("Missing query", 400);
        const limit = Math.min(200, Math.max(1, Math.trunc(Number(body.limit) || 50)));
        const offset = Math.min(10_000, Math.max(0, Math.trunc(Number(body.offset) || 0)));
        const minRank = Number.isFinite(Number(body.min_rank)) ? Math.min(1, Math.max(0, Number(body.min_rank))) : 0;
        const documentTypes = Array.isArray(body.document_types)
          ? body.document_types.filter((v): v is "asset" | "style_group" => v === "asset" || v === "style_group")
          : null;
        if (Array.isArray(body.document_types) && documentTypes?.length !== body.document_types.length) {
          return err("Invalid document_types", 400);
        }
        const filters = body.filters === undefined || body.filters === null ? {} : body.filters;
        // #1430: facets cost real time and the Filter Sidebar is usually closed. Only an
        // explicit boolean false skips them; anything else keeps today's behavior.
        const includeFacets = body.include_facets !== false;
        if (typeof filters !== "object" || Array.isArray(filters)) {
          return err("Invalid filters", 400);
        }
        try {
          await requireDamAccess(auth.client);
        } catch (error) {
          return err("Search unavailable", searchAccessStatus(error) ?? 503);
        }
        // Start the spelling-vocabulary load now so it overlaps the catalog checks
        // and embed instead of serializing inside this search's spelling step. On a
        // cold isolate that load is 0.5-1.3 s of the first search's wall time (#1196).
        // The load is per-isolate cached; a failure only costs this search's spelling.
        void spellingLookup.vocabulary().catch(() => {});
        // Confirm product codes with the catalog before preparing a meaning search.
        const productCodeSearch = await timer.time("product_code", () =>
          isProductCodeSearch(
            query,
            async (pattern) => await typedServiceClient().from("style_groups").select("id").ilike("sku", pattern).limit(1),
          ));
        let unknownCatalogFormat = false;
        try {
          if (!productCodeSearch) {
            unknownCatalogFormat = await timer.time("catalog_format", () =>
              hasCatalogCodeFormat(
                query,
                (format, signal) => typedServiceClient().rpc("dam_catalog_code_format_exists", { p_format: format }).abortSignal(signal),
                requestSignal,
              ));
          }
        } catch {
          return err("Search unavailable", 503);
        }
        // Owner 2026-11-11 (reverses Nov 3): a complete code in a catalog format that is not in the
        // catalog is an item number that does not exist. Its picture leg returned 450 unrelated
        // groups for SQX26DYMM02 ("NOTHING like the item # i typed in"); match it by words only,
        // which finds nothing and says so.
        const codeSearch = productCodeSearch || unknownCatalogFormat;
        // Both known codes and unknown codes in a supported format use the keyword
        // search with the same filters and totals. Spelling and vector settings cannot
        // change their result, and can delay or fail an otherwise usable search.
        // One admin_config read serves the text-leg settings (fail closed) and the semantic
        // floor (fail open) (#1430).
        const searchConfig = codeSearch ? null : timer.time(
          "search_config",
          Promise.resolve(
            typedServiceClient().from("admin_config").select("key, value")
              .in("key", [
                SEARCH_TEXT_LEG_MODE_KEY,
                SEARCH_TEXT_EMBEDDING_MODEL_KEY,
                SEARCH_TEXT_MIN_SCORE_KEY,
                SEARCH_TEXT_SCORE_MARGIN_KEY,
                SEARCH_MIN_SEMANTIC_SCORE_KEY,
              ]),
          ).then((result) => result, (error: unknown) => ({ data: null, error })),
        );
        // Only after both code gates say "not a code": embed the typed query's semantic texts
        // while spelling runs (#1430). Its outcome is discarded when spelling says the query is
        // not meaningful; a rejection is swallowed there and never surfaces unhandled.
        const initialSemanticTexts = codeSearch
          ? []
          : [...new Set(expandProductQueries(query).filter(({ semantic }) => semantic).map(({ query: variant }) => variant))];
        const speculativeConfig = searchConfig ? searchConfig.then((result) => textLegSettings(result)) : null;
        const speculativeEmbed: Promise<EmbedWithText | null> | null = initialSemanticTexts.length && speculativeConfig
          ? speculativeConfig.then((settings) =>
            !settings
              ? null
              : settings.on
              ? queryEmbedder.embedAllWithText(initialSemanticTexts, settings.model)
              : queryEmbedder.embedAll(initialSemanticTexts).then((vectors) => ({ vectors, textVectors: new Map() }))
          )
          : null;
        speculativeEmbed?.catch(() => null);
        const spelling = codeSearch ? { corrected: null, meaningful: true } : await timer.time("spelling", () => checkSpelling(query, spellingLookup));
        const usePictures = !codeSearch && spelling.meaningful;
        // Product-type phrases ("floor covering") also run as catalog nouns
        // ("mat", "rug") so compound queries do not drop real mats.
        // Keyword-only variants skip the picture leg (no embedding).
        const expanded = [...expandProductQueries(query), ...(spelling.corrected ? expandProductQueries(spelling.corrected) : [])]
          .filter((variant, index, all) => all.findIndex((other) => other.query === variant.query) === index);
        // Send all picture variants in one batch to avoid extra model calls.
        const semanticTexts = usePictures ? [...new Set(expanded.filter(({ semantic }) => semantic).map(({ query: variant }) => variant))] : [];
        const configResult = searchConfig ? await searchConfig : null;
        const textLeg = configResult ? textLegSettings(configResult) : { on: false, model: null, minScore: TEXT_MIN_SCORE, margin: TEXT_SCORE_MARGIN };
        if (!textLeg) return err("Search unavailable", 503);
        // Text leg on: the text-meaning vectors ride the SAME batched call (#804: one latency draw).
        // The speculative call already embedded the typed variants; these calls hit the
        // per-isolate cache (or coalesce with it in flight) and send only corrected texts.
        const embedCall = async (): Promise<EmbedWithText | null> => {
          if (!semanticTexts.length) return null;
          const speculative = speculativeEmbed ? await speculativeEmbed.catch(() => null) : null;
          // A failed typed variant fails the search either way (D4); do not pay a second embed for it.
          if (speculative && initialSemanticTexts.some((text) => !speculative.vectors.get(text))) return speculative;
          if (speculative && semanticTexts.every((text) => initialSemanticTexts.includes(text))) return speculative;
          if (textLeg.on) return queryEmbedder.embedAllWithText(semanticTexts, textLeg.model);
          return queryEmbedder.embedAll(semanticTexts).then((vectors) => ({ vectors, textVectors: new Map() }));
        };
        const [embedded, licensors, namedScope] = await timer.time(
          "prepare",
          Promise.all([
            timer.time("embed", embedCall()),
            usePictures ? timer.time("licensors", licensorNames()) : Promise.resolve([]),
            codeSearch ? Promise.resolve({}) : timer.time("names", () => loadNamedScope([query, spelling.corrected], requestSignal)),
          ]),
        );
        // A search that names a licensor keeps a picture-only match only when it belongs to that
        // licensor: pictures match the product's look, not whose artwork it is (#892).
        const semanticLicensorIds = namedLicensorIds([query, spelling.corrected], licensors);
        // Owner D1 (#1037): a search that names a character shows only products that contain it,
        // from every leg; one that names a property scopes picture-only matches to it.
        if (!namedScope) {
          logger.error("DAM named search scope unavailable");
          return err("Search unavailable", 503);
        }
        const embeddings = embedded?.vectors ?? null;
        const embedding = embeddings?.get(expanded[0].query) ?? null;
        // Server-side only: callers cannot override the admin-configured floor. A missing floor
        // key fails open (no floor); a failed config read already failed closed above.
        const floorRow = configResult?.data?.find((row) => row.key === SEARCH_MIN_SEMANTIC_SCORE_KEY);
        const minSemanticScore = floorRow ? parseSemanticFloor(floorRow.value) : null;
        if (usePictures && !embedding) {
          return err("Search unavailable", 503);
        }

        // The caller-scoped client is required here: the RPC enforces DAM access
        // from auth.uid(), which a service-role client would bypass.
        // A required embedding failure must remain unavailable, never a partial keyword answer.
        const queryVariants = expanded.map((v) => v.query);
        const variantEmbeddings = new Map<string, number[] | null>();
        for (const { query: variant, semantic } of expanded) {
          variantEmbeddings.set(variant, !semantic || !usePictures ? null : (embeddings?.get(variant) ?? null));
        }

        if (expanded.some(({ query: variant, semantic }) => semantic && usePictures && !variantEmbeddings.get(variant))) {
          return err("Search unavailable", 503);
        }
        // Text leg (#1037 Step 6): every variant with a picture vector also needs a text vector
        // from the configured model; a missing vector or another model's stamp fails the search
        // (D4: error and Retry, never fewer results; never compare vectors from different models).
        const variantTextEmbeddings = new Map<string, number[] | null>();
        if (textLeg.on) {
          for (const [variant, picture] of variantEmbeddings) {
            if (!picture) {
              variantTextEmbeddings.set(variant, null);
              continue;
            }
            const meaning = embedded?.textVectors.get(variant) ?? null;
            if (!meaning) {
              const missing = embedded?.textMissing;
              logger.error("Text-meaning vector missing for a required variant; failing the search", {
                reason: missing?.reason ?? "unknown",
                took_ms: missing?.tookMs ?? "unknown",
              });
              return err("Search unavailable", 503);
            }
            if (meaning.model !== textLeg.model) {
              logger.error("Text-meaning model mismatch", { service_model: meaning.model, stored_model: textLeg.model });
              return err("Search unavailable", 503);
            }
            variantTextEmbeddings.set(variant, meaning.vector);
          }
        }

        // One immediate retry per RPC call: statement timeouts under load are
        // transient. After the retry, ANY failed variant fails the whole search —
        // merging only the variants that happened to survive produced silently
        // different result sets between refreshes ("13 groups" vs "140+").
        const callSearch = async (variant: string) => {
          const variantEmbedding = variantEmbeddings.get(variant) ?? null;
          // Keep only picture matches near this query's best one (relative floor). The database
          // computes that anchor inside the same call over the same scope (#1430 Step 6), so the
          // raw admin floor goes in; an anchor that cannot be computed fails the call (D4).
          const invoke = () =>
            auth.client.rpc("search_dam_documents", {
              p_query: variant,
              p_filters: asJson(withNamedScope(
                withSemanticLicensorScope(filters as Record<string, unknown>, semanticLicensorIds, variantEmbedding !== null),
                namedScope,
                variantEmbedding !== null,
              )),
              p_limit: limit,
              p_offset: offset,
              p_document_types: orNull(documentTypes),
              p_query_embedding: asVector(variantEmbedding),
              p_min_rank: minRank,
              p_min_semantic_score: orNull(minSemanticScore),
              p_compute_anchor: variantEmbedding !== null,
              p_include_facets: includeFacets,
              ...(variantTextEmbeddings.get(variant)
                ? {
                  p_query_text_embedding: asVector(variantTextEmbeddings.get(variant) ?? null),
                  p_min_text_score: textLeg.minScore,
                  p_text_score_margin: textLeg.margin,
                }
                : {}),
            });
          let { data, error } = await timer.time("search_rpc", invoke);
          if (error) {
            logger.error("search_dam_documents variant failed; retrying once", { error });
            ({ data, error } = await timer.time("search_rpc_retry", invoke));
          }
          return { data, error };
        };

        // Several product-phrase variants: ONE database call returns their exact union, paged and
        // counted there (#1430 Step 7); a page-level merge here could only report a lower bound.
        const callMulti = async () => {
          const usesPictures = (variant: string) => variantEmbeddings.get(variant) != null;
          const invoke = () =>
            auth.client.rpc("search_dam_documents_multi", {
              p_variants: asJson(queryVariants.map((variant) => ({
                query: variant,
                filters: withNamedScope(
                  withSemanticLicensorScope(filters as Record<string, unknown>, semanticLicensorIds, usesPictures(variant)),
                  namedScope,
                  usesPictures(variant),
                ),
                query_embedding: variantEmbeddings.get(variant) ?? null,
                query_text_embedding: variantTextEmbeddings.get(variant) ?? null,
                compute_anchor: usesPictures(variant),
              }))),
              p_limit: limit,
              p_offset: offset,
              p_document_types: orNull(documentTypes),
              p_min_rank: minRank,
              p_min_semantic_score: orNull(minSemanticScore),
              p_include_facets: includeFacets,
              ...(textLeg.on ? { p_min_text_score: textLeg.minScore, p_text_score_margin: textLeg.margin } : {}),
            });
          let { data, error } = await timer.time("search_rpc", invoke);
          if (error) {
            logger.error("search_dam_documents_multi failed; retrying once", { error });
            ({ data, error } = await timer.time("search_rpc_retry", invoke));
          }
          return { data, error };
        };
        timer.setVariantsCount(queryVariants.length);
        const variantResults = await timer.time(
          "rpc_phase",
          queryVariants.length > 1
            ? callMulti().then((result) => [{ variant: queryVariants.join(" | "), result }])
            : Promise.all(queryVariants.map(async (variant) => ({ variant, result: await callSearch(variant) }))),
        );
        const shapeStarted = performance.now();
        const failed = variantResults.find(({ result }) => result.error);
        if (failed) {
          // Fail loud: a partial merge is a wrong answer, not a degraded one.
          return err("Search unavailable", searchAccessStatus(failed.result.error) ?? 503);
        }

        const pages: SearchPage[] = variantResults.map(({ result }) => {
          const rows = Array.isArray(result.data) ? (result.data as Record<string, unknown>[]) : [];
          const results: SearchHit[] = rows
            .filter((row) => typeof row.entity_id === "string" && row.entity_id)
            .map((row) => ({
              document_type: String(row.document_type ?? ""),
              entity_id: String(row.entity_id),
              asset_id: (row.asset_id as string | null) ?? null,
              style_group_id: (row.style_group_id as string | null) ?? null,
              keyword_rank: (row.keyword_rank as number | null) ?? null,
              semantic_rank: (row.semantic_rank as number | null) ?? null,
              rank: Number(row.rank ?? 0),
            }));
          const first = rows.find((row) => row.total_count !== undefined && row.total_count !== null) ?? rows[0] ?? null;
          return {
            results,
            total_count: typeof first?.total_count === "number" ? first.total_count : 0,
            has_more: first?.has_more === true,
            facets: first?.facets && typeof first.facets === "object" ? (first.facets as Record<string, unknown>) : {},
            total_group_files: typeof first?.total_group_files === "number" ? first.total_group_files : null,
          } satisfies SearchPage;
        });
        const merged = mergeSearchPages(pages);
        timer.add("shape", performance.now() - shapeStarted);
        return json({
          ok: true,
          results: merged.results,
          total_count: merged.total_count,
          has_more: merged.has_more,
          facets: merged.facets,
          facets_included: includeFacets,
          total_group_files: merged.total_group_files ?? null,
          semantic: embedding ? "siglip2" : "skipped",
          corrected_query: spelling.corrected,
        });
      })(),
    );
  }

  // PopSG runs its own library search but shares this spelling help.
  if (action === "spelling") {
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query) return err("Missing query", 400);
    return json({ ok: true, ...(await checkSpelling(query, spellingLookup)) });
  }

  return err(`Unknown action: ${action}`, 404);
}

corsServe((req) => withSearchLookupBudget(req, (signal) => handleRequest(req, signal)));

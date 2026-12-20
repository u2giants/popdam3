/**
 * Character pre-fill: suggests which characters a new licensed style shows, so
 * DesignFlow can offer them before the style goes to the licensor
 * (popcre/designflow-frontend#836).
 *
 * The model, prompt and cut-offs come from the 2026-12-18 bake-off
 * (docs/bake-offs/2026-12-18-all-licensor-character-picker.md) and its
 * 2026-12-20 re-test on wider lists: one yes/no question per candidate, a
 * character is picked at 0.86 and up, and any score from 0.50 up to 0.95 sends
 * the style to a person. Change them only with a new bake-off.
 *
 * Only main characters matter (owner ruling 2026-12-20: "missing ancillary
 * characters that are hard to see is fine").
 *
 * A suggestion is never final. public.save_character_suggestion refuses to touch
 * a style a person has confirmed. Turn on with
 * admin_config.CHARACTER_PREFILL = {"enabled": true, "since": "2026-12-01"}.
 */
import { db } from "../supabase.js";
import { logger } from "../logger.js";
import { getOpenRouterApiKey } from "../openrouter-key.js";
import { decideYesNo } from "../decisions.js";
import { displayCharacterName, NOT_A_CHARACTER } from "./tag-finish.js";

export const CHARACTER_PREFILL_TASK_KEY = "character_prefill";
export const DEFAULT_CHARACTER_PREFILL_MODEL = "google/gemini-decision-2";
export const PICK_AT = 0.86;
export const UNSURE_FROM = 0.5;
export const UNSURE_BELOW = 0.95;
const CHECK_MS = 5 * 60 * 1000;
const STYLES_PER_CHECK = 20;
const CONCURRENCY = 4;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

const SHOWN_RULE =
  "Mark a character only when it is drawn, photographed or sculpted in the artwork: figure, face, mask, costume, silhouette or signature body part. " +
  "A name in text, a team, a logo, an emblem or a prop alone does not count. Judge the main characters, the ones anyone would notice at a glance. A tiny, faded or hidden character in the background does not count.";

export interface Candidate {
  role: "property_label" | "fallback" | "character" | "alternate" | "logo";
  prompt_name: string | null;
  source: string;
  licensor_site: string | null;
  site_property_id: string | null;
  site_property_name: string | null;
  site_character_id: string | null;
  site_character_name: string;
}

export interface QueuedStyle {
  sku: string;
  property_id: string;
  licensor_code: string;
  property_name: string;
  description: string;
  image_url: string;
  input_hash: string;
  candidates: Candidate[];
}

export interface CharacterPick {
  name: string;
  role: string;
  sitePropertyId: string | null;
  sitePropertyName: string | null;
  siteCharacterId: string | null;
  siteCharacterName: string;
  score: number | null;
}

export interface Suggestion {
  status: "suggested" | "needs_review" | "no_list";
  picks: CharacterPick[];
  scores: Record<string, number>;
  review_reason: string | null;
  candidate_source: string | null;
  candidate_count: number;
}

/** "Gandalf As Portrayed By Ian McKellen" is the actor's likeness of Gandalf, listed beside him. */
const ACTOR_LIKENESS = /\s+as portrayed by\s.*$/i;

/** One character under names no spelling rule can join. Each row is one character. */
const SAME_CHARACTER = new Map([
  ["spider-man (peter parker)", "spider-man", "spiderman", "spiders man", "peter parker",
    "symbiote spider-man (black costume)", "symbiote spider-man", "black costume spider-man"],
  ["miles morales (spider-man)", "miles morales", "ultimate spider-man morales"],
  ["ghost-spider (spider-gwen)", "ghost-spider", "spider-gwen", "gwen stacy"],
  ["spider-woman", "spider woman"],
  ["iron man", "tony stark", "hulkbuster", "hulkbuster armor iron man"],
  ["captain america", "steve rogers"],
  ["captain america (sam wilson)", "sam wilson"],
  ["captain marvel", "carol danvers"],
  ["hulk", "bruce banner"],
  ["black panther", "t'challa"],
  ["black widow", "natasha romanoff"],
  ["winter soldier (bucky barnes)", "winter soldier", "bucky barnes"],
  ["ant-man", "hank pym"],
  ["dr. strange", "doctor strange"],
  ["dr. doom", "doctor doom", "victor von doom"],
  ["doctor octopus", "otto octavius"],
  ["green goblin", "norman osborn"],
  ["daredevil", "matt murdock"],
  ["venom", "eddie brock", "the symbiote"],
  ["deadpool", "wade wilson", "wade wilson unmasked"],
  ["jean grey / phoenix", "jean grey", "phoenix", "dark phoenix"],
  ["professor x", "charles xavier"],
  ["wolverine", "logan", "patch"],
  ["kitty pryde", "shadowcat"],
  ["magik", "ilyana rasputin"],
  ["lizard", "curt conners"],
  ["ms. marvel (kamala khan)", "ms. marvel", "kamala khan"],
  ["spinneret (mary jane watson)", "mary jane watson"],
  ["human torch (johnny storm)", "human torch", "johnny storm"],
  ["invisible woman (sue storm)", "invisible woman", "sue storm"],
  ["mister fantastic", "mr. fantastic", "reed richards"],
  ["the thing", "thing", "ben grimm"],
  ["scarlet spider", "ben reilly", "scarlet spider ben reilly"],
].flatMap((names) => names.map((name) => [name, names[0]] as [string, string])));

const identity = (name: string) => SAME_CHARACTER.get(name.toLowerCase()) ?? name.toLowerCase();

/** Scraped from the licensor's portal beside a licensing list that does not name it. */
const isPortalOnly = (c: Candidate) => c.source === "licensor_portal" && c.role === "character";

// The queue copies the raw portal name into prompt_name when there is no curated prompt.
const rawPortalName = (c: Candidate) => isPortalOnly(c) && (!c.prompt_name || c.prompt_name === c.site_character_name);

/** "Watson, Mary Jane ( Spider-Man )" is asked as "Mary Jane Watson". */
export function pictureName(candidate: Candidate): string {
  if (candidate.prompt_name && !rawPortalName(candidate)) return candidate.prompt_name.trim();
  if (!isPortalOnly(candidate)) return displayCharacterName(candidate.site_character_name).trim();
  return candidate.site_character_name.replace(/[`\u2019\uFFFD]/g, "'")
    .replace(/\s+aka\s.*$/i, "").replace(/\s+\(\s.*$/, "").replace(/^.*\S - (?=\S)/, "").replace(/\s+(alone|with others)$/i, "")
    .replace(/^([^,()]+), ([^,()]+?)( \(.*)?$/, "$2 $1$3").trim();
}

/** What is left of "Hulk (Venomized)", "Iron Man 2020" or "Steel Spider-Man" without the costume. */
const COSTUME = [/\s*\([^()]*\)$/, /\s+\d{4}$/, /^Steel\s+/i];

/**
 * Characters to ask about, one per character. A portal lists one character under
 * several names and costumes; the licensing team's entry wins, then past forms.
 */
export function askableCharacters(candidates: Candidate[]): Map<string, Candidate> {
  const byKey = new Map<string, Candidate>();
  const rank = (c: Candidate) => (c.source === "licensing_team" ? 0 : c.source === "past_submission" ? 1 : 2);
  // Recognizing a character does not confirm an actor's likeness.
  const characters = candidates.filter((c) => c.role === "character" && !ACTOR_LIKENESS.test(c.site_character_name))
    .sort((a, b) => rank(a) - rank(b));
  const listed = new Set(characters.map((c) => identity(pictureName(c))));
  for (const candidate of characters) {
    const name = pictureName(candidate);
    const key = identity(name);
    if (!name || byKey.has(key)) continue;
    if (rawPortalName(candidate) && !SAME_CHARACTER.has(name.toLowerCase()) &&
      (name.includes(" & ") || COSTUME.some((part) => part.test(name) && listed.has(identity(name.replace(part, "")))))) continue;
    byKey.set(key, { ...candidate, prompt_name: name });
  }
  return new Map([...byKey.values()].map((c) => [c.prompt_name as string, c]));
}

function toPick(candidate: Candidate, score: number | null): CharacterPick {
  return {
    name: candidate.prompt_name ?? candidate.site_character_name,
    role: candidate.role,
    sitePropertyId: candidate.site_property_id,
    sitePropertyName: candidate.site_property_name,
    siteCharacterId: candidate.site_character_id,
    siteCharacterName: candidate.site_character_name,
    score,
  };
}

/** Turns the model's scores into a suggestion; every doubt goes to a person. */
export function buildSuggestion(candidates: Candidate[], scores: Record<string, number>, licensorCode?: string): Suggestion {
  const labels = candidates.filter((c) => c.role === "property_label").map((c) => toPick(c, null));
  const askable = askableCharacters(candidates);
  const base = {
    scores,
    candidate_source: candidates.find((c) => c.role === "character")?.source ?? candidates[0]?.source ?? null,
    candidate_count: askable.size,
  };
  if (!labels.length && !askable.size) {
    return { ...base, status: "no_list", picks: [], review_reason: "This property has no character list yet." };
  }
  const chosen = [...askable].filter(([name]) => (scores[name] ?? 0) >= PICK_AT);
  const unsure = [...askable.keys()].filter((name) => {
    const score = scores[name] ?? 0;
    return score >= UNSURE_FROM && score < UNSURE_BELOW;
  });
  const picks = [...labels, ...chosen.map(([name, c]) => toPick(c, scores[name]))];
  const reasons: string[] = [];
  if (unsure.length) reasons.push(`Not sure about: ${unsure.join(", ")}.`);
  // A Marvel property name is only where to file; the form still needs its characters.
  const needsCharacter = licensorCode === "MV" || (askable.size > 0 && (!labels.length || [...askable.values()].some(isPortalOnly)));
  if (!chosen.length && needsCharacter) {
    reasons.push("No listed character was recognized.");
    picks.push(...candidates.filter((c) => c.role === "fallback").map((c) => toPick(c, null)));
  }
  const unapproved = chosen.filter(([, c]) => c.source === "past_submission" || isPortalOnly(c));
  if (unapproved.length) reasons.push(`Not on the licensing team's list: ${unapproved.map(([name]) => name).join(", ")}.`);
  const home = new Set(candidates.filter((c) => c.source !== "past_submission").map((c) => c.site_property_name));
  const guests = unapproved.filter(([, c]) => c.site_property_name && !home.has(c.site_property_name));
  if (home.size && guests.length) {
    const filedUnder = [...new Set(guests.map(([, c]) => c.site_property_name))].join(" or ");
    reasons.push(`From another property, usually filed under ${filedUnder}: ${guests.map(([name]) => name).join(", ")}.`);
  }
  return { ...base, picks, status: reasons.length ? "needs_review" : "suggested", review_reason: reasons.join(" ") || null };
}

export function buildPrompt(style: { property_name: string; description: string }, names: string[]): string {
  return `${SHOWN_RULE} Property: ${style.property_name}. Item description: ${style.description} Possible characters: ${names.join("; ")}.`;
}

export interface CharacterPrefillDeps {
  settings(): Promise<{ enabled: boolean; since: string | null; model: string }>;
  apiKey(): Promise<string>;
  queue(since: string, limit: number): Promise<QueuedStyle[]>;
  portalNames(propertyId: string): Promise<string[]>;
  image(url: string): Promise<string>;
  ask(model: string, apiKey: string, state: string, imageDataUrl: string, names: string[]): Promise<Record<string, number>>;
  save(row: Record<string, unknown>): Promise<boolean>;
}

export async function suggestCharacters(deps: CharacterPrefillDeps = defaultDeps): Promise<{ saved: number; failed: number }> {
  const result = { saved: 0, failed: 0 };
  const settings = await deps.settings();
  if (!settings.enabled || !settings.since) return result;
  const styles = await deps.queue(settings.since, STYLES_PER_CHECK);
  if (!styles.length) return result;
  const apiKey = await deps.apiKey();
  if (!apiKey) throw new Error("No OpenRouter key is configured");
  for (let i = 0; i < styles.length; i += CONCURRENCY) {
    await Promise.all(styles.slice(i, i + CONCURRENCY).map(async (style) => {
      try {
        let candidates = style.candidates;
        // The queue omits portal characters when a property has staff picks or a default label.
        if (style.licensor_code === "MV" && candidates.length && !candidates.some(isPortalOnly)) {
          const portal = await deps.portalNames(style.property_id);
          // On large lists keep only the staff and past-submission choices already queued.
          const listed = new Set(candidates.map((c) => c.site_character_name.toLowerCase()));
          if (portal.length <= 60) candidates = candidates.concat(portal
            .filter((name) => !listed.has(name.toLowerCase()))
            .map((name): Candidate => ({
              role: "character", source: "licensor_portal", prompt_name: null, licensor_site: null,
              site_property_id: null, site_property_name: null, site_character_id: null, site_character_name: name,
            })));
        }
        const names = [...askableCharacters(candidates).keys()];
        const scores = names.length
          ? await deps.ask(settings.model, apiKey, buildPrompt(style, names), await deps.image(style.image_url), names)
          : {};
        const suggestion = buildSuggestion(candidates, scores, style.licensor_code);
        const saved = await deps.save({
          ...suggestion, sku: style.sku, property_id: style.property_id, image_url: style.image_url,
          input_hash: style.input_hash, model: names.length ? settings.model : null,
        });
        if (saved) result.saved++;
      } catch (error) {
        // Nothing is saved, so the style stays queued for the next check.
        result.failed++;
        logger.warn("character-prefill: style failed", { sku: style.sku, error: (error instanceof Error ? error.message : String(error)).slice(0, 300) });
      }
    }));
  }
  logger.info("character-prefill: checked new styles", result);
  return result;
}

let lastCheckAt = 0;
let inFlight = false;

/** Called every loop tick; runs in the background so tagging work never waits for it. */
export function maybeSuggestCharacters(run: () => Promise<unknown> = suggestCharacters, now = Date.now()): boolean {
  if (inFlight || now - lastCheckAt < CHECK_MS) return false;
  lastCheckAt = now;
  inFlight = true;
  void Promise.resolve().then(run)
    .catch((error) => logger.warn("character-prefill: check failed", { error: error instanceof Error ? error.message : String(error) }))
    .finally(() => { inFlight = false; });
  return true;
}

async function adminConfig(key: string): Promise<Record<string, unknown>> {
  const { data, error } = await db().from("admin_config").select("value").eq("key", key).maybeSingle();
  if (error) throw new Error(`character-prefill settings: ${error.message}`);
  const value = data?.value as Record<string, unknown> | null;
  return (value && typeof value.value === "object" && value.value ? value.value : value ?? {}) as Record<string, unknown>;
}

const defaultDeps: CharacterPrefillDeps = {
  async settings() {
    const [config, models] = await Promise.all([adminConfig("CHARACTER_PREFILL"), adminConfig("AI_TASK_MODELS")]);
    const model = models[CHARACTER_PREFILL_TASK_KEY];
    return {
      enabled: config.enabled === true,
      since: typeof config.since === "string" ? config.since : null,
      model: typeof model === "string" && model.trim() ? model.trim() : DEFAULT_CHARACTER_PREFILL_MODEL,
    };
  },
  apiKey: getOpenRouterApiKey,
  async queue(since, limit) {
    const { data, error } = await db().rpc("character_suggestion_queue", { p_since: since, p_limit: limit });
    if (error) throw new Error(`character suggestion queue: ${error.message}`);
    return (data ?? []) as QueuedStyle[];
  },
  async portalNames(propertyId) {
    const { data, error } = await db().schema("core").from("property_character_associations")
      .select("character:character_id(name, status)").eq("property_id", propertyId).eq("is_current", true);
    if (error) throw new Error(`character portal list: ${error.message}`);
    const links = (data ?? []) as unknown as { character: { name: string; status: string } | null }[];
    return links.flatMap(({ character: c }) =>
      c?.name && !["archived", "deleted"].includes(c.status) && !NOT_A_CHARACTER.test(c.name) ? [c.name] : []);
  },
  async image(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`picture returned HTTP ${response.status}`);
    const type = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
    if (!type.startsWith("image/")) throw new Error(`picture has type ${type || "unknown"}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new Error("picture is empty or too large");
    return `data:${type};base64,${bytes.toString("base64")}`;
  },
  ask: (model, apiKey, state, imageDataUrl, names) =>
    decideYesNo({ model, apiKey, state, imageDataUrl, questions: Object.fromEntries(names.map((name) => [name, `${name} shown?`])) }),
  async save(row) {
    const { data, error } = await db().rpc("save_character_suggestion", { p_row: row });
    if (error) throw new Error(`save character suggestion: ${error.message}`);
    return data === true;
  },
};

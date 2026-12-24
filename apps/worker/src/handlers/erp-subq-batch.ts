/**
 * Batch ERP product-category sorting with SubQ Savant (owner decision
 * 2026-12-02: "Yes, switch to Savant").
 *
 * Savant's 4M-token context lets one call carry every past sorting decision
 * (~6,000 items, ~150k tokens) as examples, so it follows this company's own
 * conventions (MDF boxes and shadowboxes are Wall, and so on). In a held-out
 * test it matched 192 of 199 past decisions and 15 of 19 human-reviewed items,
 * against 8 of 19 for the per-item GLM 5.3 Flash path. It is slow (about five
 * minutes per call), so it runs only in this batch operation.
 *
 * Selected by admin_config.AI_TASK_MODELS.erp_classification_batch =
 * "subq-direct/subq-savant-1.4". When that key is blank the decision-model
 * default runs instead (see DEFAULT_SORTING_MODEL in erp.ts).
 */
import { db } from "../supabase.js";
import { logger } from "../logger.js";
import { subqChat, type SubqUsage } from "../subq.js";

export const ERP_BATCH_TASK_KEY = "erp_classification_batch";
// Live 2026-12-02: 150 items ran past the 7-minute call limit; 80 took 3 minutes.
export const SUBQ_BATCH_SIZE = 60;
export const SUBQ_PROMPT_VERSION = "subq-batch-v4";
const HISTORY_PAGE = 1000;
const HISTORY_MAX = 20_000;

/** Owner rulings used by every ERP sorting prompt (batch and per-item). */
export const ERP_OWNER_RULINGS = `- Doormats (coir, rubber, outdoor or shaped mats) and all floor mats are Floor, never Garden or Wall (owner 2026-12-03).
- MDF blocks are Tabletop (owner 2026-12-03).
- Small photo frames (die-cut MDF frames and other small picture frames that hold a photo) are Tabletop (owner 2026-12-03).
- Wood piggy banks (die-cut or not) are Tabletop (owner 2026-12-03).
- Tall MDF signs with an easel back are Wall (owner 2026-12-03). Apply this exception only when the description indicates the sign is tall. For other easel-back signs, use the usual category guidance and give low confidence if the category is unclear.
- Functional wall items are Wall, never Workspace, Storage or Tabletop (owner 2026-12-04): anything functional that hangs on a wall, such as corkboards, memo boards, dry erase boards, chalkboards, letter boards, pegboards, wall shelves, hooks, key holders, wall mail organizers, coat racks, and framed or wall calendars. Items that stand on a table or desk (easels, lap desks, folding display shelves, perpetual or countdown desk calendars) are not functional wall.
- Paint-your-own (DIY) planter kits are Garden (owner 2026-12-04).
- Plaques, standing or not, are Wall (owner 2026-12-08).
- Porch leaners are Wall; a leaner is effectively a sign (owner 2026-12-08).
- Embroidery kits that come with a hoop are Wall; the hoop is hung as wall art (owner 2026-12-08).
- Thermometers are Garden (owner 2026-12-08).
- Ceramic planters with a photo frame are Tabletop (owner 2026-12-08).
- Countdown calendars are Tabletop: they show the days left until a holiday, even when the name says perpetual. Perpetual calendars are Workspace: they show the weekday, date and month (owner 2026-12-22).`;

export const ERP_CATEGORY_RULES = `Categories (pick exactly one):
- Wall: wall art, wall clocks, wall signs, letters/plaques, canvas, frames, mirrors mounted on walls
- Tabletop: picture frames that sit on tables, decorative objects, sculptures, figurines, candle holders, vases, desk accessories
- Clock: any type of clock
- Storage: boxes, baskets, bins, fabric cubes, organizers, chests, cabinets
- Workspace: desk organizers, office supplies, pen holders, paperweights, desk lamps
- Floor: floor lamps, large sculptures, plant stands, umbrella stands, floor decor
- Garden: outdoor décor, planters, garden statues, wind chimes, outdoor signs
- Other: only when no other category applies

Company rules:
- "MDF letter", "canvas", "MDF box", "printed glass" and "shadowbox" items are Wall.
${ERP_OWNER_RULINGS}
- When the past decisions below show a clear convention for a product type, follow it.
- If the description is ambiguous, give a low confidence instead of guessing.`;

export const ERP_CATEGORIES = ["Wall", "Tabletop", "Clock", "Storage", "Workspace", "Floor", "Garden", "Other"] as const;

export interface PastDecision {
  description: string;
  category: string;
  humanReviewed: boolean;
}

export interface BatchItem {
  description: string;
}

export interface BatchAnswer {
  overriddenCategory?: string;
  category: string;
  confidence: number;
}

/** The stable part of the prompt: rules plus every past decision. Sent first so SubQ caches it. */
export function buildSubqSystemPrompt(history: PastDecision[]): string {
  const reviewed = history.filter((h) => h.humanReviewed);
  const automatic = history.filter((h) => !h.humanReviewed);
  const lines = (rows: PastDecision[]) => rows.map((h) => `${h.description} => ${h.category}`).join("\n");
  return `You sort home décor products for POP Creations into one category each.

${ERP_CATEGORY_RULES}

PAST DECISIONS CHECKED BY A PERSON (most trusted):
${lines(reviewed) || "(none)"}

OTHER PAST DECISIONS (${automatic.length}):
${lines(automatic) || "(none)"}`;
}

export function buildSubqUserPrompt(items: BatchItem[]): string {
  const list = items.map((item, i) => `${i}. ${item.description.replace(/\s+/g, " ").trim()}`).join("\n");
  return `Sort every NEW item below. Reply ONLY with compact JSON mapping each item number to its category and your confidence from 0 to 1, for example {"0":{"c":"Wall","p":0.95},"1":{"c":"Tabletop","p":0.6}}.

NEW ITEMS:
${list}`;
}

/** Reads Savant's numbered answers. Unknown categories, bad confidences and missing numbers are left out. */
export function parseSubqAnswers(content: string, count: number): Map<number, BatchAnswer> {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("SubQ answer contained no JSON object");
  const parsed = JSON.parse(content.slice(start, end + 1)) as Record<string, unknown>;
  const answers = new Map<number, BatchAnswer>();
  for (const [key, value] of Object.entries(parsed)) {
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= count) continue;
    if (!value || typeof value !== "object") continue;
    const { c, p } = value as { c?: unknown; p?: unknown };
    if (typeof c !== "string" || !(ERP_CATEGORIES as readonly string[]).includes(c)) continue;
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) continue;
    answers.set(index, { category: c, confidence: p });
  }
  return answers;
}

/** Loads past decisions: human-reviewed (approved) and confident automatic ones. Newest wins per description. */
export async function loadPastDecisions(): Promise<PastDecision[]> {
  const client = db();
  const byDescription = new Map<string, PastDecision>();
  for (let from = 0; from < HISTORY_MAX; from += HISTORY_PAGE) {
    const { data, error } = await client
      .from("product_category_predictions")
      .select("id, predicted_category, status, input_context")
      .or("status.eq.approved,and(status.eq.auto_applied,classification_source.neq.rule)")
      .order("id", { ascending: true })
      .range(from, from + HISTORY_PAGE - 1);
    if (error) throw new Error(`Could not load past sorting decisions: ${error.message}`);
    const rows = (data ?? []) as Array<{ predicted_category: string | null; status: string; input_context: { item_description?: string | null } | null }>;
    for (const row of rows) {
      const description = row.input_context?.item_description?.replace(/\s+/g, " ").trim();
      if (!description || !row.predicted_category) continue;
      const key = description.toLowerCase();
      const humanReviewed = row.status === "approved";
      const existing = byDescription.get(key);
      if (existing?.humanReviewed && !humanReviewed) continue;
      byDescription.set(key, { description, category: row.predicted_category, humanReviewed });
    }
    if (rows.length < HISTORY_PAGE) break;
  }
  return [...byDescription.values()];
}

// A unit on a dimension group applies to its unmarked dimensions (20 x 25 cm).
function largestFrameDimensionInches(description: string): number | undefined {
  const number = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
  const unit = String.raw`(?:["”″]|inches|inch|in|cm|mm)`;
  const dimension = `${number}(?:\\s*${unit})?`;
  const measurements = new RegExp(
    `(?<![\\w.])(?:${dimension}(?:\\s*[x×]\\s*${dimension})+|${number}\\s*${unit})(?![\\w.])`, "g",
  );
  let largest: number | undefined;
  for (const [group] of description.matchAll(measurements)) {
    const parts = [...group.matchAll(new RegExp(`(${number})(?:\\s*(${unit}))?`, "g"))];
    const groupUnit = parts.find((part) => part[2])?.[2];
    for (const [, value, explicitUnit] of parts) {
      const units = explicitUnit ?? groupUnit;
      const inches = Number(value) / (units === "cm" ? 2.54 : units === "mm" ? 25.4 : 1);
      largest = Math.max(largest ?? 0, inches);
    }
  }
  return largest;
}

// Plain shelves are wall shelves in this catalog. A single "hook" needs product
// context, because it is also a character name and a prop in artwork titles.
const FUNCTIONAL_WALL = /cork\s*board|memo\s*board|dry[- ]?erase|white\s*board|chalk\s*board|letter\s*board|peg\s*board|\bshel(f|ves)\b|\bhooks\b|\b(?:wall|plaque|key|coat|towel|\d+\s*(?:pc|piece)(?:\s+mdf)?)\s+hook\b|\bhook\s+(?:plaque|gift\s+set|set|rack|board)\b|wall\s*calendar|framed\s*calendar|key\s*(holder|rack|hook)|mail\s*organi[sz]er|coat\s*rack/;
const NOT_WALL_HUNG = /\beasel\b|lap\s*desk|table\s*top|tabletop|folding|perpetual|countdown|\bdesk(?:top)?\s*(?:org|caddy|mail|shel|calendar)|\bshelf[ -]*sitters?\b|\bfree[ -]?standing\b|\bhooks?\s*(?:and|&|n)\s*loops?\b/;

/** Owner ruling 2026-12-04: anything functional that hangs on a wall is Wall ("functional wall"). */
export function isFunctionalWall(lowerDescription: string): boolean {
  return FUNCTIONAL_WALL.test(lowerDescription) && !NOT_WALL_HUNG.test(lowerDescription);
}

/** Owner rulings as a hard check applied after Savant answers. Returns the forced category, or null. */
export function ownerRulingCategory(description: string): string | null {
  const s = description.toLowerCase();
  if (isFunctionalWall(s)) return "Wall";
  if (/\bdiy\b|paint[- ]your[- ]own/.test(s) && /\bplanters?\b/.test(s)) return "Garden";
  // Owner rulings 2026-12-08.
  // Owner ruling 2026-12-22: a calendar that counts down to a holiday is Tabletop.
  // ColdLion calls some of them "perpetual"; those all name the holiday.
  if (/\bcalendars?\b/.test(s) && (/\bcountdown\b|\bdays\s+until\b/.test(s) || (/\bperpetual\b/.test(s) && /\bholiday\b/.test(s)))) return "Tabletop";
  if (/\bplaques?\b/.test(s) || /\bporch[ -]?leaners?\b/.test(s)) return "Wall";
  if (/\bembroidery\b/.test(s) && /\bkits?\b/.test(s) && /\bhoops?\b/.test(s)
    && !/(?:\bwithout|\bno|\bw\/o)\s+(?:an?\s+|the\s+)?hoops?\b|\bhoops?\s+(?:is\s+)?not\s+included\b/.test(s)) return "Wall";
  if (/\bthermometers?\b/.test(s)) return "Garden";
  if (/\btall\b/.test(s) && /\bmdf\b/.test(s) && /\beasel\b/.test(s) && /\bsigns?\b/.test(s)) return "Wall";
  if (/\b(?:door[ -]?|(?:floor|coir|rubber|outdoor|shaped)[ -]+)mats?\b/.test(s) && !/\bframe/.test(s)) return "Floor";
  if (/\bmdf\b/.test(s) && /\bblocks?\b/.test(s) && !/calendar/.test(s)) return "Tabletop";
  if (/piggy\s*bank/.test(s) && /\b(wood|wooden|mdf)\b/.test(s)) return "Tabletop";
  const photoFrame = /\b(?:photo|picture)[ -]*frames?\b/.test(s);
  if (photoFrame && /\bceramic\b/.test(s) && /\bplanters?\b/.test(s)) return "Tabletop";
  const dieCutFrame = /\bdie[ -]?cut\b/.test(s) && /\bmdf\b/.test(s) && /\bframes?\b/.test(s);
  if (photoFrame || dieCutFrame) {
    const largest = largestFrameDimensionInches(s);
    if (largest !== undefined) return largest > 0 && largest < 12 ? "Tabletop" : null;
    if (!/\b(?:large|oversized|wall)\b/.test(s) && (/\bsmall\b/.test(s) || /\bmdf\b/.test(s))) return "Tabletop";
  }
  return null;
}

export async function classifyBatchWithSubq(options: {
  apiKey: string;
  model: string;
  items: BatchItem[];
  history?: PastDecision[];
  chat?: typeof subqChat;
}): Promise<{ answers: Map<number, BatchAnswer>; usage: SubqUsage }> {
  const history = options.history ?? await loadPastDecisions();
  const chat = options.chat ?? subqChat;
  const started = Date.now();
  const { content, usage } = await chat({
    apiKey: options.apiKey,
    model: options.model,
    system: buildSubqSystemPrompt(history),
    user: buildSubqUserPrompt(options.items),
  });
  const answers = parseSubqAnswers(content, options.items.length);
  let ruled = 0;
  for (const [index, current] of answers) {
    const forced = ownerRulingCategory(options.items[index].description);
    if (!forced || current.category === forced) continue;
    answers.set(index, { category: forced, confidence: 1, overriddenCategory: current.category });
    ruled += 1;
  }
  logger.info("erp-classify: SubQ batch finished", {
    items: options.items.length,
    answered: answers.size,
    owner_ruling_overrides: ruled,
    history: history.length,
    seconds: Math.round((Date.now() - started) / 1000),
    prompt_tokens: usage.prompt_tokens,
    cached_tokens: usage.prompt_tokens_details?.cached_tokens,
    completion_tokens: usage.completion_tokens,
  });
  return { answers, usage };
}

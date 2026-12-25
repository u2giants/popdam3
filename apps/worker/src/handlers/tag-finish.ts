/**
 * Deterministic clean-up of a model's tag result, run after the model call so
 * these rules spend no tokens. Owner rules from 2026-11-03 (issue #680).
 */
export const GROUP_SHOT_TAG = "group shot";
/** Owner ruling Nov 3, 2026: "group shot" is itself a character. It belongs to no licensor. */
export const GROUP_SHOT_CHARACTER_ID = "90f4dfa8-b4f9-4880-b2f7-e772f5e40ca7";
const CHARACTER_LIMIT = 3;

/** Marks a tag as a character the model named, so its link can be added once the file has a licensor (#2347). */
export const NAMED_CHARACTER_EVIDENCE = "named character";
export const DEFERRED_CHARACTER_EVIDENCE = "awaiting character license";
const POSITION = /^position (\d+)$/;

/** Order the model named the character in, most prominent first; null for a tag saved before #2347. */
export function namedCharacterPosition(evidence: unknown): number | null {
  const entry = Array.isArray(evidence) ? evidence.find(item => typeof item === "string" && POSITION.test(item)) : undefined;
  return entry ? Number(POSITION.exec(entry)![1]) : null;
}

/** More than three characters become the most prominent one plus Group Shot. */
export function linkedCharacterIds(characterIds: string[], groupShotCharacterExists: boolean): string[] {
  if (characterIds.length <= CHARACTER_LIMIT) return characterIds;
  return groupShotCharacterExists ? [characterIds[0], GROUP_SHOT_CHARACTER_ID] : [characterIds[0]];
}

/** Albert's asset-type words. Older or near-miss model wording maps onto them; null drops the label. */
const LABEL_RENAMES: Record<string, string | null> = {
  "professional photography": "product photography",
  "product photo": "product photography",
  "product photos": "product photography",
  "straight view": "front view",
  "close-up view": "close-up",
  "closeup": "close-up",
  "close up": "close-up",
  "lifestyle / in-use image": "lifestyle photo",
  "lifestyle image": "lifestyle photo",
  "person holding item / size scale image": "size scale image",
  "artwork": "art",
  "design asset": null,
};

const PRIMARY_KIND_BY_LABEL: Readonly<Record<string, string>> = {
  "tech pack": "tech_pack",
  "licensing sheet": "licensing_sheet",
  "costing sheet": "licensing_sheet",
  "product mockup": "render_mockup",
  "packaging design": "packaging_art",
};

const FILENAME_LABELS: Array<[RegExp, string]> = [
  [/tech[ _-]?pack/, "tech pack"],
  [/licens\w*[ _-]?sheet/, "licensing sheet"],
  [/costing[ _-]?sheet/, "costing sheet"],
  [/mock[ _-]?up/, "product mockup"],
  [/lifestyle/, "lifestyle photo"],
  [/holding|size[ _-]?scale/, "size scale image"],
  [/close[ _-]?up/, "close-up"],
  [/3[ _/-]4/, "3/4 view"],
  [/front/, "front view"],
  [/back/, "back view"],
  [/art(?:work|file)?/, "art"],
  [/packaging|die[ _-]?line/, "packaging design"],
];

/** Asset-type words a file name states outright; a word must stand alone ("Front", not "FRoom"). */
export function labelsFromFilename(filename: string | null | undefined): string[] {
  const name = (filename ?? "").toLowerCase().replace(/\.[a-z0-9]+$/, "");
  const labels: string[] = [];
  for (const [pattern, label] of FILENAME_LABELS) {
    if (new RegExp(`(?:^|[^a-z0-9])(?:${pattern.source})(?:[^a-z0-9]|$)`).test(name)) labels.push(label);
  }
  return labels;
}

/** "Spider-Man (Spidey and His Amazing Friends)" reads as "Spider-Man" in text and tags. */
export function displayCharacterName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+aka\s+.*$/i, "").trim() || name.trim();
}

function joinNames(names: string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Word-boundary match that also treats punctuation in names ("Spider-Man") literally. */
function mentions(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:[^\\p{L}\\p{N}]|$)`, "iu").test(text);
}

/** Section headings and print furniture that appear on every sheet, so they tell two files apart for nobody. */
const FORM_TEXT_TAGS = new Set([
  "dimensions", "dimension callouts", "dimensions callouts", "dimension diagram", "dimensions text", "callouts", "measurements",
  "legal line", "legal information", "legal text", "legal sticker", "legal sticker artwork", "copyright text", "made in china",
  "upc sticker", "upc label", "upc placement", "barcode", "sticker placement", "placement instructions",
  "prop 65", "prop 65 label", "prop 65 warning", "prop 65 sticker", "prop 65 warning label", "tsca label",
  "spec table", "spec sheet", "spec layout", "spec sheet layout", "specification table",
  "pantone", "pantone reference", "pantone swatches", "pantone colors", "pantone palette", "color swatches",
  "concept stage", "concept approved designs", "placeholder", "text", "title text", "black text", "white text",
  // Folder names and the company's own name, read from the file path or legal line.
  "character licensed", "new structure", "in development", "customer adopted", "in dev", "cust adopted", "concept approved", "pop creations",
  "ai file", "psd file", "pdf file",
]);

const JUNK_TAG_PATTERNS: RegExp[] = [
  /_/, // machine words: art_piece, ____new structure
  /^(?=[a-z0-9]*\d[a-z0-9]*[a-z])[a-z0-9]{7,10}\d{2}$/, // style codes: mdsh7sesc02
  /^(?:pantone|pms)\b/, // ink references: pantone 186 c
  /^dimensions?\b/,
  /^page \d+(?: of \d+)?$/,
  /^(?:wip|rev|version)\b/,
  /\b(?:ss|fw|fh|aw|sp)\s?(?:20)?\d{2}\b/, // customer seasons: dollar general fw26
  /\b(?:spring|summer|fall|winter)\s+(?:20\d{2})\b/,
  /©|™|®|\ball rights reserved\b|\brelated characters?\b/, // pieces of the legal line
  /[\u0400-\u052F]/, // scanned text in another alphabet
];

function normalizeTag(value: string): string {
  return value.replace(/\u2019/g, "'").trim().replace(/\s+/g, " ").toLowerCase();
}

/** True for scan debris and form text. Selected characters and sheet facts are added after this check. */
export function isJunkTag(tag: string): boolean {
  const normalized = normalizeTag(tag);
  return normalized.length > 40 || FORM_TEXT_TAGS.has(normalized) || JUNK_TAG_PATTERNS.some(pattern => pattern.test(normalized));
}

export interface SheetTagFacts {
  packaging_type?: string | null;
  retailer?: string | null;
}

export interface FinishTagInput {
  tagData: Record<string, unknown>;
  characterIds: string[];
  characterNames: Map<string, string>;
  filename: string | null | undefined;
  /** True only when the file's style is known to be licensed. */
  licensed: boolean;
  deferCharacters?: boolean;
  sheet?: SheetTagFacts | null;
  /** True once the shared Group Shot character exists, so a link cannot fail the save. */
  groupShotCharacterExists?: boolean;
  /** Lower-case customer names and aliases; a sheet retailer becomes a tag only when it starts with one. */
  customerNames?: string[];
  /** Lower-case first names maintained in the database's known_designer_first_name list. */
  designerFirstNames?: Set<string>;
  /** Licensing names from the file's records; always tags, whatever the model wrote. */
  licensorName?: string | null;
  propertyName?: string | null;
}

/** Sheet furniture and legal boilerplate, never something a person searches for. */
const JUNK_TAG = /^(page \d+( of \d+)?|made in\b.*|price point|source file|character art|product design|example photos?|sawtooth hanger|keyhole hanger)$/;

/** Season or date wording that follows a customer's name on a sheet ("Burlington SS26"). */
function matchingCustomer(retailer: string, customerNames: string[]): string | null {
  const wording = apostropheFree(retailer);
  const match = customerNames.filter(name => {
    const form = apostropheFree(name);
    return wording === form || wording.startsWith(`${form} `);
  }).sort((a, b) => b.length - a.length)[0];
  return match ? SHEET_SPELLINGS[match] ?? match : null;
}

function apostropheFree(value: string): string {
  return value.replace(/'/g, "");
}

/** Spellings sheets use that customer records lack, and the tag each one means. */
const SHEET_SPELLINGS: Record<string, string> = { "4 season": "4 seasons", "gabriel brothers": "gabriel brothers", ollie: "ollie's", olies: "ollie's" };
/** A real alias ("General" for Dollar General), but as sheet wording it means nothing. */
const AMBIGUOUS_CUSTOMER_FORMS = new Set(["general"]);

/** Customer records are legal names ("ROSS STORES INC SUPPLIERS"); sheets use the short names. */
export function customerMatchForms(names: Array<string | null | undefined>): string[] {
  const forms = [...names, ...Object.keys(SHEET_SPELLINGS)].map(name => (name ?? "").replace(/\u2019/g, "'").replace(/\s+/g, " ").trim().toLowerCase());
  return [...new Set(forms)].filter(form => form.length >= 3 && !AMBIGUOUS_CUSTOMER_FORMS.has(form) && !form.includes("do not use"));
}

/** Sheet OCR can be junk; only short, wordy values become search tags. */
function sheetTagValue(value: string | null | undefined, firstChar = /^\p{L}/u): string | null {
  const cleaned = (value ?? "").replace(/\u2019/g, "'").replace(/\s+/g, " ").trim();
  const value_ = cleaned.toLowerCase();
  return cleaned.length >= 3 && cleaned.length <= 40 && firstChar.test(cleaned) && /^[\p{L}\p{N} &'./-]+$/u.test(cleaned) && !JUNK_TAG.test(value_) ? value_ : null;
}

export function finishTagResult(input: FinishTagInput): { tagData: Record<string, unknown>; characterIds: string[] } {
  const { tagData, filename, licensed, sheet, characterNames, customerNames = [], designerFirstNames = new Set<string>() } = input;
  const groupShot = input.characterIds.length > CHARACTER_LIMIT;
  // The prompt asks for the most prominent character first.
  const characterIds = groupShot ? input.characterIds.slice(0, 1) : input.characterIds;
  const names = characterIds.map(id => characterNames.get(id)).filter((name): name is string => !!name).map(displayCharacterName);
  const licensingNames = [input.licensorName, input.propertyName].map(name => normalizeTag(name ?? "")).filter(Boolean);
  const namedCharacters = (Array.isArray(tagData.character_names) ? tagData.character_names : [])
    .map(name => typeof name === "string" ? sheetTagValue(name) : null)
    .filter((name): name is string => !!name && name !== GROUP_SHOT_TAG);
  const characterAndLicensingTags = new Set([...names.map(normalizeTag), ...namedCharacters, ...licensingNames]);
  // A first-name match can also be a character, such as Peter Pan.
  const isPersonName = (value: string) => designerFirstNames.has(value.split(" ")[0]) && !characterAndLicensingTags.has(value);

  const tags = new Map<string, Record<string, unknown>>();
  const add = (tag: string, category: string, evidence: string, existing?: Record<string, unknown>) => {
    if (!tags.has(tag)) tags.set(tag, existing ? { ...existing, tag } : { tag, category, confidence: 1, evidence: [evidence] });
  };
  for (const rawItem of (tagData.asset_tags as Array<Record<string, unknown>>) ?? []) {
    // Only the worker can mark a name for a later licensing lookup.
    const item: Record<string, unknown> = Array.isArray(rawItem.evidence) && rawItem.evidence.includes(DEFERRED_CHARACTER_EVIDENCE)
      ? { ...rawItem, evidence: rawItem.evidence.filter(value => value !== DEFERRED_CHARACTER_EVIDENCE) }
      : rawItem;
    let raw = normalizeTag(String(item.tag ?? ""));
    // "comic-book-cover" is a slug, not a search term; "close-up" and "spider-man" stay.
    if ((raw.match(/-/g) ?? []).length >= 2) raw = raw.replace(/-/g, " ");
    if (JUNK_TAG.test(raw)) continue;
    const seasonCustomer = /\d|\b(ss|fw|spring|summer|fall|winter|holiday|phase)\b/.test(raw) ? matchingCustomer(raw, customerNames) : null;
    if (seasonCustomer) raw = seasonCustomer;
    const renamed = raw in LABEL_RENAMES ? LABEL_RENAMES[raw] : raw;
    // Internal ids and file formats are not search terms, and neither is a designer's own name.
    if (renamed && !/^character id\b/.test(renamed) && !/^(psd|pdf|ai)$/.test(renamed) && !isJunkTag(renamed) && !isPersonName(renamed)) add(renamed, String(item.category), "model", item);
  }
  const fileLabels = labelsFromFilename(filename);
  const fileKinds = new Set(fileLabels.map(label => PRIMARY_KIND_BY_LABEL[label]).filter(Boolean));
  const filenameKind = fileKinds.size === 1 ? [...fileKinds][0] : undefined;
  // Visible placement guides take priority over a mockup filename.
  const placementMockup = filenameKind === "render_mockup"
    && tagData.content_type === "spec_layout_doc"
    && tags.has("embellishment placement design");
  // A J-card can have a dieline, so the generic packaging cue is ambiguous.
  const jcardPackaging = filenameKind === "packaging_art"
    && /(?:^|[^a-z0-9])j[ _-]?card(?:[^a-z0-9]|$)/i.test(filename ?? "");
  const primaryKind = placementMockup || jcardPackaging ? undefined : filenameKind;
  for (const label of fileLabels) add(label, "file_type", "file name");
  // A file named as a licensing sheet is one sheet, not also a tech pack.
  if (fileLabels.includes("licensing sheet") && !fileLabels.includes("tech pack")) tags.delete("tech pack");
  if (fileLabels.includes("tech pack") && !fileLabels.includes("licensing sheet")) { tags.delete("licensing sheet"); tags.delete("costing sheet"); }
  // A sheet shows example photos; the file itself is a document, not product photography.
  if (fileLabels.includes("licensing sheet") || fileLabels.includes("tech pack")) tags.delete("product photography");
  for (const name of licensingNames) add(name, "other", "licensing record");
  if (licensed && (tags.has("licensing sheet") || tags.has("costing sheet"))) {
    add("licensing sheet", "file_type", "paired sheet label");
    add("costing sheet", "file_type", "paired sheet label");
  }
  for (const name of names) add(normalizeTag(name), "visible_content", "selected character");
  // A character the licensor records lack (Chase, Chucky) still has to be findable in search.
  for (const [index, name] of [...new Set(namedCharacters)].entries()) {
    const evidence = [NAMED_CHARACTER_EVIDENCE, `position ${index + 1}`];
    if (input.deferCharacters) evidence.push(DEFERRED_CHARACTER_EVIDENCE);
    const existing = tags.get(name);
    if (existing) tags.set(name, { ...existing, evidence: [...(Array.isArray(existing.evidence) ? existing.evidence : []), ...evidence] });
    else tags.set(name, { tag: name, category: "visible_content", confidence: 1, evidence });
  }
  // "Group shot" means more than three characters, whatever the model wrote.
  if (!groupShot) tags.delete(GROUP_SHOT_TAG);
  if (groupShot) add(GROUP_SHOT_TAG, "visible_content", "more than three characters");
  const packaging = sheetTagValue(sheet?.packaging_type);
  if (packaging && !isPersonName(packaging)) add(packaging, "other", "sheet packaging type");
  // Customers can start with a digit ("4 Seasons"); the customer match below still gates it.
  const retailer = sheetTagValue(sheet?.retailer, /^[\p{L}\p{N}]/u);
  const customer = retailer ? matchingCustomer(retailer, customerNames) : null;
  if (customer) add(customer, "other", "sheet original customer");

  let description = String(tagData.ai_description ?? "").trim();
  // "Sally" already names "Sally Doll"; only a wholly absent character is added.
  const missing = names.filter(name => !mentions(description, name) && !(name.split(" ")[0].length >= 4 && mentions(description, name.split(" ")[0])));
  if (missing.length) description = `${description.replace(/[.\s]+$/, "")}, featuring ${joinNames(missing)}.`;
  if (groupShot && !mentions(description, GROUP_SHOT_TAG)) description = `${description.replace(/[.\s]+$/, "")}, ${GROUP_SHOT_TAG}.`;

  const linkedIds = linkedCharacterIds(input.characterIds, !!input.groupShotCharacterExists);
  return { tagData: { ...tagData, ...(primaryKind && { content_type: primaryKind }), asset_tags: [...tags.values()], ai_description: description, character_ids: linkedIds }, characterIds: linkedIds };
}

/** A person's first name must be on the known list; sheet misreads ("BUYER") must not become designers. */
export function isKnownDesigner(value: unknown, knownFirstNames: Set<string>): value is string {
  if (typeof value !== "string") return false;
  // A real first name followed by stray model text ("LUIS', art_source...") is not a name.
  if (value.trim().length > 40 || !/^[\p{L}][\p{L} .'/&-]*$/u.test(value.trim()) || /'\s*$/.test(value.trim())) return false;
  const first = value.trim().split(/[\s/&]+/)[0]?.toLowerCase();
  return !!first && knownFirstNames.has(first);
}

/**
 * Albert is the manager on older tech packs. Block any standalone "Albert",
 * including in shared credits, because the first-name list cannot distinguish two Alberts.
 */
export function isManagerNotTechnicalDesigner(value: unknown): boolean {
  return typeof value === "string" && /(?<![\p{L}\p{N}])albert(?![\p{L}\p{N}])/iu.test(value);
}

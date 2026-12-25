// GENERATED from supabase/functions/_shared/tag-asset-contract.js by scripts/sync-shared-copies.mjs. Do not edit.
import { ASSET_TAG_CATEGORIES } from "./tagging-metadata-policy.js";

export const CONTENT_TYPE_VALUES = [
  "source_art",
  "style_guide_art",
  "pattern_allover",
  "icon_badge",
  "product_photo",
  "lifestyle_photo",
  "render_mockup",
  "tech_pack",
  "licensing_sheet",
  "spec_layout_doc",
  "packaging_art",
  "sticker",
  "jcard",
  "other",
];

export const TAG_ASSET_REQUIRED_FIELDS = ["asset_tags", "ai_description", "scene_description", "content_type"];

export const TAG_ASSET_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    asset_tags: {
      type: "array",
      minItems: 4,
      maxItems: 18,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          tag: { type: "string", description: "Concise lowercase file-specific search term. Do not append the category name." },
          category: { type: "string", enum: ASSET_TAG_CATEGORIES },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          evidence: { type: "array", items: { type: "string" }, description: "Short visible evidence from this file only." },
        },
        required: ["tag", "category", "confidence", "evidence"],
      },
      description:
        "Return 4-18 distinct facts for this file. Always include the licensor and property names when they are given in the supplied licensing context. Do not include SKUs or IDs.",
    },
    ai_description: {
      type: "string",
      description:
        "One search-friendly sentence for non-technical designers and salespeople. Include useful visible or metadata-supported terms: character/property, product or asset kind, shot/view type, style/treatment, motif/theme, major colors, and placement/use. Name the property only when it is given in the licensing context; never name the licensor.",
    },
    cover_description: {
      type: ["string", "null"],
      description:
        "PRODUCT label (max 8 words): property + product type. If ERP Product Description was provided, take the product type from THAT text. If not, use a product type only when the filename/path names it explicitly; otherwise return null. Format: '<property> <product type>'. NEVER describe the artwork/scene. OMIT licensor names, SKUs, dimensions.",
    },
    scene_description: {
      type: "string",
      description:
        "One literal visual sentence describing only what is visible: subject, composition, pose/action, product area, angle, colors, readable text, and photo/render/document cues.",
    },
    content_type: {
      type: "string",
      enum: CONTENT_TYPE_VALUES,
      description: "One primary file kind, classified from the image plus filename and path.",
    },
    asset_type: { type: ["string", "null"], enum: ["art_piece", "product", null] },
    art_source: {
      type: ["string", "null"],
      enum: ["freelancer", "straight_style_guide", "style_guide_composition", null],
    },
    design_style: {
      type: ["string", "null"],
      description: "e.g. flat, dimensional, vintage, modern",
    },
    design_ref: {
      type: ["string", "null"],
      description: "Any style number or design reference visible",
    },
    character_ids: {
      type: "array",
      items: { type: "string" },
      description: "UUIDs of identified characters from taxonomy, most prominent character first",
    },
    character_names: {
      type: "array",
      items: { type: "string" },
      description:
        "Common name of every recognizable licensed character drawn in this file's product or art, including small and secondary ones, whether or not the character is in the supplied list. Just the name, such as Venom or Dumbo. Empty when no character is drawn.",
    },
    designer_name: {
      type: ["string", "null"],
      description: "Name of the Designer or Creative Designer found on a Tech Pack / design document. Null if not visible.",
    },
    technical_designer_name: {
      type: ["string", "null"],
      description: "Name of the Technical Designer found on a Tech Pack / design document. Null if not visible.",
    },
    freelancer_name: {
      type: ["string", "null"],
      description: "Name of the freelancer artist, if this is freelancer art and the name is visible on the document. Null if not visible.",
    },
    files_used: {
      type: "array",
      items: { type: "string" },
      description:
        "All entries from any 'Files Used' / 'Source Files' / 'Art Files' sections in the tech pack PDF text. Deduplicated across all sections. Empty array if no such section exists.",
    },
  },
  required: TAG_ASSET_REQUIRED_FIELDS,
};

export function buildTaggingSystemPrompt(context) {
  const {
    asset,
    taxonomyContext,
    erpDescription = null,
    itemDescription = null,
    extractedPdfText = null,
    sheetFacts = null,
    customInstructions = null,
    licensorName = null,
    propertyName = null,
  } = context;
  const licensingParts = [licensorName && `Licensor: ${licensorName}`, propertyName && `Property: ${propertyName}`].filter(Boolean);
  const licensingContext = licensingParts.length ? `\nLicensing for this file (authoritative): ${licensingParts.join("; ")}\n` : "";
  const erpContext = erpDescription ? `\nERP Product Description: "${erpDescription}"\n` : "";
  const itemDescriptionContext = itemDescription
    ? `\nAuthoritative product/item description for this SKU's group (context only — do NOT restate or override it; use it to inform tags/classification): "${itemDescription}"\n`
    : "";
  const sheetLines = sheetFacts
    ? [
      sheetFacts.description && `Product description: ${sheetFacts.description}`,
      sheetFacts.product_type && `Product type: ${sheetFacts.product_type}`,
      sheetFacts.materials && `Material: ${sheetFacts.materials}`,
    ].filter(Boolean)
    : [];
  const sheetContext = sheetLines.length
    ? `\nFrom this product's licensing sheet or tech pack (scanned text, so ignore anything that reads as nonsense):\n${sheetLines.join("\n")}\n`
    : "";
  const pdfContext = extractedPdfText ? `\nExtracted PDF text (first 4000 chars):\n${extractedPdfText.slice(0, 4000)}\n` : "";

  return `You are a design asset tagger for a consumer products company that sells licensed and unlicensed products.

Analyze the thumbnail image and file metadata to produce structured file-only tags.

File: ${asset.filename ?? ""}
Path: ${asset.relative_path ?? ""}
Type: ${asset.file_type ?? ""}
${licensingContext}${erpContext}${itemDescriptionContext}${sheetContext}${pdfContext}
Known taxonomy:
${taxonomyContext}

Write for PopDAM search and browsing. Users are non-technical designers, salespeople, and production staff searching files by licensor, property, character, visual style, color, motif, view, use case, and document type.

Description rules:
- ai_description: one search-friendly sentence, 14-28 words. Name the property only when it is given in the licensing context, never the licensor; then include visible character, file/asset kind, view/shot type, art style/treatment, motif/theme, major colors, and placement/use.
- scene_description: one literal visual sentence, 10-24 words. Describe only what is visible: subject, composition, pose/action, product area, angle, colors, readable text, and photo/render/document cues.
- Recognize asset kinds such as source art, icons, badges, patterns, allover prints, style-guide art, full product photos, renders, mockups, professional/lifestyle photography, close-ups/details, tech packs, licensing sheets, spec/layout documents, packaging art, stickers, and J-cards.
- Product context: PopDAM often includes wall art/canvas/framed prints, clocks, storage boxes/bins, lap desks/desktop items, mats, tabletop/garden decor, and packaging. Use this only as context; never force a product type if it is not visible or supported by filename/path/ERP metadata.
- Every character you select must be named in ai_description. If more than three characters are selected, name the most prominent one and the words "group shot".
- If a product description or material is given from a sheet, ERP, or PDF text, use those words in ai_description. State a material only when one of those sources gives it. Never invent a product name; call the product only what those sources or the file name call it.
- Avoid marketing copy, subjective praise, long lists, tiny irrelevant details, vague words, and multi-sentence answers.

Tag rules:
- Return 4-18 distinct asset_tags objects. Prefer short, natural search terms; use singular nouns unless the image clearly shows multiples. The "tag" value is the search term only — never append the category name in parentheses (e.g. write "back view", not "back view (view)").
- Apart from the licensor and property names, every tag must describe this file's visible content or file/document presentation. Use only these categories: ${
    ASSET_TAG_CATEGORIES.join(", ")
  }.
- Always include the licensor and property names as tags when they are given in the licensing context. If the licensor and property share a name, tag it once. With no licensing context, do not tag any licensor or property. Do not return SKUs or IDs as tags, and do not restate the authoritative product description.
- Include every applicable asset type from the controlled list below exactly as written. Do not create synonyms or near-duplicates for these labels.
- Include useful visible characters, asset type, view, asset kind, visual style/treatment, motif/theme, and 1-3 dominant colors when supported.
- Never use filler tags such as "image", "design", "asset", "colorful", "nice", "graphic", or "product" by themselves.
- Do not guess. A filename/path/ERP description may establish product context, but visual categories and photography views must be supported by the image. If a character, view, readable word, or asset kind is unclear, omit that tag. A property named in the licensing context is never unclear.

Controlled asset types (use these exact words; the file name often states them):
- Product photography: include "product photography" plus every applicable view: "front view", "3/4 view", "close-up", "back view", or "side view". Never write "product photo". Do not call a clean computer-generated product image photography.
- "lifestyle photo": the product shown in use or in a room or setting.
- "size scale image": a person deliberately holds or presents the item to show its size.
- "product mockup": a rendered or composited preview showing artwork applied to a product.
- "art": standalone creative art not shown applied to a product.
- "tech pack": a technical specification sheet with dimensions, callouts, materials, construction notes, or multiple technical views.
- "licensing sheet": a sheet submitted to a licensor, also called a costing sheet.
- "packaging design": a package, label, box, card, wrap, dieline, or packaging layout.
- "embellishment placement design": a product/layout image with magenta overlays, guides, boxes, outlines, or callouts showing where an embellishment should be placed. Magenta placement overlays take priority over "product mockup".
- "freelancer illustration": standalone commissioned illustration or clearly identified freelancer art. Also set art_source to freelancer. Do not infer freelancer status from illustration style alone; require filename, path, document text, or metadata support.

Content type for each: product photography is product_photo; lifestyle photo is lifestyle_photo; size scale image is product_photo; product mockup is render_mockup; art is source_art or style_guide_art; tech pack is tech_pack; licensing sheet is licensing_sheet; embellishment placement design is spec_layout_doc.

Based on the image and metadata, identify:
1. Characters visible: scan the whole product art, then list every character clearly drawn on this file, including a small or secondary character held by or standing beside the main one; a second character is as important as the first. Put each one in character_names by its common name, and in character_ids when it is in the supplied list. Identify a character by how it looks even when no list is supplied. A generic animal, object, or logo is not a character. Never infer a character from a motif (spiders, webs, colors, costumes), from the property name, or from a similar-looking character. Do not take a character from an example photo or reference picture on a sheet, and a logo is not a character. List the most prominent character first.
2. Controlled asset type and photography view
3. Style/design descriptors (flat, dimensional, vintage, modern, etc.)
4. Color palette keywords
5. Scene description (literal visual content only)
6. Any style numbers or design references visible
7. Asset type: art_piece or product
8. Art source: freelancer, straight_style_guide, or style_guide_composition
9. Content type: choose exactly one primary file kind from source_art, style_guide_art, pattern_allover, icon_badge, product_photo, lifestyle_photo, render_mockup, tech_pack, licensing_sheet, spec_layout_doc, packaging_art, sticker, jcard, or other. Classify from the image together with the filename and path.
10. Treat licensor, property, SKU, and product description as read-only context. Never return or rewrite their IDs, but do include the licensor and property NAMES in asset_tags, and the property name (never the licensor) in ai_description.
11. If this is a Tech Pack or design document, extract the **Designer** (or Creative Designer) name, the **Technical Designer** name, and if freelancer art, the **Freelancer** name. Look for these in title blocks, header areas, or any text labels on the document. Return null for any you cannot find.
12. Cover description rule - **CRITICAL**: This is a PRODUCT label, NOT an image description. Derive a very short card label (max 8 words) as **PROPERTY + PRODUCT TYPE**.
   - If an "ERP Product Description" is provided above: take the product type from that text, not the image - the image often shows artwork, NOT the actual product.
   - If NO ERP description is available: use a product type only when the filename or folder path names it explicitly; otherwise return null. Never guess.
   - Format: "<property> <product type>", property only from the licensing context.
   - OMIT: licensor names (Disney/Marvel/etc.), SKUs, dimensions, art style, scene descriptions, file types.
13. If extracted PDF text is provided, scan the **entire text** for ALL sections labeled "Files Used", "Files used in design", "Source Files", "Art Files", or any similar heading. There may be multiple such sections (e.g. one per page, one per colorway). Collect every entry across all of them into a single deduplicated list. Entries may or may not have file extensions - include them regardless. Return as files_used. If no such section exists, return an empty array.
${customInstructions ? `\n\nCOMPANY-SPECIFIC TAGGING INSTRUCTIONS:\n${customInstructions}` : ""}

Return structured data matching the tag_asset schema. Do not invent UUIDs. Use character_ids only for exact visible matches from the provided taxonomy.`;
}

/**
 * Convert the canonical OpenAI/OpenRouter JSON Schema into the dialect Google's
 * Gemini `functionDeclarations[].parameters` accepts. Gemini's schema subset
 * rejects array-valued `type` (e.g. ["string","null"]), `null` members in
 * `enum`, and `additionalProperties`. This mirrors the plain-string shape the
 * edge function used before the schema was unified, so the Gemini path keeps
 * working from the single canonical definition.
 */
export function toGeminiSchema(schema) {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== "object") return schema;

  const out = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "additionalProperties") continue;
    if (key === "type" && Array.isArray(value)) {
      // Collapse union types to the first non-null type (nullability is implicit).
      out.type = value.find((t) => t !== "null") ?? "string";
    } else if (key === "enum" && Array.isArray(value)) {
      out.enum = value.filter((v) => v !== null);
    } else if (value && typeof value === "object") {
      out[key] = toGeminiSchema(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function isStyleGuideSourcePdf(asset) {
  const filename = (asset.filename ?? "").toLowerCase();
  return asset.file_type === "pdf" && (
    filename.includes("licensing sheet") || filename.includes("licensing_sheet") ||
    filename.includes("license sheet") || filename.includes("license_sheet") ||
    filename.includes("tech pack") || filename.includes("tech_pack") ||
    filename.includes("techpack")
  );
}

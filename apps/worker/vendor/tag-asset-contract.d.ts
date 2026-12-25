// GENERATED from supabase/functions/_shared/tag-asset-contract.d.ts by scripts/sync-shared-copies.mjs. Do not edit.
export const TAG_ASSET_REQUIRED_FIELDS: readonly string[];
export const TAG_ASSET_SCHEMA: Record<string, any>;
export const CONTENT_TYPE_VALUES: readonly string[];

export interface AssetTagResult {
  tag: string;
  category: string;
  confidence: number;
  evidence: string[];
}

export interface TaggingPromptContext {
  asset: {
    filename: string | null;
    relative_path: string | null;
    file_type: string | null;
    tags: string[] | null;
  };
  taxonomyContext: string;
  erpDescription?: string | null;
  itemDescription?: string | null;
  extractedPdfText?: string | null;
  sheetFacts?: { description?: string | null; product_type?: string | null; materials?: string | null } | null;
  customInstructions?: string | null;
  licensorName?: string | null;
  propertyName?: string | null;
}

export function buildTaggingSystemPrompt(context: TaggingPromptContext): string;
export function toGeminiSchema(schema: unknown): Record<string, unknown>;
export function isStyleGuideSourcePdf(asset: {
  file_type: string | null;
  filename: string | null;
}): boolean;

// GENERATED from supabase/functions/_shared/tag-style-group-contract.d.ts by scripts/sync-shared-copies.mjs. Do not edit.
export const TAG_STYLE_GROUP_REQUIRED_FIELDS: readonly string[];
export const TAG_STYLE_GROUP_SCHEMA: Record<string, any>;
export function buildStyleGroupTaggingPrompt(context: {
  styleGroup: Record<string, unknown>;
  representativeAssets?: Array<{ id: string; descriptor?: string; content_type?: string }>;
  richMetadata?: unknown;
}): string;

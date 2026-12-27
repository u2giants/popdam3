/** Which handler runs one batch of each job. */
import { handleStyleGroupProfiles } from "./handlers/ai-style-group-profile.js";
import { handleAiTagBakeoff } from "./handlers/ai-tag-bakeoff.js";
import { handleBulkAiTag } from "./handlers/ai-tagging.js";
import { handleBackfillSkuNames } from "./handlers/backfill-sku-names.js";
import { handleEmbedSearch } from "./handlers/embed-search.js";
import { handleEmbedSgSearch } from "./handlers/embed-sg-search.js";
import { handleApplyErpEnrichment, handleClassifyErpCategories } from "./handlers/erp.js";
import { handleLegacyPropagationAlias, handleRefreshGroupMetadata } from "./handlers/group-metadata-refresh.js";
import { handleImageEmbedBackfill } from "./handlers/image-embed-backfill.js";
import { handleShortenItemDescriptions } from "./handlers/item-short-description.js";
import { handleReprocessMetadata } from "./handlers/metadata-reprocess.js";
import { handlePopSGAiTag } from "./handlers/popsg-ai-tag.js";
import { handlePopSGFileTags } from "./handlers/popsg-tags.js";
import { handleRelinkOrphanedAssets } from "./handlers/relink-orphaned.js";
import { handleRichPdfExtract } from "./handlers/rich-pdf.js";
import { handleCleanupMegaGroupTags, handleRebuildStyleGroups, handleReconcileStyleGroupStats } from "./handlers/style-groups.js";
import { qualifyRebuildRowCounts } from "./operation-progress.js";
import type { BatchResult, OpState } from "./types.js";

const SINGLE_AI_TAG_PREFIX = "ai-tag-single-";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function scopeSingleAssetTag(opKey: string, opState: OpState): OpState | null {
  if (!opKey.startsWith(SINGLE_AI_TAG_PREFIX)) return null;
  const assetId = opKey.slice(SINGLE_AI_TAG_PREFIX.length);
  if (!UUID_PATTERN.test(assetId)) return null;
  return {
    ...opState,
    params: { ...opState.params, asset_ids: [assetId] },
  };
}

type Handler = (opState: OpState, canApplyErpResults?: () => Promise<boolean>) => Promise<BatchResult>;

/** One handler per job in OPERATIONS (operation-policy.js); operation-registry.test.ts fails when one is missing. */
const HANDLERS: Record<string, Handler> = {
  "ai-tag-untagged": (op) => handleBulkAiTag(op, false),
  "ai-tag-new": (op) => handleBulkAiTag(op, false),
  "ai-tag-all": (op) => handleBulkAiTag(op, true),
  "ai-tag-groups": (op) => handleBulkAiTag(op, true),
  "ai-tag-parallel": (op) => handleBulkAiTag(op, true, {}, true, true),
  "ai-tag-bakeoff": (op) => handleAiTagBakeoff(op),
  "ai-tag-group-profiles": (op) => handleStyleGroupProfiles(op),
  "rebuild-style-groups": async (op) => qualifyRebuildRowCounts(await handleRebuildStyleGroups(op), op),
  "reconcile-style-group-stats": (op) => handleReconcileStyleGroupStats(op),
  "propagate-group-tags": (op) => handleLegacyPropagationAlias(op),
  "refresh-group-metadata": (op) => handleRefreshGroupMetadata(op),
  "cleanup-mega-group-tags": (op) => handleCleanupMegaGroupTags(op),
  "relink-orphaned-assets": (op) => handleRelinkOrphanedAssets(op),
  "erp-enrichment": (op) => handleApplyErpEnrichment(op),
  "erp-classify": (op, canApplyErpResults) => handleClassifyErpCategories(op, canApplyErpResults),
  "shorten-item-descriptions": (op) => handleShortenItemDescriptions(op),
  "rich-pdf-extract": (op) => handleRichPdfExtract(op),
  "tag-popsg-files": (op) => handlePopSGFileTags(op),
  "ai-tag-popsg": (op) => handlePopSGAiTag(op),
  "embed-dam-search": (op) => handleEmbedSearch(op),
  "sg-embed-search": (op) => handleEmbedSgSearch(op),
  "rebuild-image-vectors": (op) => handleImageEmbedBackfill(op),
  "reprocess-metadata": (op) => handleReprocessMetadata(op),
  "backfill-sku-names": (op) => handleBackfillSkuNames(op),
};

export async function dispatch(opKey: string, opState: OpState, canApplyErpResults?: () => Promise<boolean>): Promise<BatchResult> {
  // Handle dynamic single-asset tagging keys (ai-tag-single-{uuid})
  if (opKey.startsWith("ai-tag-single-")) {
    const scopedState = scopeSingleAssetTag(opKey, opState);
    if (!scopedState) {
      return { ok: false, done: true, error: "Single-asset tag operation has an invalid asset ID" };
    }
    return handleBulkAiTag(scopedState, true, {}, true);
  }
  if (!Object.hasOwn(HANDLERS, opKey)) return { ok: false, done: false, error: `Unknown operation: ${opKey}` };
  return HANDLERS[opKey](opState, canApplyErpResults);
}

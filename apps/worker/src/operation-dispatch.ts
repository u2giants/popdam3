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

export async function dispatch(opKey: string, opState: OpState, canApplyErpResults?: () => Promise<boolean>): Promise<BatchResult> {
  // Handle dynamic single-asset tagging keys (ai-tag-single-{uuid})
  if (opKey.startsWith("ai-tag-single-")) {
    const scopedState = scopeSingleAssetTag(opKey, opState);
    if (!scopedState) {
      return { ok: false, done: true, error: "Single-asset tag operation has an invalid asset ID" };
    }
    return handleBulkAiTag(scopedState, true, {}, true);
  }

  switch (opKey) {
    case "ai-tag-untagged":
    case "ai-tag-new":
      return handleBulkAiTag(opState, false);
    case "ai-tag-all":
    case "ai-tag-groups":
      return handleBulkAiTag(opState, true);
    case "ai-tag-parallel":
      return handleBulkAiTag(opState, true, {}, true, true);
    case "ai-tag-bakeoff":
      return handleAiTagBakeoff(opState);
    case "ai-tag-group-profiles":
      return handleStyleGroupProfiles(opState);
    case "rebuild-style-groups":
      return qualifyRebuildRowCounts(await handleRebuildStyleGroups(opState), opState);
    case "reconcile-style-group-stats":
      return handleReconcileStyleGroupStats(opState);
    case "propagate-group-tags":
      return handleLegacyPropagationAlias(opState);
    case "refresh-group-metadata":
      return handleRefreshGroupMetadata(opState);
    case "cleanup-mega-group-tags":
      return handleCleanupMegaGroupTags(opState);
    case "relink-orphaned-assets":
      return handleRelinkOrphanedAssets(opState);
    case "erp-enrichment":
      return handleApplyErpEnrichment(opState);
    case "erp-classify":
      return handleClassifyErpCategories(opState, canApplyErpResults);
    case "shorten-item-descriptions":
      return handleShortenItemDescriptions(opState);
    case "rich-pdf-extract":
      return handleRichPdfExtract(opState);
    case "tag-popsg-files":
      return handlePopSGFileTags(opState);
    case "ai-tag-popsg":
      return handlePopSGAiTag(opState);
    case "embed-dam-search":
      return handleEmbedSearch(opState);
    case "sg-embed-search":
      return handleEmbedSgSearch(opState);
    case "rebuild-image-vectors":
      return handleImageEmbedBackfill(opState);
    case "reprocess-metadata":
      return handleReprocessMetadata(opState);
    case "backfill-sku-names":
      return handleBackfillSkuNames(opState);
    default:
      return { ok: false, done: false, error: `Unknown operation: ${opKey}` };
  }
}

import { format } from "date-fns";
import { Clock, HardDrive, Layers } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import { Constants } from "@/integrations/supabase/types";
import { cn } from "@/lib/utils";
import { AiAnalysisSection } from "./AiAnalysisSection";
import { FindAlternativeImages } from "./FindAlternativeImages";
import { LocationSection } from "./LocationSection";
import { DlRow, RichProductDetails, SectionLabel } from "./parts";
import { ProductionOrdersSection } from "./ProductionOrdersSection";
import { StyleGuideSourcesSection } from "./StyleGuideSourcesSection";
import { TagsSection } from "./TagsSection";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface OverviewTabProps extends Pick<StyleGroupDetail,
  | "detailAsset" | "isLegacyGroup" | "updateAsset" | "nasConfig" | "paths" | "handleCopyPath" |
  "effective" | "effectiveLoading" | "tagBusy" | "handleTagAction" | "syncingTags" |
  "handleRefreshGroupMetadata" | "aiTagging" | "handleAiTag" | "productionOrders" |
  "productionOrdersFailed" | "productionOrdersPending" | "refetchProductionOrders" | "sourceFiles" |
  "sourceFilesFailed" | "sourceFilesPending" | "styleGuideLinks" | "styleGuideLinksFailed" |
  "styleGuideLinksPending" | "handleImagesIngested"
> {
  group: StyleGroup;
  contentCols: number;
  isAdmin: boolean;
}

export function OverviewTab({
  group, contentCols, isAdmin, detailAsset, isLegacyGroup, updateAsset, nasConfig, paths,
  handleCopyPath, effective, effectiveLoading, tagBusy, handleTagAction, syncingTags,
  handleRefreshGroupMetadata, aiTagging, handleAiTag, productionOrders, productionOrdersFailed,
  productionOrdersPending, refetchProductionOrders, sourceFiles, sourceFilesFailed,
  sourceFilesPending, styleGuideLinks, styleGuideLinksFailed, styleGuideLinksPending,
  handleImagesIngested,
}: OverviewTabProps) {
  return (
    <div
      className={cn(
        "p-4",
        contentCols > 1
          ? "[column-gap:1.5rem] [&>*]:mb-5 [&>*]:break-inside-avoid"
          : "space-y-5",
      )}
      style={contentCols > 1 ? { columnCount: contentCols } : undefined}
    >

      {/* DETAILS */}
      <div>
        <SectionLabel>Details</SectionLabel>
        <dl className="space-y-0.5">
          <DlRow label="SKU">{group.sku}</DlRow>
          <DlRow label="Licensor">{detailAsset?.licensor_name ?? (group.is_licensed ? "—" : null)}</DlRow>
          <DlRow label="Property">{detailAsset?.property_name ?? null}</DlRow>
          <DlRow label="Customer">{group.customer}</DlRow>
          <DlRow label="Program">{group.program}</DlRow>
          <DlRow label="Division">{group.division_name}</DlRow>
          <DlRow label="Category">{group.product_category}</DlRow>
          <DlRow label="Stage">{group.stage}</DlRow>
          {!isLegacyGroup && (
            <>
              <DlRow label="MG01">{group.mg01_name ? `${group.mg01_code} — ${group.mg01_name}` : group.mg01_code}</DlRow>
              <DlRow label="MG02">{group.mg02_name ? `${group.mg02_code} — ${group.mg02_name}` : group.mg02_code}</DlRow>
              <DlRow label="MG03">{group.mg03_name ? `${group.mg03_code} — ${group.mg03_name}` : group.mg03_code}</DlRow>
            </>
          )}
          <DlRow label="Size">{group.size_name ? `${group.size_code} — ${group.size_name}` : group.size_code}</DlRow>
          {(group as any).designer_name && <DlRow label="Designer">{(group as any).designer_name}</DlRow>}
          {(group as any).technical_designer_name && <DlRow label="Tech Designer">{(group as any).technical_designer_name}</DlRow>}
          {(group as any).freelancer_name && <DlRow label="Freelancer">{(group as any).freelancer_name}</DlRow>}
        </dl>
      </div>

      {/* Designer conflict warning */}
      {(group as any).designer_conflict && (
        <div className="rounded-md border border-[hsl(var(--warning)/0.5)] bg-[hsl(var(--warning)/0.08)] px-3 py-2">
          <p className="text-[11px] text-[hsl(var(--warning))] font-semibold">Designer Conflict</p>
          <p className="text-[11px] text-muted-foreground leading-relaxed mt-0.5">
            Files in this group have different designer names. Review individual files to resolve.
          </p>
        </div>
      )}

      {/* Workflow status editable */}
      {detailAsset && (
        <div>
          <SectionLabel>Workflow</SectionLabel>
          <Select
            value={detailAsset.workflow_status ?? "other"}
            onValueChange={(v) => updateAsset.mutate({ workflow_status: v })}
          >
            <SelectTrigger className="h-8 text-[13px] w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Constants.public.Enums.workflow_status.map((ws) => (
                <SelectItem key={ws} value={ws} className="capitalize text-xs">
                  {ws.replace(/_/g, " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* LOCATION */}
      {detailAsset && (
        <LocationSection
          detailAsset={detailAsset}
          nasConfig={nasConfig}
          paths={paths}
          handleCopyPath={handleCopyPath}
        />
      )}

      {/* TAGS */}
      {detailAsset && (
        <TagsSection
          detailAsset={detailAsset}
          isAdmin={isAdmin}
          effective={effective}
          effectiveLoading={effectiveLoading}
          tagBusy={tagBusy}
          handleTagAction={handleTagAction}
          syncingTags={syncingTags}
          handleRefreshGroupMetadata={handleRefreshGroupMetadata}
        />
      )}

      {/* GROUP ARTWORK SUMMARY — a product-level fact, distinct from
          the per-file AI analysis directly below it. */}
      {(group as { group_ai_description?: string | null }).group_ai_description && (
        <div>
          <SectionLabel>
            <span
              className="flex items-center gap-1.5"
              title={`Source: ${(group as { group_ai_description_source?: string | null }).group_ai_description_source ?? "unknown"}${
                (group as { group_ai_description_model?: string | null }).group_ai_description_model
                  ? ` · Model: ${(group as { group_ai_description_model?: string | null }).group_ai_description_model}`
                  : ""
              }`}
            >
              <Layers className="h-3 w-3" /> Group Artwork Summary
            </span>
          </SectionLabel>
          <p className="text-[12px] text-foreground/80 leading-relaxed">
            {(group as { group_ai_description?: string | null }).group_ai_description}
          </p>
          <p className="text-[10px] text-muted-foreground mt-1">
            Describes the whole product, built from several representative files. It is not a
            description of the file selected above.
          </p>
        </div>
      )}

      {/* AI ANALYSIS */}
      {detailAsset && <AiAnalysisSection detailAsset={detailAsset} aiTagging={aiTagging} handleAiTag={handleAiTag} />}

      {/* FILE DATES */}
      {detailAsset && (
        <div>
          <SectionLabel><span className="flex items-center gap-1.5"><Clock className="h-3 w-3" /> File Dates</span></SectionLabel>
          <dl className="space-y-0.5">
            <DlRow label="Modified">{format(new Date(detailAsset.modified_at), "MMM d, yyyy HH:mm")}</DlRow>
            <DlRow label="Created">{detailAsset.file_created_at ? format(new Date(detailAsset.file_created_at), "MMM d, yyyy HH:mm") : null}</DlRow>
          </dl>
          <div className="mt-2 pt-2 border-t border-[var(--pd-border,hsl(var(--border)/0.5))]">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground/60 mb-1">DAM Internal</p>
            <dl className="space-y-0.5">
              <DlRow label="Ingested">{detailAsset.ingested_at ? format(new Date(detailAsset.ingested_at), "MMM d, yyyy HH:mm") : null}</DlRow>
              <DlRow label="Last Scanned">{detailAsset.last_seen_at ? format(new Date(detailAsset.last_seen_at), "MMM d, yyyy HH:mm") : null}</DlRow>
              <DlRow label="AI Tagged">{(detailAsset as any).ai_tagged_at ? format(new Date((detailAsset as any).ai_tagged_at), "MMM d, yyyy HH:mm") : "Not tagged"}</DlRow>
            </dl>
          </div>
        </div>
      )}

      {/* PRODUCTION POs */}
      <ProductionOrdersSection
        group={group}
        productionOrders={productionOrders}
        productionOrdersFailed={productionOrdersFailed}
        productionOrdersPending={productionOrdersPending}
        refetchProductionOrders={refetchProductionOrders}
      />

      {/* STYLE GUIDE SOURCES */}
      {group.is_licensed && (
        <StyleGuideSourcesSection
          group={group}
          sourceFiles={sourceFiles}
          sourceFilesFailed={sourceFilesFailed}
          sourceFilesPending={sourceFilesPending}
          styleGuideLinks={styleGuideLinks}
          styleGuideLinksFailed={styleGuideLinksFailed}
          styleGuideLinksPending={styleGuideLinksPending}
        />
      )}

      {/* PRODUCT DETAILS (rich-PDF extraction) */}
      <RichProductDetails rich={group.rich_metadata} />

      {/* FOLDER PATH */}
      <div>
        <SectionLabel><span className="flex items-center gap-1.5"><HardDrive className="h-3 w-3" /> Folder</span></SectionLabel>
        <div className="rounded-lg border border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface-2,hsl(var(--muted)/0.3))] p-2.5">
          <p
            className="font-mono text-[11.5px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]"
            style={{ wordBreak: "break-all" }}
          >
            {group.folder_path}
          </p>
        </div>
      </div>

      {/* ALTERNATIVE IMAGES */}
      <FindAlternativeImages group={group} onIngested={handleImagesIngested} />
    </div>
  );
}

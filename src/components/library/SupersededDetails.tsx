import { Button } from "@/components/ui/button";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import {
  useLinkedAsset, useSupersededCorrection, useSupersededLabelOn, type SupersededLabel,
} from "@/hooks/useSupersededLabels";
import { getAssetDisplayName } from "@/lib/path-utils";
import type { Asset } from "@/types/assets";

const DESIGN_FILE_TYPES = ["ai", "psd", "pdf"];

interface Props {
  asset: Asset;
  label: SupersededLabel | undefined;
  /** False while the labels load and after a failure: then nobody knows what to correct. */
  ready: boolean;
  onOpenAsset?: (assetId: string) => void;
}

/** File panel only (#2748): why the file is Superseded, the newer file, and the administrator's correction. */
export default function SupersededDetails({ asset, label, ready, onOpenAsset }: Props) {
  const { isAdmin } = useIsAdmin();
  const canCorrect = isAdmin && ready && (!!label || DESIGN_FILE_TYPES.includes(asset.file_type));
  const labelOn = useSupersededLabelOn(canCorrect);
  const showButton = canCorrect && labelOn;
  if (!label?.superseded && !showButton) return null;

  return (
    <div className="mt-1.5 flex items-center gap-x-2 gap-y-1 flex-wrap text-xs" style={{ color: "var(--pd-fg-muted)" }}>
      {label?.superseded && <ReasonLine label={label} onOpenAsset={onOpenAsset} />}
      {showButton && <CorrectionButton key={asset.id} assetId={asset.id} label={label} />}
    </div>
  );
}

function ReasonLine({ label, onOpenAsset }: { label: SupersededLabel; onOpenAsset?: (assetId: string) => void }) {
  const { data: newer } = useLinkedAsset(label.newerAssetId);
  if (newer) {
    const name = getAssetDisplayName(newer);
    return (
      <p className="min-w-0 break-all">
        A newer version exists:{" "}
        {onOpenAsset ? (
          <button
            type="button"
            className="text-left font-mono font-semibold underline underline-offset-2 hover:no-underline"
            style={{ color: "var(--pd-fg)" }}
            onClick={() => onOpenAsset(newer.id)}
          >
            {name}
          </button>
        ) : (
          <span className="font-mono">{name}</span>
        )}
      </p>
    );
  }
  if (label.corrected) return <p>Marked by a person</p>;
  // `newer` is null only when the newer file is gone; then the folder is still a true reason.
  const newerIsGone = !label.newerAssetId || newer === null;
  if (label.reason === "folder" && newerIsGone) return <p>This file is in an OLD folder</p>;
  return <p>A newer version exists</p>;
}

function CorrectionButton({ assetId, label }: { assetId: string; label: SupersededLabel | undefined }) {
  const correction = useSupersededCorrection(assetId);
  let text = "Mark as superseded";
  let next: boolean | null = true;
  if (label?.corrected) [text, next] = ["Undo correction", null];
  else if (label?.superseded) [text, next] = ["Not superseded", false];
  return (
    <Button
      size="sm"
      variant="outline"
      className="h-6 px-2 text-[11px]"
      disabled={correction.isPending}
      onClick={() => correction.mutate(next)}
    >
      {text}
    </Button>
  );
}

import { useRef, useState } from "react";
import { ScanSearch } from "lucide-react";
import ImageSimilarityResults, { type ImageSimilarityPhase } from "./ImageSimilarityResults";

interface ImageSimilarityPanelProps {
  compact: boolean;
  phase: ImageSimilarityPhase | null;
  onFile: (file: File) => void;
  onClose: () => void;
}

export default function ImageSimilarityPanel({ compact, phase, onFile, onClose }: ImageSimilarityPanelProps) {
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = e.dataTransfer.files?.[0];
          if (file) onFile(file);
        }}
        onClick={() => fileRef.current?.click()}
        style={{
          borderBottom: "1px solid var(--pd-border)",
          background: dragOver ? "var(--pd-accent-soft)" : "var(--pd-surface)",
          padding: compact ? "10px 12px" : "14px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "8px",
          cursor: "pointer",
          borderLeft: "none",
          borderRight: "none",
          borderTop: dragOver ? "2px dashed var(--pd-accent)" : "none",
          fontSize: "13px",
          color: "var(--pd-fg-muted)",
        }}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/bmp"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = "";
          }}
        />
        <ScanSearch style={{ width: 15, height: 15, flexShrink: 0 }} />
        Drop an image here or click to browse — matches at 90%+ appear below
      </div>

      {phase && <ImageSimilarityResults phase={phase} onClose={onClose} />}
    </>
  );
}

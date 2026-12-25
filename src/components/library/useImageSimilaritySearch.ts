import { useEffect, useRef, useState } from "react";
import type { ImageSimilarityPhase } from "./ImageSimilarityResults";
import {
  fetchImageSimQueryStatus,
  fileToBase64,
  getImageSimEnabled,
  IMAGE_SIM_UI_POLL_MAX_MS,
  IMAGE_SIM_UI_POLL_MS,
  searchByImageBase64,
} from "@/lib/image-similarity";

// image similarity (upload → find same artwork; issue #486)
export function useImageSimilaritySearch() {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<ImageSimilarityPhase | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let alive = true;
    getImageSimEnabled().then((flag) => {
      if (alive) setEnabled(flag);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
  }, []);

  const startSimPolling = (queryJobId: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    const startedAt = Date.now();
    setPhase({ kind: "pending", sinceMs: startedAt });
    pollRef.current = setInterval(async () => {
      if (Date.now() - startedAt > IMAGE_SIM_UI_POLL_MAX_MS) {
        if (pollRef.current) clearInterval(pollRef.current);
        setPhase({ kind: "error", message: "The embed worker did not finish in time. Please try again." });
        return;
      }
      try {
        const response = await fetchImageSimQueryStatus(queryJobId);
        if (response.status === "ok") {
          if (pollRef.current) clearInterval(pollRef.current);
          setPhase({
            kind: "done",
            matches: response.matches ?? [],
            floor: response.floor ?? 0.9,
            truncated: Boolean(response.truncated),
          });
        } else if (response.status === "rejected") {
          if (pollRef.current) clearInterval(pollRef.current);
          setPhase({ kind: "rejected", reason: response.reason });
        } else if (response.status === "disabled" || response.status === "unavailable") {
          if (pollRef.current) clearInterval(pollRef.current);
          setPhase({ kind: "unavailable", reason: response.reason });
        }
        // pending: keep polling
      } catch {
        // transient poll failure: keep polling until the budget expires
      }
    }, IMAGE_SIM_UI_POLL_MS);
  };

  const runSearch = async (file: File) => {
    if (file.size > 15 * 1024 * 1024) {
      setPhase({ kind: "error", message: "Image is larger than 15 MB." });
      return;
    }
    if (pollRef.current) clearInterval(pollRef.current);
    setPhase({ kind: "uploading" });
    try {
      const base64 = await fileToBase64(file);
      const response = await searchByImageBase64(base64);
      if (response.status === "ok") {
        setPhase({
          kind: "done",
          matches: response.matches ?? [],
          floor: response.floor ?? 0.9,
          truncated: Boolean(response.truncated),
        });
      } else if (response.status === "pending" && response.query_job_id) {
        startSimPolling(response.query_job_id);
      } else if (response.status === "rejected") {
        setPhase({ kind: "rejected", reason: response.reason });
      } else if (response.status === "unavailable") {
        setPhase({ kind: "unavailable", reason: response.reason });
      } else {
        setPhase({ kind: "error", message: "Image similarity is disabled." });
      }
    } catch (error) {
      setPhase({ kind: "error", message: error instanceof Error ? error.message : "Upload failed." });
    }
  };

  const openPanel = () => setOpen(true);

  const closePanel = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    setOpen(false);
    setPhase(null);
  };

  return { enabled, open, phase, openPanel, closePanel, runSearch };
}

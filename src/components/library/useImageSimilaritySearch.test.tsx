import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getImageSimEnabled: vi.fn(),
  fetchImageSimQueryStatus: vi.fn(),
  fileToBase64: vi.fn(),
  searchByImageBase64: vi.fn(),
}));

// Real poll timings from src/lib/image-similarity.ts; the module itself is
// replaced so the Supabase client never loads.
vi.mock("@/lib/image-similarity", () => ({
  IMAGE_SIM_UI_POLL_MS: 2_000,
  IMAGE_SIM_UI_POLL_MAX_MS: 90_000,
  getImageSimEnabled: api.getImageSimEnabled,
  fetchImageSimQueryStatus: api.fetchImageSimQueryStatus,
  fileToBase64: api.fileToBase64,
  searchByImageBase64: api.searchByImageBase64,
}));

import { useImageSimilaritySearch } from "./useImageSimilaritySearch";

const MB = 1024 * 1024;

function imageFile(name = "art.jpg"): File {
  return new File(["x"], name, { type: "image/jpeg" });
}

function bigFile(): File {
  const file = imageFile("huge.jpg");
  Object.defineProperty(file, "size", { value: 15 * MB + 1 });
  return file;
}

const match = {
  filename: "a.psd",
  relative_path: "x/a.psd",
  thumbnail_url: "https://example.test/a.jpg",
  combined_pct: 95,
};

async function mountEnabled() {
  const hook = renderHook(() => useImageSimilaritySearch());
  // flush the getImageSimEnabled() promise from the mount effect
  await act(async () => {});
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  api.getImageSimEnabled.mockResolvedValue(true);
  api.fileToBase64.mockResolvedValue("base64");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useImageSimilaritySearch", () => {
  it("reports enabled false when the feature flag is off", async () => {
    api.getImageSimEnabled.mockResolvedValue(false);
    const { result } = await mountEnabled();
    expect(result.current.enabled).toBe(false);
  });

  it("rejects a file over 15 MB without uploading it", async () => {
    const { result } = await mountEnabled();
    act(() => result.current.openPanel());

    await act(async () => {
      await result.current.runSearch(bigFile());
    });

    expect(api.searchByImageBase64).not.toHaveBeenCalled();
    expect(result.current.phase).toEqual({ kind: "error", message: "Image is larger than 15 MB." });
  });

  it("shows done with the default floor and not truncated when the first answer is ok", async () => {
    api.searchByImageBase64.mockResolvedValue({ status: "ok", matches: [match] });
    const { result } = await mountEnabled();

    await act(async () => {
      await result.current.runSearch(imageFile());
    });

    expect(result.current.phase).toEqual({ kind: "done", matches: [match], floor: 0.9, truncated: false });
  });

  it("polls a pending job until it is done, then stops polling", async () => {
    api.searchByImageBase64.mockResolvedValue({ status: "pending", query_job_id: "job-1" });
    api.fetchImageSimQueryStatus
      .mockResolvedValueOnce({ status: "pending" })
      .mockResolvedValueOnce({ status: "ok", matches: [match], floor: 0.85, truncated: true });
    const { result } = await mountEnabled();

    await act(async () => {
      await result.current.runSearch(imageFile());
    });
    expect(result.current.phase).toEqual({ kind: "pending", sinceMs: expect.any(Number) });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(result.current.phase?.kind).toBe("pending");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(result.current.phase).toEqual({ kind: "done", matches: [match], floor: 0.85, truncated: true });
    expect(api.fetchImageSimQueryStatus).toHaveBeenCalledTimes(2);
    expect(api.fetchImageSimQueryStatus).toHaveBeenCalledWith("job-1");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(api.fetchImageSimQueryStatus).toHaveBeenCalledTimes(2);
  });

  it("shows rejected with the reason when the picture is rejected", async () => {
    api.searchByImageBase64.mockResolvedValue({ status: "rejected", reason: "Not a picture of artwork" });
    const { result } = await mountEnabled();

    await act(async () => {
      await result.current.runSearch(imageFile());
    });

    expect(result.current.phase).toEqual({ kind: "rejected", reason: "Not a picture of artwork" });
  });

  it("shows unavailable with the reason when the search is unavailable", async () => {
    api.searchByImageBase64.mockResolvedValue({ status: "unavailable", reason: "No worker connected" });
    const { result } = await mountEnabled();

    await act(async () => {
      await result.current.runSearch(imageFile());
    });

    expect(result.current.phase).toEqual({ kind: "unavailable", reason: "No worker connected" });
  });

  it("gives up with the exact message after 90 seconds and stops polling", async () => {
    api.searchByImageBase64.mockResolvedValue({ status: "pending", query_job_id: "job-slow" });
    api.fetchImageSimQueryStatus.mockResolvedValue({ status: "pending" });
    const { result } = await mountEnabled();

    await act(async () => {
      await result.current.runSearch(imageFile());
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(92_000);
    });

    expect(result.current.phase).toEqual({
      kind: "error",
      message: "The embed worker did not finish in time. Please try again.",
    });
    const callsAtTimeout = api.fetchImageSimQueryStatus.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(api.fetchImageSimQueryStatus).toHaveBeenCalledTimes(callsAtTimeout);
  });

  it("keeps polling after a poll that throws", async () => {
    api.searchByImageBase64.mockResolvedValue({ status: "pending", query_job_id: "job-2" });
    api.fetchImageSimQueryStatus
      .mockRejectedValueOnce(new Error("network blip"))
      .mockResolvedValueOnce({ status: "ok", matches: [], floor: 0.9, truncated: false });
    const { result } = await mountEnabled();

    await act(async () => {
      await result.current.runSearch(imageFile());
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(result.current.phase?.kind).toBe("pending");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(result.current.phase).toEqual({ kind: "done", matches: [], floor: 0.9, truncated: false });
    expect(api.fetchImageSimQueryStatus).toHaveBeenCalledTimes(2);
  });

  it("clears the phase and stops polling when the panel is closed while waiting", async () => {
    api.searchByImageBase64.mockResolvedValue({ status: "pending", query_job_id: "job-3" });
    api.fetchImageSimQueryStatus.mockResolvedValue({ status: "pending" });
    const { result } = await mountEnabled();
    act(() => result.current.openPanel());

    await act(async () => {
      await result.current.runSearch(imageFile());
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(api.fetchImageSimQueryStatus).toHaveBeenCalledTimes(1);

    act(() => result.current.closePanel());
    expect(result.current.phase).toBeNull();
    expect(result.current.open).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(api.fetchImageSimQueryStatus).toHaveBeenCalledTimes(1);
  });
});

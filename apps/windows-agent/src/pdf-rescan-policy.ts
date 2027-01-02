export const RESCAN_SIZE_LIMIT_BYTES = 1024 * 1024 * 1024;
export const RESCAN_SIZE_ERROR = "file_over_1gb";

export function rescanBatchShouldStop(results: ReadonlyArray<{ extraction_error?: string | null }>): boolean {
  return results.length > 1 && results.every(
    ({ extraction_error }) => extraction_error && extraction_error !== RESCAN_SIZE_ERROR,
  );
}

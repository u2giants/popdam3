export interface SearchEmbeddingHealth {
  corpus: string;
  pending: number;
  errored: number;
  last_write: string | null;
  minutes_since_last_write: number | null;
  /** Decided by the database (work waiting, nothing indexed for two hours). Never recomputed here. */
  stale: boolean;
}

/** PostgREST may send bigint/numeric columns as numbers or as strings. */
function count(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Rows of get_search_embedding_health, or null when any part of the answer is missing or malformed. */
export function parseSearchEmbeddingHealth(value: unknown): SearchEmbeddingHealth[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const rows: SearchEmbeddingHealth[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    const { corpus, stale } = row;
    const lastWrite = row.last_write as string | null;
    const pending = count(row.pending);
    const errored = count(row.errored);
    const minutes = row.minutes_since_last_write === null ? null : count(row.minutes_since_last_write);
    if (typeof corpus !== "string" || !corpus.trim() || pending === null || errored === null) return null;
    if (row.minutes_since_last_write !== null && minutes === null) return null;
    if (lastWrite !== null && typeof lastWrite !== "string") return null;
    if (lastWrite !== null && Number.isNaN(Date.parse(lastWrite))) return null;
    if (typeof stale !== "boolean") return null;
    rows.push({ corpus, pending, errored, last_write: lastWrite, minutes_since_last_write: minutes, stale });
  }
  return rows;
}

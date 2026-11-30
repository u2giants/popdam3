// Read-only production catalog queries go to the Supabase Management API.
// A dropped connection ("fetch failed": reset, DNS blip, TLS drop) raises
// before any response exists, so the query is retried a bounded number of
// times. Only network-level failures and 429/5xx responses are retried; a
// refusal (4xx) or a changed envelope is never retried. Safe because every
// caller sends read_only:true inside BEGIN READ ONLY ... ROLLBACK.
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

export async function fetchReadOnlyQuery(url, init, { attempts = 4, baseDelayMs = 2000, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let last;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(30_000) });
      if (!RETRYABLE_STATUS.has(response.status) || attempt === attempts) return response;
      last = Error(`status ${response.status}`);
    } catch (error) {
      const code = error?.cause?.code ?? error?.name ?? 'unknown';
      last = Error(`${error?.message ?? 'fetch error'} (${code})`);
      if (attempt === attempts) throw Error(`${last.message} after ${attempts} attempts`);
    }
    await sleep(baseDelayMs * attempt);
  }
  throw last;
}

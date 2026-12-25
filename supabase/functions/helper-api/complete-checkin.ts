/**
 * Extracted /checkouts/complete-checkin route handler.
 *
 * Kept free of remote `https://` imports so both Deno (via index.ts) and
 * Node/Vitest (complete-checkin.test.ts) can import and execute it directly.
 */

export const VERIFY_FLAG_MS = 30 * 60 * 1000; // T1: 30 minutes
export const VERIFY_RESOLVE_MS = 2 * 60 * 60 * 1000; // T2: 2 hours

export interface DbError {
  message: string;
}

/** The checkout this route reads; must match the columns it selects. */
export interface CompleteCheckinRead {
  data: {
    id: string;
    asset_id: string;
    status: string;
    source_hash: string | null;
    checkin_hash: string | null;
  } | null;
  error: DbError | null;
}

export interface CompleteCheckinUpdateChain {
  eq(column: string, value: unknown): PromiseLike<{ error: DbError | null }>;
}

export interface CompleteCheckinDb {
  from(table: string): {
    // The real client's filter type is too deep for the compiler to compare here,
    // so the result is typed where it is read (CompleteCheckinRead).
    select(columns: string): any;
    update(patch: Record<string, unknown>): CompleteCheckinUpdateChain;
  };
}

export interface CompleteCheckinDeps<TDb extends CompleteCheckinDb = CompleteCheckinDb> {
  requireDamCaller: (req: Request) => Promise<{ userId: string } | Response>;
  serviceClient: () => TDb;
  isCheckinVerificationEnabled: (db: TDb) => Promise<boolean>;
  now?: () => number;
  json?: (data: unknown, status?: number) => Response;
  err?: (message: string, status?: number) => Response;
  verifyFlagMs?: number;
  verifyResolveMs?: number;
}

function defaultJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function defaultErr(message: string, status = 400): Response {
  return defaultJson({ ok: false, error: message }, status);
}

export function makeCompleteCheckin<TDb extends CompleteCheckinDb = CompleteCheckinDb>(
  deps: CompleteCheckinDeps<TDb>,
): (req: Request) => Promise<Response> {
  const {
    requireDamCaller,
    serviceClient,
    isCheckinVerificationEnabled,
    now = () => Date.now(),
    json = defaultJson,
    err = defaultErr,
    verifyFlagMs = VERIFY_FLAG_MS,
    verifyResolveMs = VERIFY_RESOLVE_MS,
  } = deps;

  return async function handleCompleteCheckin(req: Request): Promise<Response> {
    const caller = await requireDamCaller(req);
    if (caller instanceof Response) return caller;
    const { userId } = caller;

    const body = await req.json();
    const {
      checkout_id,
      final_hash,
      final_quick_hash,
      final_size,
      upload_method,
      synology_upload_user,
      source_provider,
      source_version,
    } = body;
    if (!checkout_id) return err("checkout_id required");

    const db = serviceClient();

    const { data: checkout, error: loadErr }: CompleteCheckinRead = await db
      .from("asset_checkouts")
      .select("id, asset_id, status, source_hash, checkin_hash")
      .eq("id", checkout_id)
      .eq("user_id", userId)
      .maybeSingle();

    if (loadErr) return err(loadErr.message, 500);
    if (!checkout) return err("Checkout not found", 404);

    // Idempotent retry: the helper keeps its job until this route confirms a
    // durable save, so a retry after a lost/ambiguous response must succeed
    // from stored state regardless of the current verification flag value.
    const sameUpload = !!final_hash && checkout.checkin_hash === final_hash;
    if (sameUpload && checkout.status === "complete") {
      return json({ ok: true, checkout_id, status: "complete" });
    }
    if (sameUpload && checkout.status === "verifying") {
      return json({ ok: true, checkout_id, status: "verifying" });
    }
    if (!["checkin_queued", "uploading", "verifying"].includes(checkout.status)) {
      return err(`Checkout is in status '${checkout.status}', cannot complete`, 409);
    }

    const useVerification = source_provider === "seafile" && await isCheckinVerificationEnabled(db);

    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();

    // Seafile-sourced check-ins take an extra hop to reach the NYC Synology, so the
    // helper's HTTP upload returning does NOT prove the fully-synced file landed
    // intact. Park them in 'verifying' (lock stays held — 'verifying' is in the
    // one-active-per-asset index) until the bridge agent on the Synology confirms
    // receipt. The helper's post-upload full hash/size become the EXPECTED values
    // the agent will match against; the asset's quick_hash is NOT updated until the
    // file is confirmed. Synology direct uploads complete immediately as before.
    if (useVerification) {
      const { error: verifyErr } = await db.from("asset_checkouts").update({
        status: "verifying",
        checkin_hash: final_hash ?? null, // full content hash (forensic record)
        expected_quick_hash: final_quick_hash ?? null, // what the bridge agent verifies against
        checkin_size: final_size ?? null,
        upload_method: upload_method ?? null,
        synology_upload_user: synology_upload_user ?? null,
        source_provider,
        source_version: source_version ?? null,
        verify_attempts: 0,
        verify_deadline_at: new Date(nowMs + verifyFlagMs).toISOString(),
        verify_resolve_at: new Date(nowMs + verifyResolveMs).toISOString(),
        verify_last_attempt_at: null,
        verify_failed_at: null,
        verify_error: null,
        verified_at: null,
        final_hash: null,
        final_size: null,
        redrive_count: 0,
        redrive_requested: false,
        resolution: null,
      }).eq("id", checkout_id);
      if (verifyErr) return err(`Check-in not saved: ${verifyErr.message}`, 500);

      return json({ ok: true, checkout_id, status: "verifying" });
    }

    // Update asset quick_hash and file_size FIRST. assets.quick_hash stores the
    // project quick-hash, not the forensic full SHA-256 kept in checkin_hash.
    // Writing the asset before releasing the checkout means a failure here leaves
    // the checkout in a retryable status; the helper keeps its job and retries.
    if (final_quick_hash || final_size) {
      const assetUpdate: Record<string, unknown> = { updated_at: nowIso };
      if (final_quick_hash) assetUpdate.quick_hash = final_quick_hash;
      if (final_size) assetUpdate.file_size = final_size;
      const { error: assetErr } = await db.from("assets").update(assetUpdate).eq("id", checkout.asset_id);
      if (assetErr) return err(`Check-in not saved: ${assetErr.message}`, 500);
    }

    const { error: completeErr } = await db.from("asset_checkouts").update({
      status: "complete",
      checked_in_at: nowIso,
      checkin_hash: final_hash ?? null,
      checkin_size: final_size ?? null,
      upload_method: upload_method ?? null,
      synology_upload_user: synology_upload_user ?? null,
      source_provider: source_provider ?? null,
      source_version: source_version ?? null,
      verify_deadline_at: null,
      verify_resolve_at: null,
      expected_quick_hash: null,
    }).eq("id", checkout_id);
    if (completeErr) return err(`Check-in not saved: ${completeErr.message}`, 500);

    return json({ ok: true, checkout_id, status: "complete" });
  };
}

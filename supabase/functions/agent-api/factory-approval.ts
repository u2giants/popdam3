import type { err, json } from "../_shared/http.ts";
import type { serviceClient } from "../_shared/service-client.ts";
import { classifySignError, isSupportedProgram, isWindowsAgent, sanitizeCompletion } from "../_shared/factory-approval-payload.ts";

// ── Route: claim/complete factory approval form OCR (shared-db#7070) ─────────
// Disney FAMA and NBCU LMS PDFs uploaded in DesignFlow; the Windows agent reads them with Indra.

type RouteDeps = { serviceClient: typeof serviceClient; json: typeof json; err: typeof err };

async function recordFactoryFormFailure(db: ReturnType<typeof serviceClient>, formId: string, error: string) {
  const { error: rpcErr } = await db.schema("core").rpc("record_factory_approval_form_ocr", {
    p_form_id: formId,
    p_ocr_text: null,
    p_name: null,
    p_number: null,
    p_expires_on: null,
    p_error: error.slice(0, 500),
    p_engine: "indra",
  });
  if (rpcErr) console.error(`[agent-api] factory form ${formId} failure not recorded: ${rpcErr.message}`);
}

export async function handleClaimFactoryApprovalForms(
  body: Record<string, unknown>,
  agentId: string,
  agentType: string,
  { serviceClient, json, err }: RouteDeps,
) {
  if (!isWindowsAgent(agentType)) return err("factory approval forms are read by the Windows render agent only", 403);
  const db = serviceClient();
  const limit = Math.min(Math.max(Number(body.limit ?? 10) || 10, 1), 10);
  const { data, error } = await db.schema("core").rpc("claim_factory_approval_form_ocr", { p_limit: limit });
  if (error) return err(`claim_factory_approval_form_ocr failed: ${error.message}`, 500);
  const rows =
    (data as Array<{ id: string; program: string; storage_bucket: string; storage_path: string; file_name: string | null; ocr_attempts: number | null }>) ?? [];
  const forms = [];
  for (const r of rows) {
    const attempts = Number(r.ocr_attempts) || 1;
    try {
      if (!isSupportedProgram(r.program)) {
        await recordFactoryFormFailure(db, r.id, `unsupported program ${String(r.program).slice(0, 40)}`);
        continue;
      }
      let signedUrl: string | null = null;
      let signMessage = "no signed url";
      try {
        const { data: signed, error: signErr } = await db.storage.from(r.storage_bucket || "factory-approval-forms")
          .createSignedUrl(r.storage_path, 1800);
        signedUrl = signed?.signedUrl ?? null;
        if (signErr) signMessage = signErr.message;
      } catch (e) {
        signMessage = String((e as Error)?.message ?? e);
      }
      if (!signedUrl) {
        if (classifySignError(signMessage, attempts) === "permanent") {
          await recordFactoryFormFailure(db, r.id, `storage: ${signMessage}`);
        } else {
          console.warn(`[agent-api] factory form ${r.id} sign failed (attempt ${attempts}, will retry): ${signMessage}`);
        }
        continue;
      }
      forms.push({ id: r.id, program: r.program, file_name: r.file_name, download_url: signedUrl, attempts });
    } catch (e) {
      // Leave the row for the 30-minute lease; never drop the rest of the batch.
      console.warn(`[agent-api] factory form ${r.id} claim step failed: ${String((e as Error)?.message ?? e)}`);
    }
  }
  console.log(`[agent-api] claim-factory-approval-forms agent=${agentId} claimed=${rows.length} delivered=${forms.length}`);
  return json({ ok: true, forms });
}

export async function handleCompleteFactoryApprovalForm(
  body: Record<string, unknown>,
  agentId: string,
  agentType: string,
  { serviceClient, json, err }: RouteDeps,
) {
  if (!isWindowsAgent(agentType)) return err("factory approval forms are read by the Windows render agent only", 403);
  const db = serviceClient();
  const c = sanitizeCompletion(body);
  if (!c.formId) return err("form_id required", 400);
  const { error } = await db.schema("core").rpc("record_factory_approval_form_ocr", {
    p_form_id: c.formId,
    p_ocr_text: c.ocrText,
    p_name: c.name,
    p_number: c.number,
    p_expires_on: c.expiresOn,
    p_error: c.error,
    p_engine: "indra",
    p_issued_on: c.issuedOn,
    p_form_reference: c.formReference,
    p_aliases: c.aliases,
  });
  if (error) return err(`record_factory_approval_form_ocr failed: ${error.message}`, 500);
  console.log(`[agent-api] complete-factory-approval-form agent=${agentId} form=${c.formId} ${c.error ? "failed" : "done"}`);
  return json({ ok: true });
}

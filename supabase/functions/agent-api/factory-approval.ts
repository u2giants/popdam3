import type { ClaimFactoryApprovalFormsReply, OkReply } from "../_shared/agent-contract.ts";
import type { err, json } from "../_shared/http.ts";
import { type CoreRpcArgs, orNull } from "../_shared/db-values.ts";
import type { TypedClient } from "../_shared/typed-client.ts";
import { classifySignError, isSupportedProgram, isWindowsAgent, sanitizeCompletion } from "../_shared/factory-approval-payload.ts";

// ── Route: claim/complete factory approval form OCR (shared-db#7070) ─────────
// Disney FAMA and NBCU LMS PDFs uploaded in DesignFlow; the Windows agent reads them with Indra.

type RouteDeps = { serviceClient: () => TypedClient; json: typeof json; err: typeof err };

async function recordFactoryFormFailure(db: TypedClient, formId: string, error: string) {
  const { error: rpcErr } = await db.schema("core").rpc(
    "record_factory_approval_form_ocr",
    {
      p_form_id: formId,
      p_ocr_text: orNull<string>(null),
      p_name: orNull<string>(null),
      p_number: orNull<string>(null),
      p_expires_on: orNull<string>(null),
      p_error: error.slice(0, 500),
      p_engine: "indra",
    } satisfies CoreRpcArgs<"record_factory_approval_form_ocr">,
  );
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
  const rows = data ?? [];
  const forms: ClaimFactoryApprovalFormsReply["forms"] = [];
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
  return json<ClaimFactoryApprovalFormsReply>({ ok: true, forms });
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
  const { error } = await db.schema("core").rpc(
    "record_factory_approval_form_ocr",
    {
      p_form_id: c.formId,
      p_ocr_text: orNull(c.ocrText),
      p_name: orNull(c.name),
      p_number: orNull(c.number),
      p_expires_on: orNull(c.expiresOn),
      p_error: orNull(c.error),
      p_engine: "indra",
      p_issued_on: orNull(c.issuedOn),
      p_form_reference: orNull(c.formReference),
      p_aliases: orNull(c.aliases),
    } satisfies CoreRpcArgs<"record_factory_approval_form_ocr">,
  );
  if (error) return err(`record_factory_approval_form_ocr failed: ${error.message}`, 500);
  console.log(`[agent-api] complete-factory-approval-form agent=${agentId} form=${c.formId} ${c.error ? "failed" : "done"}`);
  return json<OkReply>({ ok: true });
}

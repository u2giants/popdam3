/**
 * Test support for operation-loop-trace.test.ts (issue 2058). Drives the real
 * tick() against an in-memory stand-in for the database and the batch provider
 * and records every outside action in order. No request leaves the process.
 */
import { createHash } from "node:crypto";
import type { TestContext } from "node:test";
import { setCentralModelsForTests, setSharedPopdamKeysForTests } from "./shared-ai-config.js";
import type { OpState } from "./types.js";

export const NOW = Date.parse("2026-12-01T12:00:00.000Z");
export const iso = (offsetMs = 0) => new Date(NOW + offsetMs).toISOString();
export const BATCH_MODEL = "openai/fixture:batch";
export const ASSET = "123e4567-e89b-42d3-a456-426614174000";

type Json = Record<string, any>;
type Reply = { status?: number; body: unknown };

export interface World {
  ops: Record<string, OpState>;
  /** Every outside action since the last take(), in order. */
  take(): unknown[];
  advance(ms: number): void;
  /** Return a refusal reason to refuse a save (guarded saves see the reason). */
  refuse?: (key: string, state: OpState) => string | undefined;
  /** Runs after each applied save, e.g. to act as another writer. */
  afterSave?: (key: string) => void;
  /** Stored settings other than the operations record. */
  configs: Json;
  /** True to make a settings read fail. */
  failConfigRead?: (key: string) => boolean;
  /** Replies for handler database functions and table reads; default is no rows. */
  rpc: Record<string, (params: Json) => unknown>;
  tables: Record<string, () => unknown>;
  provider: (method: string) => Reply;
  /** Length of the next submission lease the database issues. */
  leaseMs: number;
}

const isReply = (value: unknown): value is Reply => Boolean(value) && typeof value === "object" && "body" in (value as object);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const proof = (token: string) => createHash("md5").update(token).digest("hex");

/** Exactly what a save changes relative to the stored state, field by field. */
function change(before: Json, offered: Json): Json {
  const set: Json = {};
  for (const [key, value] of Object.entries(offered)) {
    if (same(before[key], value)) continue;
    // The provider job is compared field by field too, so a lost field shows.
    set[key] = key === "external_job" && before[key] && value ? change(before[key], value) : structuredClone(value);
  }
  const dropped = Object.keys(before).filter((key) => !(key in offered));
  return { ...set, ...(dropped.length ? { dropped } : {}) };
}

export function world(t: TestContext, ops: Record<string, OpState>): World {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  t.mock.method(Math, "random", () => 0.5);
  t.mock.method(console, "log", () => undefined);
  t.mock.method(console, "error", () => undefined);
  setSharedPopdamKeysForTests({ openrouter: "fixture-key", anthropic: "fixture-key" });
  setCentralModelsForTests({
    vision_tagging: { primary: BATCH_MODEL },
    erp_classification_batch: { primary: "liquid/d1.3-ultra" },
    rich_pdf_extraction: { primary: "anthropic/claude-haiku-4-5" },
  });
  t.after(() => { setSharedPopdamKeysForTests(null); setCentralModelsForTests(null); });

  let trace: unknown[] = [];
  let receipts = 0;
  const tokens = new Map<string, string>();
  const w: World = {
    ops,
    take: () => { const seen = trace; trace = []; return seen; },
    advance: (ms) => t.mock.timers.tick(ms),
    configs: { AUTO_TAG_NEW_FILES: { enabled: false } },
    rpc: {},
    tables: {},
    provider: () => { throw new Error("unexpected provider request"); },
    leaseMs: 120_000,
  };

  /** The rules of update_bulk_operation that the loop depends on. */
  function save(params: Json): unknown {
    const key = params.p_op_key as string;
    const current = structuredClone(w.ops[key]);
    const offered = structuredClone(params.p_op_state) as OpState;
    const revisioned = params.p_expected_revision !== undefined;
    const job = current.external_job;
    const liveLease = Boolean(job?.lease_expires_at) && Date.parse(job!.lease_expires_at!) > Date.now();
    const claiming = Boolean(params.p_submission_owner);
    const renewal = claiming && liveLease && job?.submission_owner === params.p_submission_owner;
    let refused = w.refuse?.(key, offered);
    if (!refused && params.p_only_if_status && current.status !== params.p_only_if_status) refused = "status_mismatch";
    if (!refused && revisioned && params.p_expected_revision !== (current.state_revision ?? 0)) refused = "revision_conflict";
    if (!refused && claiming && !renewal && liveLease) refused = "lease_held";
    if (!refused && claiming && !renewal && job?.phase === "submitting" && !job.provider_batch_id) refused = "ambiguous_submission";
    const guard = [
      params.p_only_if_status ? `if ${params.p_only_if_status}` : "",
      revisioned ? `rev ${params.p_expected_revision}` : "",
      claiming ? `claim ${params.p_lease_seconds}s` : "",
    ].filter(Boolean).join(", ") || "none";
    trace.push({ save: key, guard, set: change(current, offered), ...(refused ? { refused } : {}) });
    const envelope = (ok: boolean, reason: string, issued = false) => {
      const stored = w.ops[key];
      return {
        ok, reason, operation: stored, state_revision: stored.state_revision ?? 0, lease_receipt_issued: issued,
        lease_token: issued ? tokens.get(key) : null,
        submission_owner: stored.external_job?.submission_owner ?? null,
        lease_expires_at: stored.external_job?.lease_expires_at ?? null,
        provider_batch_id: stored.external_job?.provider_batch_id ?? null,
      };
    };
    if (refused) return revisioned ? envelope(false, refused) : w.ops;
    if (claiming) {
      if (!renewal) tokens.set(key, `receipt-${++receipts}`);
      offered.external_job = {
        ...offered.external_job!, submission_owner: params.p_submission_owner,
        lease_expires_at: new Date(Date.now() + w.leaseMs).toISOString(), lease_proof: proof(tokens.get(key)!),
      };
    }
    if (offered.external_job?.clear_after_reconciliation) delete offered.external_job;
    if (offered.external_job) delete offered.external_job.lease_token;
    w.ops[key] = { ...offered, state_revision: (current.state_revision ?? 0) + 1 };
    w.afterSave?.(key);
    return revisioned ? envelope(true, "saved", claiming && !renewal) : w.ops;
  }

  /** The governed reset of a submission that never produced a provider job. */
  function reset(params: Json): Reply {
    const key = params.p_op_key as string;
    trace.push({ reset: key, rev: params.p_expected_revision, reason: params.p_reason, http: params.p_http_status, receipt: params.p_lease_token });
    const scripted = w.rpc.reset_bulk_operation_submission_lease?.(params);
    if (isReply(scripted)) return scripted;
    const { submission_owner: _owner, lease_expires_at: _expiry, lease_proof: _proof, ...stored } = w.ops[key].external_job!;
    w.ops[key] = {
      ...w.ops[key], state_revision: (w.ops[key].state_revision ?? 0) + 1,
      external_job: {
        ...stored, phase: "prepared", last_definitive_rejection_at: new Date().toISOString(),
        last_definitive_rejection_reason: params.p_reason, last_definitive_rejection_status: params.p_http_status ?? undefined,
      },
    };
    return { body: { ok: true, reason: "reset", operation: w.ops[key], state_revision: w.ops[key].state_revision, lease_receipt_issued: false } };
  }

  const respond = ({ status = 200, body }: Reply) =>
    new Response(JSON.stringify(body ?? null), { status, headers: { "Content-Type": "application/json" } });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? "GET";
    if (url.hostname === "openrouter.ai" && url.pathname.includes("/batches")) {
      trace.push(`provider ${method}`);
      return respond(w.provider(method));
    }
    if (url.hostname !== "localhost") return respond({ status: 503, body: {} });
    const name = url.pathname.split("/").at(-1)!;
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (name === "admin_config") {
      const filter = url.searchParams.get("key") ?? "";
      const keys = filter.startsWith("eq.") ? [filter.slice(3)] : filter.slice(4, -1).split(",");
      if (keys.includes("BULK_OPERATIONS")) trace.push("load");
      if (keys.some((key) => w.failConfigRead?.(key))) return respond({ status: 400, body: { message: "read failed" } });
      const all: Json = { ...w.configs, BULK_OPERATIONS: w.ops };
      return respond({ body: keys.filter((key) => key in all).map((key) => ({ key, value: all[key] })) });
    }
    if (name === "update_bulk_operation") return respond({ body: save(body) });
    if (name === "reset_bulk_operation_submission_lease") return respond(reset(body));
    if (name === "bulk_operation_runs") {
      trace.push({ history: body });
      return respond({ status: 201, body: null });
    }
    if (url.pathname.includes("/rpc/") && w.rpc[name]) {
      trace.push(`${name} from ${body.p_cursor ?? body.p_after_id ?? "start"}`);
      const reply = w.rpc[name](body);
      return respond(isReply(reply) ? reply : { body: reply });
    }
    if (!url.pathname.includes("/rpc/") && w.tables[name]) {
      const reply = w.tables[name]();
      return respond(isReply(reply) ? reply : { body: reply });
    }
    return respond({ body: [] });
  });
  return w;
}

/** A provider job as the database stores it. */
export function job(phase: string, extra: Json = {}): NonNullable<OpState["external_job"]> {
  return {
    version: 1, provider: "openrouter", phase, model: BATCH_MODEL, output_method: "json_schema",
    prepared_at: iso(-60_000), page_cursor: 0, next_cursor: 1, operation_done_after_clear: true,
    items: [{ asset_id: ASSET, custom_id: `a:${ASSET}:json_schema`, status: "prepared" }],
    ...extra,
  } as NonNullable<OpState["external_job"]>;
}

/**
 * Test support, not deployed: runs the real heartbeat from agent-api/index.ts in memory.
 * The test file must mock ./http-server.ts, which Node cannot load.
 */
import { readFileSync } from "node:fs";
import ts from "typescript";
import { agentRecordFailure, changeAgentRecord } from "./agent-metadata.ts";
import { takeCommands } from "./agent-request-commands.ts";
import { okOrThrow, rowOrThrow } from "./db-result.ts";
import { err } from "./http.ts";
import { pickWindowsNasPassword } from "./windows-nas-password.ts";
import { snapshotCommands } from "./snapshot-requests.ts";
import { modelPoolRefusal, unpooledAssignments } from "./model-pool-core.ts";
import { isPdfBackfillAutoRecheckDue, isPopSgPdfRestartDue, pdfBackfillAfterRecheck, pdfBackfillAgentType } from "./pdf-backfill-state.ts";
import { type CentralPoolRow, poolFromCentral } from "./central-pool.ts";
import { pdfVisionModels } from "./pdf-vision-models.ts";

// Execute the real heartbeat against an in-memory Supabase query interface.
// No Deno server, secrets, live database, or source-pattern expectations.
const source = readFileSync(new URL("../agent-api/index.ts", import.meta.url), "utf8");
const heartbeat = source.slice(source.indexOf("function acceptedCommandDeferral"), source.indexOf("// ── Style group assignment helper"));
const moduleState = source.slice(0, source.indexOf("// ── Shared constants"));
const compiled = ts.transpileModule(moduleState + "\n" + heartbeat, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

export interface RunOptions {
  repeats?: number;
  /** Extra stored keys of the agent's record. */
  stored?: Record<string, unknown>;
  /** Database error for the n-th (from 1) read or write of the agent's own record. */
  failRead?: number;
  failWrite?: number;
  missingAgent?: boolean;
  /** Model choices of the POP Admin Portal. */
  central?: { assignments: Array<Record<string, unknown>>; pool: CentralPoolRow[] };
  /** The sample request that waits, and the agent type it names, if any. */
  sample?: { agentType?: string };
  /** The id of the scan request that waits, if any. */
  scan?: string;
  /** Runs right after the n-th write of the record, like another handler changing it then. */
  afterWrite?: (n: number, record: Record<string, unknown>) => void;
}

export async function run(body: Record<string, unknown>, agentType = "windows-render", extraConfig = {}, options: RunOptions = {}) {
  const { repeats = 1, sample = {}, failRead, failWrite, missingAgent, afterWrite } = options;
  let reads = 0, agentWrites = 0;
  const metadata: Record<string, unknown> = {
    trigger_update: true,
    force_restart: true,
    force_apply_update: true,
    force_stop_jobs: true,
    update_requested_by: "admin",
    update_requested_at: "pending",
    ...options.stored,
  };
  const config: Record<string, unknown> = {
    WINDOWS_REPAIR_CODE: "fixture-code",
    WINDOWS_AGENT_NAS_HOST: "fixture-nas",
    ...extraConfig,
  };
  const writes: Array<{ table: string; action: string; payload?: any; filters: Record<string, unknown> }> = [];
  const db = {
    // Behaves like the shared-db function: named keys only, JSON in and out.
    rpc: async (name: string, args?: any) => {
      if (name === "claim_agent_requests") {
        writes.push({ table: "agent_requests", action: "claim", payload: args, filters: {} });
        const mayTake = sample && (sample.agentType ? sample.agentType === agentType : args.p_only_if_named.length === 0);
        const taken = mayTake ? [{ request_id: "sample", kind: "PDF_TEXT_SAMPLE", payload: { assets: ["fixture"] }, tries: 1 }] : [];
        const scan = options.scan && args.p_kinds.includes("SCAN") ? [{ request_id: options.scan, kind: "SCAN", payload: {}, tries: 1 }] : [];
        return { data: [...taken, ...scan], error: null };
      }
      if (name !== "agent_registrations_apply_metadata") return { data: null, error: null };
      if (++agentWrites === failWrite) return { data: null, error: { message: "database unavailable" } };
      const payload = JSON.parse(JSON.stringify(args));
      writes.push({ table: "agent_registrations", action: "apply", payload, filters: { id: payload.p_agent_id } });
      for (const key of payload.p_unset) delete metadata[key];
      Object.assign(metadata, payload.p_set);
      const data = structuredClone(metadata);
      afterWrite?.(agentWrites, metadata);
      return { data, error: null };
    },
    from(table: string) {
      let action = "select", payload: any, columns = "", keys: string[] | undefined;
      const filters: Record<string, unknown> = {};
      const query: any = {
        select(value: string) {
          columns = value;
          return query;
        },
        update(value: unknown) {
          action = "update";
          payload = value;
          return query;
        },
        upsert(value: unknown) {
          action = "upsert";
          payload = value;
          return query;
        },
        delete() {
          action = "delete";
          return query;
        },
        eq(key: string, value: unknown) {
          filters[key] = value;
          return query;
        },
        in(key: string, value: string[]) {
          if (key === "key") keys = value;
          return query;
        },
        lt() {
          return query;
        },
        is() {
          return query;
        },
        single() {
          return query;
        },
        maybeSingle() {
          return query;
        },
        then(resolve: (value: unknown) => unknown) {
          if (action !== "select") {
            writes.push({ table, action, payload, filters });
            return Promise.resolve({ error: null }).then(resolve);
          }
          if (table === "agent_registrations" && columns === "metadata") {
            if (++reads === failRead) return Promise.resolve({ data: null, error: { message: "database unavailable" } }).then(resolve);
            if (missingAgent) return Promise.resolve({ data: null, error: null }).then(resolve);
          }
          const data = table === "agent_registrations"
            ? (columns === "metadata" ? { metadata: structuredClone(metadata) } : [])
            : table === "admin_config"
            ? (keys ? Object.entries(config).filter(([key]) => keys!.includes(key)).map(([key, value]) => ({ key, value })) : null)
            : [];
          return Promise.resolve({ data, count: 0, error: null }).then(resolve);
        },
      };
      return query;
    },
  };
  const invoke = new Function(
    "serviceClient",
    "optionalString",
    "json",
    "err",
    "okOrThrow",
    "rowOrThrow",
    "agentRecordFailure",
    "changeAgentRecord",
    "takeCommands",
    "pickWindowsNasPassword",
    "snapshotCommands",
    "getSharedPopdamRuntimeConfig",
    "loadCentralPopdamKeys",
    "centralKeyError",
    "unpooledAssignments",
    "modelPoolRefusal",
    "isPdfBackfillAutoRecheckDue",
    "isPopSgPdfRestartDue",
    "poolFromCentral",
    "pdfVisionModels",
    "pdfBackfillAfterRecheck",
    "pdfBackfillAgentType",
    "Deno",
    `const LOG_TAIL_LINES=50, COUNTER_HISTORY_LIMIT=60, WINDOWS_OFFLINE_MS=300000, REQUEST_AGE_MS=300000, DEFAULT_BATCH_SIZE=20, ADAPTIVE_IDLE_SECONDS=30, ADAPTIVE_ACTIVE_SECONDS=5; ${compiled}; return handleHeartbeat;`,
  )(
    () => db,
    (b: any, k: string) => b[k] ?? null,
    (x: any) => x,
    err,
    okOrThrow,
    rowOrThrow,
    agentRecordFailure,
    changeAgentRecord,
    takeCommands,
    pickWindowsNasPassword,
    snapshotCommands,
    async () => null,
    async () => ({ keys: new Map(), status: {}, updatedAt: {}, runtime: options.central ?? null }),
    (p: string) => `missing ${p}`,
    unpooledAssignments,
    modelPoolRefusal,
    isPdfBackfillAutoRecheckDue,
    isPopSgPdfRestartDue,
    poolFromCentral,
    pdfVisionModels,
    pdfBackfillAfterRecheck,
    pdfBackfillAgentType,
    { env: { get: () => "" } },
  );
  let response;
  for (let i = 0; i < repeats; i++) response = await invoke(body, "fixture-agent", agentType, "fixture");
  return { response, writes, record: metadata };
}

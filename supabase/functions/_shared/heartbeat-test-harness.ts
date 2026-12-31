/**
 * Test support, not deployed: runs the real heartbeat through the real agent-api router,
 * with an in-memory database. No server, secrets, live database or network.
 */
import { vi } from "vitest";
import type { CentralPoolRow } from "./central-pool.ts";

type Handler = (request: Request) => Promise<Response>;
const state = vi.hoisted(() => ({ db: null as unknown, central: null as unknown, handler: null as unknown as Handler }));
vi.mock("./http-server.ts", () => ({ serve: (handler: Handler) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db }));
vi.mock("./shared-ai-config.ts", async (original) => ({
  ...await original<Record<string, unknown>>(),
  loadCentralPopdamKeys: () => Promise.resolve({ keys: new Map(), status: {}, updatedAt: {}, runtime: state.central }),
}));

/** Sends one message to a freshly loaded agent-api that uses this database. */
export async function sendToAgentApi(db: unknown, body: Record<string, unknown>, central: unknown = null, reload = true): Promise<Response> {
  state.db = db;
  state.central = central;
  vi.stubGlobal("Deno", { env: { get: () => "" } });
  if (reload) vi.resetModules();
  await import("../agent-api/index.ts");
  try {
    return await state.handler(
      new Request("http://localhost/functions/v1/agent-api", {
        method: "POST",
        headers: { "x-agent-key": "synthetic-agent-key" },
        body: JSON.stringify(body),
      }),
    );
  } finally {
    vi.unstubAllGlobals();
  }
}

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
  sample?: { agentType?: string } | false;
  /** Any other requests that wait: kind and payload. */
  requests?: Array<[string, Record<string, unknown>]>;
  /** The Windows agents another agent's check-in sees. */
  windowsAgents?: Array<Record<string, unknown>>;
  /** Answers of other database functions, by name. */
  rpcs?: Record<string, unknown>;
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
        const others = (options.requests ?? []).filter(([kind]) => args.p_kinds.includes(kind))
          .map(([kind, payload], i) => ({ request_id: `request-${i}`, kind, payload, tries: 1 }));
        return { data: [...taken, ...scan, ...others], error: null };
      }
      if (name !== "agent_registrations_apply_metadata") return { data: options.rpcs?.[name] ?? null, error: null };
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
            return Promise.resolve({ data: columns ? [{ key: filters.key }] : null, error: null }).then(resolve);
          }
          if (table === "agent_registrations" && columns === "metadata") {
            if (++reads === failRead) return Promise.resolve({ data: null, error: { message: "database unavailable" } }).then(resolve);
            if (missingAgent) return Promise.resolve({ data: null, error: null }).then(resolve);
          }
          const data = table === "agent_registrations"
            ? (columns === "metadata"
              ? { metadata: structuredClone(metadata) }
              : filters.agent_key_hash
              ? { id: "fixture-agent", agent_name: "fixture", agent_type: agentType }
              : options.windowsAgents ?? [])
            : table === "admin_config"
            ? filters.key
              ? (config[filters.key as string] ? { value: config[filters.key as string] } : null)
              : (keys ? Object.entries(config).filter(([key]) => keys!.includes(key)).map(([key, value]) => ({ key, value })) : null)
            : [];
          return Promise.resolve({ data, count: 0, error: null }).then(resolve);
        },
      };
      return query;
    },
  };
  let response: any;
  for (let i = 0; i < repeats; i++) {
    const answer = await sendToAgentApi(db, { ...body, action: "heartbeat" }, options.central, i === 0);
    response = answer.ok ? await answer.json() : { status: answer.status };
  }
  return { response, writes, record: metadata };
}

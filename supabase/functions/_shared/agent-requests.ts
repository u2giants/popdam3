/**
 * Requests to the agents (#2107): the only server file that touches the
 * agent_requests table. Each request keeps its own row. An agent takes it for at
 * most 10 minutes at a time, and a request it never finishes is offered again.
 * The kinds and their rules are rows of agent_request_kinds, in popcre/shared-db.
 *
 * Every function throws when the database reports an error (see db-result.ts).
 */
import { okOrThrow, rowOrThrow } from "./db-result.ts";
import type { Json, TypedClient } from "./typed-client.ts";

// An optional argument may be null; the generated types only know "left out", hence the casts to string and number.
type Db = Pick<TypedClient, "from" | "rpc">;

export interface AgentRequest {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  /** 1 the first time the request is handed out. */
  tries: number;
}

/**
 * The request a message is about. With `tries`, a late message from an earlier try
 * is refused; leave it out only for an agent that does not send it.
 */
type RequestRef = { id: string; tries?: number };

/** A result is stored in one row, so an agent may not send an unlimited one. */
export const MAX_RESULT_CHARACTERS = 2_000_000;

/**
 * Adds a request. `created` is false for a kind that allows one open request at a
 * time and already has one: `id` is then the open request, which is unchanged.
 */
export async function enqueue(
  db: Db,
  kind: string,
  payload: Record<string, unknown>,
  options: { agentType?: string; agentId?: string; requestedBy?: string } = {},
): Promise<{ id: string; created: boolean }> {
  const { data } = okOrThrow(
    await db.rpc("enqueue_agent_request", {
      p_kind: kind,
      p_payload: payload as Json,
      p_target_agent_type: (options.agentType ?? null) as string,
      p_target_agent_id: (options.agentId ?? null) as string,
      p_requested_by: (options.requestedBy ?? null) as string,
    }),
    `the ${kind} request`,
  );
  const [row] = (data ?? []) as Array<{ request_id: string; created: boolean }>;
  if (!row) throw new Error(`Could not save the ${kind} request (no answer from the database).`);
  return { id: row.request_id, created: row.created };
}

/**
 * Takes the oldest waiting request of each kind for this agent. Kinds its type may
 * not take are skipped. `onlyIfNamed` lists kinds it may take only when the request
 * names its agent type.
 */
export async function claimFor(
  db: Db,
  agent: { id: string },
  kinds: string[],
  onlyIfNamed: string[] = [],
): Promise<AgentRequest[]> {
  const rows = rowOrThrow(
    await db.rpc("claim_agent_requests", { p_agent_id: agent.id, p_kinds: kinds, p_only_if_named: onlyIfNamed }),
    "the requests waiting for the agent",
  ) as Array<{ request_id: string; kind: string; payload: Record<string, unknown>; tries: number }> | null;
  return (rows ?? []).map(({ request_id, kind, payload, tries }) => ({ id: request_id, kind, payload, tries }));
}

/** Saves progress and keeps the request with the agent. False: the agent no longer holds it. */
export async function progress(
  db: Db,
  request: RequestRef,
  agent: { id: string },
  value?: Record<string, unknown>,
): Promise<boolean> {
  const { data } = okOrThrow(
    await db.rpc("renew_agent_request", {
      p_request_id: request.id,
      p_agent_id: agent.id,
      p_progress: (value ?? null) as Json,
      p_try: (request.tries ?? null) as number,
    }),
    "the progress of a request",
  );
  return data === true;
}

export type FinishOutcome =
  | { state: "finished" | "already" }
  /** The agent does not hold the request, or its result cannot be stored. */
  | { state: "refused"; reason: string };

function resultProblem(result: unknown): string | null {
  if (typeof result !== "object" || result === null || Array.isArray(result)) return "The agent's result is not an object.";
  if (JSON.stringify(result).length > MAX_RESULT_CHARACTERS) return "The agent's result is too large.";
  return null;
}

/**
 * Ends a request with the agent's result, or with an error. A result that cannot be
 * stored ends the request as failed with the reason, so it is not run again.
 */
export async function finish(
  db: Db,
  request: RequestRef,
  agent: { id: string },
  outcome: { result: unknown } | { error: string },
): Promise<FinishOutcome> {
  const problem = "result" in outcome ? resultProblem(outcome.result) : null;
  const error = "error" in outcome ? outcome.error : problem;
  const { data } = okOrThrow(
    await db.rpc("finish_agent_request", {
      p_request_id: request.id,
      p_agent_id: agent.id,
      p_status: error === null ? "done" : "failed",
      p_result: (error === null && "result" in outcome ? outcome.result : null) as Json,
      p_error: error as string,
      p_try: (request.tries ?? null) as number,
    }),
    "the result of a request",
  );
  if (data !== "finished" && data !== "already") return { state: "refused", reason: "The agent no longer holds this request." };
  return problem ? { state: "refused", reason: problem } : { state: data };
}

/**
 * The request of this kind the agent works on now, or null. For an agent that does
 * not send the request's id; it holds at most one of a kind.
 */
export async function heldBy(db: Db, agent: { id: string }, kind: string): Promise<AgentRequest | null> {
  return rowOrThrow(
    await db.from("agent_requests").select("id, kind, payload, tries")
      .eq("kind", kind).eq("status", "taken").eq("taken_by", agent.id)
      .order("taken_at", { ascending: false }).limit(1).maybeSingle(),
    `the ${kind} request of the agent`,
  ) as AgentRequest | null;
}

export interface AgentRequestStatus {
  id: string;
  /** "waiting" also covers a request whose agent stopped: it is offered again. */
  status: "waiting" | "taken" | "done" | "failed" | "cancelled";
  payload: Record<string, unknown>;
  taken_by: string | null;
  taken_at: string | null;
  progress: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

/** The request of this kind to show on a screen: in work, else the next one waiting, else the last one that ended. */
export async function current(db: Db, kind: string): Promise<AgentRequestStatus | null> {
  const requests = () =>
    db.from("agent_requests")
      .select("id, status, payload, lease_ends_at, taken_by, taken_at, progress, result, error, created_at, finished_at")
      .eq("kind", kind);
  const what = `the ${kind} request`;
  // By name, "taken" comes before "waiting".
  const open = rowOrThrow(
    await requests().in("status", ["taken", "waiting"]).order("status").order("created_at").limit(1).maybeSingle(),
    what,
  ) as (AgentRequestStatus & { lease_ends_at: string }) | null;
  if (open) {
    const { lease_ends_at, ...request } = open;
    const stopped = open.status === "taken" && new Date(lease_ends_at).getTime() <= Date.now();
    return stopped ? { ...request, status: "waiting", taken_by: null, taken_at: null } : request;
  }
  return rowOrThrow(await requests().order("created_at", { ascending: false }).limit(1).maybeSingle(), what) as AgentRequestStatus | null;
}

/** How a request ended: its result, or why it failed or was cancelled. Null while it is open or unknown. */
export async function outcomeOf(db: Db, kind: string, id: string): Promise<{ result: Record<string, unknown> } | { error: string } | null> {
  const request = rowOrThrow(
    await db.from("agent_requests").select("status, result, error").eq("kind", kind).eq("id", id).maybeSingle(),
    `the ${kind} request`,
  ) as Pick<AgentRequestStatus, "status" | "result" | "error"> | null;
  if (!request || request.status === "waiting" || request.status === "taken") return null;
  return request.status === "done" ? { result: request.result ?? {} } : { error: request.error ?? "The request failed." };
}

/** Cancels an open request. False: it had already ended. */
export async function cancel(db: Db, requestId: string, reason: string): Promise<boolean> {
  const { data } = okOrThrow(
    await db.rpc("cancel_agent_request", { p_request_id: requestId, p_reason: reason }),
    "the cancelled request",
  );
  return data === true;
}

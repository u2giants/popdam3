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
      // "system" is a trusted server, not a person.
      p_requested_by: (options.requestedBy === "system" ? null : options.requestedBy ?? null) as string,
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
export async function heldBy(
  db: Db,
  agent: { id: string },
  kind: string,
): Promise<AgentRequest & { progress: Record<string, unknown> | null; created_at: string; lease_ends_at: string } | null> {
  return rowOrThrow(
    await db.from("agent_requests").select("id, kind, payload, tries, progress, created_at, lease_ends_at")
      .eq("kind", kind).eq("status", "taken").eq("taken_by", agent.id)
      .order("taken_at", { ascending: false }).limit(1).maybeSingle(),
    `the ${kind} request of the agent`,
  ) as Awaited<ReturnType<typeof heldBy>>;
}

/** Check the reported session before renewing. Renewal alone can revive an expired lease. */
export async function renewScanReport(db: Db, agentId: string, kind: "TIFF_SCAN" | "STYLE_GUIDE_CRAWL", session: string | null) {
  if (!session) return null;
  const request = await heldBy(db, { id: agentId }, kind);
  if (!request) return null;
  // A silent TIFF scan can still finish until cancelled or reclaimed. Crawls must keep their lease alive.
  if (kind === "STYLE_GUIDE_CRAWL" && !(Date.parse(request.lease_ends_at) > Date.now())) return null;
  if ((kind === "TIFF_SCAN" ? request.id : request.progress?.run_id) !== session) return null;
  return await progress(db, request, { id: agentId }) ? request : null;
}

/** For an agent that asks for its scan itself: takes the request that waits, in the form the agent reads. */
export async function claimScan(db: Db, agentId: string, kind: string): Promise<Record<string, unknown> | null> {
  const [request] = await claimFor(db, { id: agentId }, [kind]);
  if (!request) return null;
  return { ...request.payload, request_id: request.id, status: "claimed", claimed_by: agentId, claimed_at: new Date().toISOString() };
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

const SCAN_STATUS = { waiting: "pending", taken: "claimed", done: "completed", failed: "error", cancelled: "cancelled" };

/** A request in the form the scan screens read: its figures next to one status word. */
export function asScan(request: AgentRequestStatus | null): Record<string, unknown> | null {
  if (!request) return null;
  const { next_batch, ...result } = request.result ?? {};
  const pending = request.status === "done" && !!next_batch;
  return {
    ...request.payload,
    ...request.progress,
    ...result,
    status: pending ? "pending" : SCAN_STATUS[request.status],
    request_id: request.id,
    requested_at: request.created_at,
    claimed_at: request.taken_at,
    completed_at: pending ? null : request.finished_at,
    error: request.error,
  };
}

/** One request by its id, or null. For who asked it and waits for the answer. */
export async function find(db: Db, kind: string, id: string): Promise<Pick<AgentRequestStatus, "id" | "status" | "result" | "error" | "finished_at"> | null> {
  return rowOrThrow(
    await db.from("agent_requests").select("id, status, result, error, finished_at").eq("kind", kind).eq("id", id).maybeSingle(),
    `the ${kind} request`,
  ) as Awaited<ReturnType<typeof find>>;
}

/** The newest request of this kind whose payload has these values, or null. */
export async function newest(
  db: Db,
  kind: string,
  payload: Record<string, string>,
  status?: "done",
): Promise<Awaited<ReturnType<typeof find>>> {
  let query = db.from("agent_requests").select("id, status, result, error, finished_at").eq("kind", kind);
  for (const [key, value] of Object.entries(payload)) query = query.eq(`payload->>${key}`, value);
  if (status) query = query.eq("status", status);
  return rowOrThrow(
    await query.order("created_at", { ascending: false }).limit(1).maybeSingle(),
    `the ${kind} request`,
  ) as Awaited<ReturnType<typeof find>>;
}

type BatchKind = "AI_SENTINEL_SCAN" | "BLANK_THUMB_CLEANUP";

// The bridge reports every file, but no request id. A retry can arrive after
// the same bridge has taken the next batch, so match the files before writing.
export async function heldBatch(db: Db, agentId: string, kind: BatchKind, results: { asset_id: string }[]) {
  const request = await heldBy(db, { id: agentId }, kind);
  const batch = request?.payload.batch;
  if (!Array.isArray(batch) || !batch.length || !Array.isArray(results) || results.length !== batch.length) return null;
  const remaining = new Set(batch.map((file) => file.id));
  return results.every((row) => typeof row?.asset_id === "string" && remaining.delete(row.asset_id)) ? request : null;
}

// Only one batch of a kind can be open. Save its successor before releasing that slot
// so a failed enqueue (or a lost finish reply) can be recovered on the next check-in.
export async function finishBatch(
  db: Db,
  kind: BatchKind,
  request: AgentRequest,
  agentId: string,
  counts: Record<string, number>,
  batch: { id: string }[],
) {
  const next = batch.length ? { ...request.payload, ...counts, batch, last_id: batch[batch.length - 1].id } : null;
  const ended = await finish(db, request, { id: agentId }, { result: next ? { ...counts, next_batch: next } : counts });
  if (next && ended.state === "finished") await enqueue(db, kind, next);
}

export async function recoverBatches(db: Db) {
  for (const kind of ["AI_SENTINEL_SCAN", "BLANK_THUMB_CLEANUP"] as const) {
    const last = await newest(db, kind, {});
    if (last?.status === "done" && last.result?.next_batch) {
      await enqueue(db, kind, last.result.next_batch as Record<string, unknown>);
    }
  }
}

/** The ids of this person's open requests of this kind, oldest first. */
export async function openOf(db: Db, kind: string, requestedBy: string): Promise<string[]> {
  const { data } = okOrThrow(
    await db.from("agent_requests").select("id").eq("kind", kind).eq("payload->>requested_by", requestedBy)
      .in("status", ["waiting", "taken"]).order("created_at").order("id").limit(100),
    `the open ${kind} requests`,
  );
  return (data ?? []).map((row) => row.id);
}

/** The result of an ended request, or why it failed or was cancelled in the same form. Null while it is open or unknown. */
export function outcomeOf(request: Pick<AgentRequestStatus, "status" | "result" | "error" | "finished_at"> | null): Record<string, unknown> | null {
  if (!request?.finished_at) return null;
  return request.status === "done" ? request.result ?? {} : { ok: false, error: request.error ?? "The request failed." };
}

/** Saves an agent's answer to the request it names. False: the agent does not hold it, so the answer is late or not its own. */
export async function answer(db: Db, agentId: string, id: string, result: Record<string, unknown>): Promise<boolean> {
  return (await finish(db, { id }, { id: agentId }, { result })).state === "finished";
}

type WatchedKind = "SCAN" | "DIR_BROWSE" | "PATH_TEST";

/**
 * Makes the bridge check in now instead of within 30 seconds: it watches this settings
 * row. The row only says that something waits. A failure costs time, not the request.
 */
export async function wakeBridge(db: Db, kind: WatchedKind): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await db.from("admin_config").upsert({ key: `${kind}_REQUEST`, value: { status: "pending", requested_at: now }, updated_at: now });
  if (error) console.error(`[agent-requests] the bridge was not woken for ${kind}:`, error.message);
}

/** Asks for a scan of the art folders. Returns the open one when there is one already. */
export async function requestScan(db: Db, options: { agentId?: string; requestedBy?: string } = {}): Promise<string> {
  const { id, created } = await enqueue(db, "SCAN", {}, options);
  if (created) {
    // Screens show "queued" until the scan reports, unless they still show another scan.
    okOrThrow(
      await db.from("admin_config").update({ value: { status: "queued" }, updated_at: new Date().toISOString() })
        .eq("key", "SCAN_PROGRESS").eq("value->>status", "idle"),
      "the scan progress",
    );
    await wakeBridge(db, "SCAN");
  }
  return id;
}

/** The nightly database job asks for a crawl in a settings row. Puts that on the list; repeating it is safe. */
export async function takeNightlyCrawl(db: Db): Promise<void> {
  await enqueue(db, "STYLE_GUIDE_CRAWL", {});
  okOrThrow(
    await db.from("admin_config").update({ value: { status: "moved" }, updated_at: new Date().toISOString() })
      .eq("key", "STYLE_GUIDE_CRAWL_REQUEST").eq("value->>status", "pending"),
    "the nightly crawl",
  );
}

/** After an answer: wakes the bridge when another request of this kind waits. */
export async function wakeForNext(db: Db, kind: WatchedKind): Promise<void> {
  const { data, error } = await db.from("agent_requests").select("id").eq("kind", kind).eq("status", "waiting").limit(1);
  if (error) console.error(`[agent-requests] the next ${kind} was not looked up:`, error.message);
  else if (data.length > 0) await wakeBridge(db, kind);
}

/** Cancels the request of this kind that is in work, else the next one waiting. False: none is open. */
export async function cancelCurrent(db: Db, kind: string, reason: string): Promise<boolean> {
  const request = await current(db, kind);
  return !!request && !request.finished_at && await cancel(db, request.id, reason);
}

/** Cancels an open request. False: it had already ended. */
export async function cancel(db: Db, requestId: string, reason: string): Promise<boolean> {
  const { data } = okOrThrow(
    await db.rpc("cancel_agent_request", { p_request_id: requestId, p_reason: reason }),
    "the cancelled request",
  );
  return data === true;
}

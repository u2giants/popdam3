/**
 * The agent status record: agent_registrations.metadata. It holds each agent's
 * settings, history and pending commands, and many handlers share it (#2053).
 * Change it only here, naming the keys you own. Writing the whole record back
 * undoes whatever another handler changed in between.
 */

import type { Json, RpcArgs } from "./db-values.ts";
import { err } from "./http.ts";
import type { TypedClient } from "./typed-client.ts";

export interface AgentRecordChange {
  /** Top-level keys to replace. An undefined value leaves the stored key alone; null is stored. */
  set?: Record<string, unknown>;
  /** Top-level keys to remove. */
  unset?: string[];
  /** Also becomes last_heartbeat. */
  heartbeatAt?: string;
}

/**
 * Changes the named keys of one agent's record in one locked database step and
 * returns the new record, or the response to send when that failed (500) or the
 * agent does not exist (404).
 */
export async function changeAgentRecord(
  db: TypedClient,
  action: string,
  agentId: string,
  change: AgentRecordChange,
): Promise<Record<string, unknown> | Response> {
  const { data, error } = await db.rpc(
    "agent_registrations_apply_metadata",
    {
      p_agent_id: agentId,
      p_set: (change.set ?? {}) as Json,
      p_unset: change.unset ?? [],
      p_heartbeat_at: (change.heartbeatAt ?? null) as string,
    } satisfies RpcArgs<"agent_registrations_apply_metadata">,
  );
  if (error) return agentRecordFailure(action, agentId, error);
  return data ? data as Record<string, unknown> : err("Agent not found", 404);
}

/**
 * Applies the same change to every agent's record, or to every agent of one type,
 * one agent at a time. An agent removed after the list was read is skipped. Returns
 * the response to send on a failure, or null when every change was saved.
 */
export async function changeAllAgentRecords(
  db: TypedClient,
  action: string,
  change: AgentRecordChange,
  agentType?: string,
): Promise<Response | null> {
  const { data: agents, error } = agentType
    ? await db.from("agent_registrations").select("id").eq("agent_type", agentType)
    : await db.from("agent_registrations").select("id");
  if (error) return agentRecordFailure(action, agentType ? `all ${agentType}` : "all agents", error);
  for (const agent of agents ?? []) {
    const result = await changeAgentRecord(db, action, agent.id, change);
    if (result instanceof Response && result.status !== 404) return result;
  }
  return null;
}

/**
 * Logs a failed read or write of the record and answers 500. Never answer 4xx for
 * a database failure: the agents treat 4xx as permanent and do not try again.
 */
export function agentRecordFailure(action: string, agentId: string, error: { message: string }): Response {
  console.error(`[${action}] agent record failed for ${agentId}: ${error.message}`);
  return err("The agent's status record could not be read or saved. Try again.", 500);
}

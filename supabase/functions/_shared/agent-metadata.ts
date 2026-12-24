/**
 * The agent status record: agent_registrations.metadata. It holds each agent's
 * settings, history and pending commands, and many handlers share it (#2053).
 */

import { err } from "./http.ts";

/**
 * Logs a failed read or write of the record and answers 500. Never answer 4xx for
 * a database failure: the agents treat 4xx as permanent and do not try again.
 */
export function agentRecordFailure(action: string, agentId: string, error: { message: string }): Response {
  console.error(`[${action}] agent record failed for ${agentId}: ${error.message}`);
  return err("The agent's status record could not be read or saved. Try again.", 500);
}

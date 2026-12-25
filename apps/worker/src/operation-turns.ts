/**
 * Whose turn it is with the worker. Jobs share one worker, and a waiting job
 * saves nothing, so the age of its last save does not say whether it is stuck.
 * This remembers, in this process only, which jobs have a turn now and when
 * each job last had one.
 */

/** How long one job may keep the worker while another job is ready to run. Well under STALE_RUN_MS. */
export const TURN_LENGTH_MS = 5 * 60 * 1000;

const lastTurnAt = new Map<string, number>();
/** The last turn of any job. Before the first one, the moment this worker started. */
let previousTurn: { opKey: string | null; at: number } = { opKey: null, at: Date.now() };

const active = new Set<string>();
/** The jobs that have a turn right now. */
export const activeJobs = (): ReadonlySet<string> => active;

let limit = Infinity;
/** How many jobs may have a turn from now on. It is lower by day than at night. */
export function setTurnLimit(jobs: number): void {
  limit = jobs;
}
export const tooManyTurns = (): boolean => active.size > limit;

export function beginTurn(opKey: string): void {
  if (active.has(opKey)) throw new Error(`Job already has a turn: ${opKey}`);
  active.add(opKey);
}

export function endTurn(opKey: string): void {
  active.delete(opKey);
  recordTurn(opKey);
}

/** The job had the worker until now. */
export function recordTurn(opKey: string): void {
  const at = Date.now();
  lastTurnAt.set(opKey, at);
  previousTurn = { opKey, at };
}

/** Longest-waiting first: no turn yet, then the oldest turn; ties go to the oldest save. */
export function longestWaitingFirst<T extends [opKey: string, state: { updated_at?: string }]>(running: T[]): T[] {
  // A job that left the running list starts over as a job without a turn.
  const keys = new Set(running.map(([key]) => key));
  for (const key of lastTurnAt.keys()) if (!keys.has(key)) lastTurnAt.delete(key);
  const savedAt = ([, state]: T) => state.updated_at ? new Date(state.updated_at).getTime() : 0;
  return [...running].sort((a, b) => (lastTurnAt.get(a[0]) ?? 0) - (lastTurnAt.get(b[0]) ?? 0) || savedAt(a) - savedAt(b));
}

/**
 * Since when a job could have saved: its own last save or, while it was waiting
 * for another job (or for this worker to start), the end of that wait. A job
 * that had the previous turn itself gets no allowance, so one that has turns
 * without ever saving is still found.
 */
export function ableToSaveSince(opKey: string, savedAt: number): number {
  const waited = previousTurn.opKey !== opKey && previousTurn.at <= Date.now();
  return waited ? Math.max(savedAt, previousTurn.at) : savedAt;
}

export function resetTurnsForTests(at = 0): void {
  active.clear();
  limit = Infinity;
  lastTurnAt.clear();
  previousTurn = { opKey: null, at };
}

/**
 * The worker's one stop signal. After a stop is requested the batch in progress
 * finishes and is saved, no new batch starts, and any wait between rounds ends.
 * The job stays "running"; the next worker continues it from its saved place.
 */
let controller = new AbortController();

export function isStopping(): boolean {
  return controller.signal.aborted;
}

/** Safe to call more than once. */
export function requestStop(): void {
  controller.abort();
}

/** Wait, but no longer than until a stop is requested. */
export function sleepUnlessStopping(ms: number): Promise<void> {
  const { signal } = controller;
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish);
  });
}

// A scheduling timeout releases the loop, but the underlying work can still be saving.
const backgroundWork = new Set<Promise<unknown>>();

export function trackBackgroundWork<T>(work: Promise<T>): Promise<T> {
  backgroundWork.add(work);
  return work.finally(() => { backgroundWork.delete(work); });
}

/** Called once scheduling has stopped, while the heartbeat still holds off the next worker. */
export async function backgroundWorkFinished(): Promise<void> {
  await Promise.allSettled(backgroundWork);
}

export function resetStopForTests(): void {
  controller = new AbortController();
}

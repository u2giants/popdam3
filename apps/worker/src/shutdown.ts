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

export function resetStopForTests(): void {
  controller = new AbortController();
}

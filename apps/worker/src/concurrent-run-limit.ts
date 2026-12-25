/** How many jobs may have a turn at the same time: one limit by day, one for off-hours (#2104). */

const newYorkHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });

/** 10 PM to 5 AM in New York, when nobody is working in the applications that share the database. */
export function isOffHours(now: Date): boolean {
  const hour = Number(newYorkHour.format(now));
  return hour >= 22 || hour < 5;
}

export function concurrentRunLimit(limits: { maxConcurrentRuns: number; maxConcurrentRunsOffHours: number }, now = new Date()): number {
  return isOffHours(now) ? limits.maxConcurrentRunsOffHours : limits.maxConcurrentRuns;
}

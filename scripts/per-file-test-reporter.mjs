/** node --test reporter: one line per test file, so a log shows that each file ran and how many tests it holds. */
import { relative } from "node:path";

export default async function* perFileReporter(events) {
  const files = new Map();
  for await (const { type, data } of events) {
    if (type !== "test:pass" && type !== "test:fail") continue;
    if (data.details?.type === "suite" || !data.file) continue;
    const count = files.get(data.file) ?? { passed: 0, failed: 0, skipped: 0 };
    count[type === "test:fail" ? "failed" : data.skip === undefined ? "passed" : "skipped"] += 1;
    files.set(data.file, count);
  }
  yield "\nTests per file:\n";
  for (const [file, { passed, failed, skipped }] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    yield `  ${relative(process.cwd(), file).replaceAll("\\", "/")}: ${passed} passed, ${failed} failed, ${skipped} skipped\n`;
  }
}

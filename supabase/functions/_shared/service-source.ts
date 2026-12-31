/**
 * Test support, not deployed: the text of a whole service, for the few tests that
 * check wording. A handler may move between files without breaking them (#2057).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const FUNCTIONS = path.resolve(import.meta.dirname, "..");

/** The router file and every handler file of one service, joined. */
export function serviceSource(service: "agent" | "admin"): string {
  const handlers = path.join(FUNCTIONS, "_shared", `${service}-handlers`);
  const files = readdirSync(handlers).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts")).sort();
  return [path.join(FUNCTIONS, `${service}-api`, "index.ts"), ...files.map((name) => path.join(handlers, name))]
    .map((file) => readFileSync(file, "utf8").replaceAll("\r\n", "\n")).join("\n");
}

/** The text of one top-level function of that service. */
export function functionSource(service: "agent" | "admin", name: string): string {
  const source = serviceSource(service);
  const start = source.indexOf(`async function ${name}(`);
  if (start < 0) throw new Error(`${service}-api has no function ${name}`);
  return source.slice(start, source.indexOf("\n}\n", start) + 2);
}

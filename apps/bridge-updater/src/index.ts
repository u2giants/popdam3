import { execFile } from "node:child_process";
import { hostname } from "node:os";
import { promisify } from "node:util";
import { createUpdater } from "./updater.ts";

const POLL_MS = 1_000;

const run = promisify(execFile);
const updater = createUpdater({
  docker: async (args, timeout) => (await run("docker", args, { timeout, maxBuffer: 10 * 1024 * 1024 })).stdout,
  requestFile: "/request/request.json",
  statusFile: "/status/status.json",
  projectDir: "/project",
  bridge: process.env.POPDAM_CONTAINER_NAME || "popdam-bridge",
  self: hostname(),
  log: (message, details = {}) => console.log(JSON.stringify({ ts: new Date().toISOString(), msg: message, ...details })),
});

for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));
updater.start();
for (;;) {
  await updater.poll();
  await new Promise((resolve) => setTimeout(resolve, POLL_MS));
}

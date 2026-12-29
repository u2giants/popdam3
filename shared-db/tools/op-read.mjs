import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Environment for a 1Password CLI call: always the one-vault service-account key,
// never a personal 1Password sign-in (owner ruling 2026-12-29, popcre/ai-devops
// docs/owner-rulings.md). A missing key stops with a clear message.
export function opEnv(env = process.env, home = homedir()) {
  if (env.OP_SERVICE_ACCOUNT_TOKEN?.trim()) return env;
  const file = join(env.AI_DEVOPS_CONFIG_DIR || join(home, ".config", "ai-devops"), "op-service-account");
  let token = "";
  try {
    token = readFileSync(file, "utf8").trim();
  } catch {
    // Reported below; the file path is safe to print, its content never is.
  }
  if (!token) throw new Error(`Missing 1Password service-account key: ${file}`);
  return { ...env, OP_SERVICE_ACCOUNT_TOKEN: token };
}

export function opRead(ref, { spawn = spawnSync, env = opEnv() } = {}) {
  const result = spawn("op", ["read", ref], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env });
  if (result.status !== 0) throw new Error("`op read` failed for the documented 1Password reference.");
  return result.stdout.trim();
}

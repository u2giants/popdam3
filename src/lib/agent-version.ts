/** The first NAS agent version that applies added rules. */
const RULES_AGENT_VERSION = [1, 16, 21];

export function agentAppliesRules(version: unknown): boolean {
  if (typeof version !== "string") return false;
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-[A-Za-z0-9.-]+)?(?:\+[A-Za-z0-9.-]+)?$/i.exec(version.trim());
  if (!match) return false;

  const parts = match.slice(1).map(Number);
  for (let i = 0; i < RULES_AGENT_VERSION.length; i++) {
    if (parts[i] !== RULES_AGENT_VERSION[i]) return parts[i] > RULES_AGENT_VERSION[i];
  }
  return true;
}

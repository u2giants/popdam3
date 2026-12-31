type IntegerRange = { min: number; max: number };

/** Read settings at startup and report invalid values without disclosing them. */
export function createEnvironmentReader(env: NodeJS.ProcessEnv = process.env) {
  const problems: string[] = [];

  function intSetting(name: string, fallback: number, { min, max }: IntegerRange): number {
    const raw = env[name]?.trim();
    if (!raw) return fallback;

    const value = Number(raw);
    if (/^[+-]?\d+$/.test(raw) && Number.isSafeInteger(value) && value >= min && value <= max) {
      return value;
    }

    if (/KEY|SECRET|TOKEN|PASS/i.test(name)) {
      problems.push(name);
    } else {
      problems.push(`${name} must be an integer between ${min} and ${max}; using its default`);
    }
    return fallback;
  }

  return { intSetting, problems };
}

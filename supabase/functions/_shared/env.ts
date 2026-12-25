/**
 * Read a setting that the function cannot work without (#2191).
 *
 * Throws when the setting is missing or blank. The message names the setting
 * and never includes its value.
 */
export function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (value === undefined || value.trim() === "") throw new Error(`Missing setting ${name}`);
  return value;
}

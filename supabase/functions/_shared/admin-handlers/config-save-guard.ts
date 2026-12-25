// Refuses a settings save made from a screen that loaded before someone else's change (#2183).

// deno-lint-ignore no-explicit-any
type Db = any;

export interface SaveRefusal {
  message: string;
  status: 400 | 409 | 500;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Equality that ignores object key order, which jsonb does not preserve. */
function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
      keys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && sameJson(a[key], b[key]));
  }
  return a === b;
}

/**
 * `expected` maps each setting to the `updated_at` the screen loaded, or null for "was not set".
 * It is optional: without it the save is not checked, so older open tabs and scripts keep working.
 * Returns null when the save may go ahead. Two saves in the same instant can still race.
 */
export async function refuseStaleConfigSave(
  db: Db,
  entries: Record<string, unknown>,
  expected: unknown,
): Promise<SaveRefusal | null> {
  if (expected === undefined) return null;
  if (!isPlainObject(expected)) {
    return { message: "expected_updated_at must be an object of { key: time or null }", status: 400 };
  }
  const keys = Object.keys(expected);
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(entries, key)) {
      return { message: `expected_updated_at names ${key}, which is not being saved`, status: 400 };
    }
    if (expected[key] !== null && typeof expected[key] !== "string") {
      return { message: `expected_updated_at.${key} must be a time or null`, status: 400 };
    }
  }
  if (keys.length === 0) return null;

  const { data, error } = await db.from("admin_config").select("key, value, updated_at").in("key", keys);
  if (error) return { message: `Could not check the current settings: ${error.message}`, status: 500 };

  const stored = new Map<string, { value: unknown; updated_at: string | null }>(
    (data ?? []).map((row: { key: string; value: unknown; updated_at: string | null }) => [row.key, row]),
  );
  const changed = keys.filter((key) => {
    const row = stored.get(key);
    if ((row?.updated_at ?? null) === expected[key]) return false;
    // The web app resends a save whose answer was lost. If the setting already holds exactly
    // this value, that is the same save arriving twice, not somebody else's change.
    return !(row && sameJson(row.value, entries[key]));
  });
  if (changed.length === 0) return null;
  return {
    message: `Someone changed this setting after you opened it (${changed.join(", ")}). Nothing was saved.`,
    status: 409,
  };
}

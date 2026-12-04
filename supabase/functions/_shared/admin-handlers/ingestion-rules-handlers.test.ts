import { expect, it, vi } from "vitest";
import { countAssetsMatchingExclusion, saveIngestionRules } from "./ingestion-rules-handlers.ts";

it.each(["temp", 'a_100%, (draft) "a".*'])("counts exact folder segments named %s", async (value) => {
  const paths = [
    `${value.toUpperCase()}/art.psd`,
    `Decor/${value}/nested/art.psd`,
    `${value}/${value}/art.psd`,
    `${value} extra/art.psd`,
    `Decor/prefix ${value}/art.psd`,
    `Decor/${value}`,
  ];
  const filter = vi.fn((_column: string, _operator: string, pattern: string) => ({
    count: paths.filter((path) => new RegExp(pattern, "i").test(path)).length,
  }));
  const eq = vi.fn().mockReturnValue({ filter });
  const select = vi.fn().mockReturnValue({ eq });
  const db = { from: vi.fn().mockReturnValue({ select }) };

  expect(await countAssetsMatchingExclusion(db, "folder_exclude", value)).toBe(3);
  expect(filter).toHaveBeenCalledWith("relative_path", "imatch", expect.any(String));
  expect(eq).toHaveBeenCalledWith("is_deleted", false);
});

it("returns zero for blank folder names and null when the count fails", async () => {
  const filter = vi.fn().mockResolvedValue({ error: { message: "timeout" } });
  const db = { from: vi.fn(() => ({ select: () => ({ eq: () => ({ filter }) }) })) };
  expect(await countAssetsMatchingExclusion(db, "folder_exclude", " ")).toBe(0);
  expect(db.from).not.toHaveBeenCalled();
  expect(await countAssetsMatchingExclusion(db, "folder_exclude", "temp")).toBeNull();
});

it("sets attribution for new rules and uses stored attribution for existing rules", async () => {
  const existing = {
    id: "existing",
    kind: "folder_exclude",
    value: "temp",
    enabled: true,
    created_at: "2026-01-01T00:00:00.000Z",
    created_by: "original-user",
  };
  const row = { value: { revision: 3, rules: [existing] }, updated_at: existing.created_at };
  const select = () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) });
  const update = vi.fn(() => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: [{}] }) }) }) }));
  const db = { from: () => ({ select, update }) };
  const claimed = { created_at: "invalid", created_by: "claimed-user" };
  const rules = [
    { ...existing, ...claimed, enabled: false },
    { ...existing, ...claimed, id: "new", value: "drafts" },
  ];

  const next = await saveIngestionRules(db, { rules, expectedRevision: 3, summary: "Updated rules" }, "saving-user");
  expect(next.rules[0]).toEqual({ ...existing, enabled: false });
  expect(next.rules[1]).toEqual({ ...rules[1], created_by: "saving-user", created_at: next.history[0].at });
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ value: next }));
  update.mockClear();
  await expect(saveIngestionRules(db, { rules, expectedRevision: 2, summary: "Stale" }, "saving-user"))
    .rejects.toMatchObject({ status: 409 });
  expect(update).not.toHaveBeenCalled();
});

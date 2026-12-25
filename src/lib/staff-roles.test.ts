import { describe, expect, it } from "vitest";

import { parseStaffRoles } from "./staff-roles";

const row = { id: "p-1", email: "alice@example.com", roles: ["designer"], status: "active" };

describe("parseStaffRoles", () => {
  it("returns the fields the screen shows", () => {
    expect(parseStaffRoles([{ ...row, display_name: "Alice" }])).toEqual([row]);
  });

  it.each([[undefined], [null], [[]], [{}], ["text"]])("returns no rows for %j", (value) => {
    expect(parseStaffRoles(value)).toEqual([]);
  });

  it("leaves out a damaged row and keeps the others", () => {
    expect(parseStaffRoles([null, "x", { ...row, email: null }, { ...row, roles: null }, row])).toEqual([row]);
  });

  it("leaves out a role that is not text", () => {
    expect(parseStaffRoles([{ ...row, roles: ["designer", 4, null] }])).toEqual([row]);
  });
});

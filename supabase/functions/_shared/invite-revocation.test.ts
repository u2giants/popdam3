import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./http-server.ts", () => ({ serve: vi.fn() }));
vi.spyOn(console, "error").mockImplementation(() => {});

import { rowOrThrow } from "./db-result.ts";
import { err, json } from "./http.ts";
import { decideInvitedAccount, findAccountIdsByEmail, revokeInvitation } from "./invite-revocation.ts";

const INVITE_ID = "00000000-0000-4000-8000-000000000001";
const USER_ID = "00000000-0000-4000-8000-000000000002";
const invitation = { id: INVITE_ID, email: "person@example.com", created_at: "2026-06-01T12:00:00Z", accepted_at: null as string | null };
const unusedAccount = {
  email: "person@example.com",
  created_at: "2026-06-01T12:05:00Z",
  last_sign_in_at: undefined as string | undefined,
  identities: [{ provider: "email" }],
  app_metadata: { provider: "email", providers: ["email"] } as Record<string, unknown>,
};

type Failure = { message: string } | null;

/** A database and auth service holding one invitation and, optionally, its account. */
function fixture(options: {
  invite?: typeof invitation;
  account?: Record<string, unknown> | null;
  profiles?: Array<{ user_id: string; email: string }>;
  roles?: string[];
  failing?: Partial<Record<"invitations" | "profiles" | "user_roles" | "getUser" | "deleteUser" | "deleteInvite", string>>;
} = {}) {
  const failing = options.failing ?? {};
  const failure = (key: keyof typeof failing): Failure => (failing[key] ? { message: failing[key]! } : null);
  const account = options.account === undefined ? unusedAccount : options.account;
  const state = {
    invitations: [{ ...(options.invite ?? invitation) }] as Array<Record<string, unknown>>,
    accountExists: account !== null,
    inserts: 0,
  };
  const profiles = options.profiles ?? (account ? [{ user_id: USER_ID, email: String(account.email) }] : []);

  const from = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let deleting = false;
    let single = false;
    const run = () => {
      if (table === "invitations" && deleting) {
        if (failing.deleteInvite) return { data: null, error: failure("deleteInvite") };
        const hit = state.invitations.filter((row) => filters.every((f) => f(row)));
        state.invitations = state.invitations.filter((row) => !hit.includes(row));
        return { data: hit, error: null };
      }
      if (failing[table as keyof typeof failing]) return { data: null, error: failure(table as keyof typeof failing) };
      const rows: Array<Record<string, unknown>> = table === "invitations"
        ? state.invitations
        : table === "profiles"
        ? profiles
        : (options.roles ?? ["user"]).map((role) => ({ user_id: USER_ID, role }));
      const hit = rows.filter((row) => filters.every((f) => f(row)));
      return { data: single ? hit[0] ?? null : hit, error: null };
    };
    const query: any = {
      select: () => query,
      delete: () => ((deleting = true), query),
      insert: () => ((state.inserts += 1), query),
      eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), query),
      is: (column: string, value: unknown) => (filters.push((row) => (row[column] ?? null) === value), query),
      ilike: (column: string, pattern: string) => {
        const plain = pattern.replace(/\\(.)/g, "$1").toLowerCase();
        filters.push((row) => String(row[column]).toLowerCase() === plain);
        return query;
      },
      maybeSingle: () => ((single = true), query),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
    };
    return query;
  };
  const deleteUser = vi.fn(async (_id: string) => {
    if (failing.deleteUser) return { data: null, error: failure("deleteUser") };
    state.accountExists = false;
    return { data: {}, error: null };
  });
  const getUserById = vi.fn(async (_id: string) =>
    failing.getUser ? { data: { user: null }, error: failure("getUser") } : { data: { user: account }, error: null }
  );
  const db = { from, auth: { admin: { getUserById, deleteUser } } } as any;
  return { db, state, deleteUser };
}

async function revoke(db: any) {
  const response = await revokeInvitation(db, INVITE_ID);
  return { status: response.status, body: await response.json() };
}

async function expectKept(options: Parameters<typeof fixture>[0], reason: string) {
  const { db, state, deleteUser } = fixture(options);
  const result = await revoke(db);
  expect(result).toEqual({ status: 200, body: { ok: true, account_removed: false, reason } });
  expect(deleteUser).not.toHaveBeenCalled();
  expect(state.invitations).toEqual([]);
}

describe("revoke-invite", () => {
  it("revoke keeps an account older than the invite", () =>
    expectKept({ account: { ...unusedAccount, created_at: "2026-06-01T11:59:59Z" } }, "older_than_invitation"));

  it("revoke keeps an account that has signed in", () =>
    expectKept({ account: { ...unusedAccount, last_sign_in_at: "2026-06-02T09:00:00Z" } }, "already_used"));

  it.each([
    ["Microsoft", { identities: [{ provider: "azure" }], app_metadata: { provider: "azure", providers: ["azure"] } }],
    ["a linked Microsoft login", { identities: [{ provider: "email" }, { provider: "azure" }] }],
    // Authentik accounts carry an "email" identity; only app_metadata tells them apart.
    ["Authentik", { app_metadata: { provider: "authentik", providers: ["email"] } }],
    ["Authentik in the provider list", { app_metadata: { provider: "email", providers: ["email", "authentik"] } }],
    ["an unknown method", { identities: [] }],
    ["unreported methods", { identities: undefined }],
  ])("revoke keeps a single sign-on account (%s)", (_name, change) => expectKept({ account: { ...unusedAccount, ...change } }, "other_sign_in_method"));

  it("revoke keeps an administrator", () => expectKept({ roles: ["user", "admin"] }, "administrator"));

  it("revoke keeps an account whose login address is no longer the invited one", () =>
    expectKept(
      { account: { ...unusedAccount, email: "renamed@example.com" }, profiles: [{ user_id: USER_ID, email: invitation.email }] },
      "different_email",
    ));

  it("revoke keeps every account when two share the address", () =>
    expectKept(
      { profiles: [{ user_id: USER_ID, email: "person@example.com" }, { user_id: "other", email: "Person@Example.com" }] },
      "several_accounts",
    ));

  it("revoke cancels an invitation that has no account", () => expectKept({ account: null }, "no_account"));

  it("revoke removes an unused invited account", async () => {
    const { db, state, deleteUser } = fixture({ profiles: [{ user_id: USER_ID, email: "Person@Example.com" }] });
    expect(await revoke(db)).toEqual({
      status: 200,
      body: { ok: true, account_removed: true, reason: "unused_invited_account" },
    });
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith(USER_ID);
    expect(state).toMatchObject({ invitations: [], accountExists: false });
  });

  it.each(["profiles", "user_roles", "getUser"] as const)(
    "revoke stops when the account cannot be checked (%s)",
    async (part) => {
      const { db, state, deleteUser } = fixture({ failing: { [part]: "service unavailable" } });
      const { status, body } = await revoke(db);
      expect(status).toBe(500);
      expect(body).toMatchObject({ ok: false, error: expect.stringContaining("Nothing was changed") });
      expect(deleteUser).not.toHaveBeenCalled();
      expect(state.invitations).toHaveLength(1);
    },
  );

  it("revoke reports a failed account deletion", async () => {
    const { db, state } = fixture({ failing: { deleteUser: "service unavailable" } });
    const { status, body } = await revoke(db);
    expect(status).toBe(500);
    expect(body).toMatchObject({ ok: false, error: expect.stringContaining("could not be removed") });
    // Still listed, so the administrator can try again.
    expect(state).toMatchObject({ accountExists: true });
    expect(state.invitations).toHaveLength(1);
  });

  it("revoke reports a failed invitation deletion", async () => {
    const { db } = fixture({ account: null, failing: { deleteInvite: "service unavailable" } });
    expect(await revoke(db)).toMatchObject({ status: 500, body: { ok: false } });
  });

  it("revoke refuses an accepted or missing invitation", async () => {
    const accepted = fixture({ invite: { ...invitation, accepted_at: "2026-06-01T13:00:00Z" } });
    expect((await revoke(accepted.db)).status).toBe(400);
    expect(accepted.deleteUser).not.toHaveBeenCalled();

    const missing = fixture({ invite: { ...invitation, id: "another" } });
    expect((await revoke(missing.db)).status).toBe(404);
    expect(missing.deleteUser).not.toHaveBeenCalled();
  });

  it("keeps the account when a date cannot be read", () => {
    expect(decideInvitedAccount(invitation, { ...unusedAccount, created_at: null }, []).remove).toBe(false);
    expect(decideInvitedAccount({ ...invitation, created_at: "" }, unusedAccount, []).remove).toBe(false);
  });
});

describe("invite-user", () => {
  // The handler is private to the admin-api entry point, which starts a server
  // when imported, so its real source is run on its own.
  const source = readFileSync(new URL("../admin-api/index.ts", import.meta.url), "utf8");
  const start = source.indexOf("async function handleInviteUser(");
  const handler = ts.transpileModule(source.slice(start, source.indexOf("// ── Route: list-invites", start)), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const invite = async (db: any, email: string) => {
    const response: Response = await runInNewContext(`${handler}\nhandleInviteUser(body, "system");`, {
      body: { email },
      serviceClient: () => db,
      findAccountIdsByEmail,
      rowOrThrow,
      err,
      json,
      requireString: (body: Record<string, string>, key: string) => body[key],
      optionalString: () => undefined,
    });
    return { status: response.status, body: await response.json() };
  };

  let world: ReturnType<typeof fixture>;
  beforeEach(() => {
    world = fixture({ profiles: [{ user_id: USER_ID, email: "Person@Example.com" }] });
  });

  it("invite refuses an existing account", async () => {
    expect(await invite(world.db, "PERSON@example.com")).toEqual({
      status: 409,
      body: { ok: false, error: "This person already has an account. Change their access in the user list." },
    });
    expect(world.state.inserts).toBe(0);
  });

  it("invite stops when existing accounts cannot be checked", async () => {
    world = fixture({ failing: { profiles: "service unavailable" } });
    expect((await invite(world.db, "new@example.com")).status).toBe(500);
    expect(world.state.inserts).toBe(0);
  });

  it("invite still reports a pending invitation when there is no account", async () => {
    world = fixture({ account: null });
    expect(await invite(world.db, "person@example.com")).toMatchObject({
      status: 400,
      body: { error: "An invitation for this email is already pending" },
    });
  });
});

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FailingDb } from "../_shared/failing-db-harness.ts";

// The real helper-api router and handlers, with a database that can fail (#2054).
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("../_shared/http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("../_shared/service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("../_shared/supabase-js.ts", () => ({ createClient: () => state.db.client }));
// The access check has its own tests (dam-access.test.ts); here the caller always passes it.
vi.mock("../_shared/dam-gate.ts", () => ({ requireDamCaller: () => Promise.resolve({ userId: state.db.userId }) }));

async function call(path: string, body?: Record<string, unknown>) {
  const response = await state.handler(
    new Request(`http://localhost/helper-api${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer synthetic-session", Origin: "https://dam.designflow.app" },
      body: body && JSON.stringify(body),
    }),
  );
  // The web page can only read an answer that carries its origin.
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://dam.designflow.app");
  const answer = await response.json();
  expect(JSON.stringify(answer)).not.toContain("secret-row");
  return { status: response.status, body: answer };
}

const future = new Date(Date.now() + 60_000).toISOString();
function database(checkout?: Record<string, unknown>) {
  return state.db = new FailingDb({
    assets: [{ id: "asset-1", filename: "a.ai", relative_path: "x/a.ai", quick_hash: "h1", file_size: 5, is_deleted: false }],
    helper_tokens: [{ id: "token-1", user_id: "user-1", action: "checkout", asset_id: "asset-1", expires_at: future, consumed_at: null }],
    admin_config: [{ key: "SCAN_ROOTS", value: ["/volume/share"] }, { key: "CHECKIN_VERIFICATION_ENABLED", value: true }],
    asset_checkouts: checkout ? [{ id: "co-1", asset_id: "asset-1", user_id: "user-1", ...checkout }] : [],
  });
}

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
  await import("./index.ts");
}, 60_000);
beforeEach(() => {
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("check-out", () => {
  it("check-out stops when the conflict read fails", async () => {
    const db = database().fail("select", "asset_checkouts");
    expect((await call("/tokens", { action: "checkout", asset_id: "asset-1" })).status).toBe(500);
    expect((await call("/checkouts/start", { token: "token-1" })).status).toBe(500);
    expect(db.rows("asset_checkouts")).toEqual([]);
  });

  it("does not call a link expired, or a file missing, because the lookup failed", async () => {
    database().fail("select", "helper_tokens");
    expect((await call("/checkouts/start", { token: "token-1" })).status).toBe(500);
    database().fail("select", "assets");
    expect((await call("/tokens", { action: "checkout", asset_id: "asset-1" })).status).toBe(500);
    expect((await call("/checkouts/start", { token: "token-1" })).status).toBe(500);
  });

  it("leaves nothing checked out when the folders cannot be read", async () => {
    const db = database().fail("select", "admin_config", "SCAN_ROOTS");
    expect((await call("/checkouts/start", { token: "token-1" })).status).toBe(500);
    expect(db.rows("asset_checkouts")).toEqual([]);
  });

  it("checks a file out, and refuses an unknown link", async () => {
    const db = database();
    const started = await call("/checkouts/start", { token: "token-1" });
    expect(started).toMatchObject({ status: 200, body: { ok: true, root_mappings: [{ root_id: "share" }] } });
    expect(db.rows("asset_checkouts")).toMatchObject([{ asset_id: "asset-1", user_id: "user-1", status: "active" }]);
    expect((await call("/checkouts/start", { token: "nope" })).status).toBe(401);
    expect((await call("/tokens", { action: "checkout", asset_id: "nope" })).status).toBe(400);
  });
});

describe("check-in", () => {
  const upload = { checkout_id: "co-1", final_hash: "full", final_quick_hash: "h2", final_size: 9, source_provider: "seafile" };

  it("check-in stops when the verification setting cannot be read", async () => {
    const db = database({ status: "uploading" }).fail("select", "admin_config", "CHECKIN_VERIFICATION_ENABLED");
    expect((await call("/checkouts/complete-checkin", upload)).status).toBe(500);
    expect(db.rows("asset_checkouts")[0].status).toBe("uploading");
    expect(db.rows("assets")[0].quick_hash).toBe("h1");
    db.recover();
    expect((await call("/checkouts/complete-checkin", upload)).body.status).toBe("verifying");
  });

  it("recovers a lost preparation reply only for the same queued snapshot without another write", async () => {
    const db = database({ status: "active", assets: { filename: "a.ai", relative_path: "x/a.ai" } });
    const path = "/checkouts/prepare-checkin";
    const params = { checkout_id: "co-1", snapshot_hash: "hash", snapshot_size: 9 };
    const first = await call(path, params);
    expect(first.status).toBe(200);
    db.fail("update", "asset_checkouts");
    expect(await call(path, params)).toEqual(first);
    expect((await call(path, { ...params, snapshot_hash: "other" })).status).toBe(400);
    expect((await call(path, { ...params, snapshot_size: 10 })).status).toBe(400);
    db.rows("asset_checkouts")[0].status = "complete";
    expect((await call(path, params)).status).toBe(400);
  });

  it("can be prepared again after the server settings could not be read", async () => {
    const db = database({ status: "active" }).fail("select", "admin_config");
    // The settings read has no single key, so fail the whole table.
    expect((await call("/checkouts/prepare-checkin", { checkout_id: "co-1" })).status).toBe(500);
    expect(db.rows("asset_checkouts")[0].status).toBe("active");
  });

  it("answers 404 only for a checkout that does not exist", async () => {
    for (const path of ["/checkouts/prepare-checkin", "/checkouts/redrive", "/checkouts/redrive-complete", "/checkouts/discard"]) {
      database();
      expect((await call(path, { checkout_id: "co-1" })).status, path).toBe(404);
      database({ status: "verifying" }).fail("select", "asset_checkouts");
      expect((await call(path, { checkout_id: "co-1" })).status, path).toBe(500);
    }
  });

  it("does not claim a discard, a repeated upload or a status that was not saved", async () => {
    database({ status: "verifying" }).fail("update", "asset_checkouts");
    for (const path of ["/checkouts/redrive", "/checkouts/redrive-complete", "/checkouts/discard", "/checkouts/heartbeat"]) {
      expect((await call(path, { checkout_id: "co-1", status: "verifying" })).status, path).toBe(500);
    }
  });
});

describe("helper settings and device", () => {
  it("does not answer empty settings, which an installed helper would keep", async () => {
    database().fail("select", "admin_config");
    expect((await call("/config")).status).toBe(500);
  });

  it("does not register the same computer twice after a failed update", async () => {
    const db = database().fail("update", "helper_devices");
    const device = { device_id: "dev-1", device_name: "PC", device_os: "windows", helper_version: "1.0.0" };
    expect((await call("/register-device", device)).status).toBe(500);
    expect(db.rows("helper_devices")).toEqual([]);
    db.recover();
    expect((await call("/register-device", device)).status).toBe(200);
    expect(db.rows("helper_devices")).toHaveLength(1);
  });

  it("a heartbeat survives a last-seen time that was not saved", async () => {
    database().fail("update", "helper_devices");
    expect((await call("/checkouts/heartbeat", { device_id: "dev-1" })).status).toBe(200);
  });
});

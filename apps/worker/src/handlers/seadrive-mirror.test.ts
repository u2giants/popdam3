import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { logger } from "../logger.js";
import {
  mirrorInstallers,
  mirrorOne,
  objectExists,
  parseDownloadPage,
  readConfig,
  recordLatest,
  runMirrorWith,
  saveLatest,
  type SeaDriveLatest,
  type SpacesCfg,
} from "./seadrive-mirror.js";

const both = { version: "3.0.12", mac: "https://x/seadrive-3.0.12.pkg", win: "https://x/seadrive-3.0.12-en.msi" };
const ok = async (_src: string, ext: string, v: string) => `https://mirror/seadrive-${v}.${ext}`;

test("parseDownloadPage picks the highest version and both installers", () => {
  const html = `<a href="https://s/seadrive-3.0.9.pkg"></a><a href="https://s/seadrive-3.0.12.pkg"></a><a href="https://s/seadrive-3.0.12-en.msi"></a>`;
  assert.deepEqual(parseDownloadPage(html), {
    version: "3.0.12",
    mac: "https://s/seadrive-3.0.12.pkg",
    win: "https://s/seadrive-3.0.12-en.msi",
  });
});

test("mirrored only when both installers uploaded", async () => {
  assert.deepEqual(await mirrorInstallers(both, ok), {
    macUrl: "https://mirror/seadrive-3.0.12.pkg",
    winUrl: "https://mirror/seadrive-3.0.12.msi",
    mirrored: true,
  });
});

test("not mirrored when a platform installer is missing from the page", async () => {
  const r = await mirrorInstallers({ ...both, win: null }, ok);
  assert.equal(r.mirrored, false);
  assert.equal(r.winUrl, null);
  assert.equal(r.macUrl, "https://mirror/seadrive-3.0.12.pkg");
});

test("not mirrored when one upload fails; that platform falls back to the official URL", async () => {
  const r = await mirrorInstallers(both, async (src, ext, v) => {
    if (ext === "msi") throw new Error("boom");
    return ok(src, ext, v);
  });
  assert.equal(r.mirrored, false);
  assert.equal(r.winUrl, both.win);
  assert.equal(r.macUrl, "https://mirror/seadrive-3.0.12.pkg");
});

const latest: SeaDriveLatest = {
  version: "3.0.12",
  mac_url: "m",
  win_url: "w",
  source: { mac: null, win: null },
  mirrored: true,
  checked_at: "t",
};

test("recordLatest returns false when the database rejects the write (#1100)", async () => {
  const r = await recordLatest(async () => ({ error: { message: "denied" } }), latest, { ...latest, version: "3.0.9" }, "t");
  assert.equal(r, false);
});

test("recordLatest returns true when the write succeeds", async () => {
  let row: unknown;
  const r = await recordLatest(async (x) => {
    row = x;
    return { error: null };
  }, latest, null, "t");
  assert.equal(r, true);
  assert.deepEqual((row as { value: unknown }).value, latest);
});

test("saveLatest returns true for a real-shaped success { data: null, error: null }", async () => {
  const errMock = mock.method(logger, "error", () => {});
  try {
    // PostgrestBuilder is a thenable rather than a native Promise.
    const r = await saveLatest(
      () => Promise.resolve({ data: null, error: null }),
      latest,
      null,
      "2026-12-01T00:00:00.000Z",
      "record",
    );
    assert.equal(r, true);
    assert.equal(errMock.mock.callCount(), 0);
  } finally {
    errMock.mock.restore();
  }
});

test("saveLatest returns false and logs versions when the upsert throws", async () => {
  const errMock = mock.method(logger, "error", () => {});
  try {
    const r = await saveLatest(
      async () => {
        throw new Error("network timeout");
      },
      latest,
      { ...latest, version: "3.0.9", mirrored: true },
      "2026-12-01T00:00:00.000Z",
      "record",
    );
    assert.equal(r, false);
    assert.equal(errMock.mock.callCount(), 1);
    const [msg, meta] = errMock.mock.calls[0].arguments;
    assert.match(String(msg), /failed to save latest/);
    assert.deepEqual(meta, {
      attempted_version: "3.0.12",
      published_version: "3.0.9",
      published_mirrored: true,
      reason: "record",
      error: "network timeout",
    });
  } finally {
    errMock.mock.restore();
  }
});

test("saveLatest logs published_version null when nothing was published", async () => {
  const errMock = mock.method(logger, "error", () => {});
  try {
    const r = await saveLatest(
      async () => ({ data: null, error: { message: "schema cache miss" } }),
      latest,
      null,
      "2026-12-01T00:00:00.000Z",
      "record",
    );
    assert.equal(r, false);
    assert.equal(errMock.mock.callCount(), 1);
    const [, meta] = errMock.mock.calls[0].arguments;
    assert.deepEqual(meta, {
      attempted_version: "3.0.12",
      published_version: null,
      published_mirrored: null,
      reason: "record",
      error: "schema cache miss",
    });
  } finally {
    errMock.mock.restore();
  }
});

test("saveLatest logs attempted and published versions on a returned error", async () => {
  const errMock = mock.method(logger, "error", () => {});
  try {
    const r = await saveLatest(
      async () => ({ data: null, error: { message: "permission denied" } }),
      latest,
      { ...latest, version: "3.0.10", mirrored: false },
      "2026-12-01T00:00:00.000Z",
      "checked_at",
    );
    assert.equal(r, false);
    assert.equal(errMock.mock.callCount(), 1);
    const [, meta] = errMock.mock.calls[0].arguments;
    assert.deepEqual(meta, {
      attempted_version: "3.0.12",
      published_version: "3.0.10",
      published_mirrored: false,
      reason: "checked_at",
      error: "permission denied",
    });
  } finally {
    errMock.mock.restore();
  }
});

test("settings read failure writes nothing", async () => {
  const errMock = mock.method(logger, "error", () => {});
  try {
    await assert.rejects(
      () => readConfig(["SEADRIVE_LATEST"], async () => ({ data: null, error: { message: "conn refused" } })),
      /admin_config read failed: conn refused/,
    );

    let upserts = 0;
    let fetches = 0;
    await runMirrorWith({
      readConfig: () => readConfig(["SEADRIVE_LATEST"], async () => ({ data: null, error: { message: "conn refused" } })),
      upsertLatest: async () => {
        upserts += 1;
        return { error: null };
      },
      fetchPage: async () => {
        fetches += 1;
        throw new Error("should not fetch");
      },
    });

    assert.equal(upserts, 0);
    assert.equal(fetches, 0);
    assert.equal(errMock.mock.callCount(), 1);
    assert.equal(errMock.mock.calls[0].arguments[0], "seadrive-mirror: settings unreadable; skipping run");
  } finally {
    errMock.mock.restore();
  }
});

test("existing object is not re-uploaded", async () => {
  const cfg: SpacesCfg = {
    key: "k",
    secret: "s",
    region: "nyc3",
    bucket: "popdam-bucket",
    baseUrl: "https://cdn.example.com",
  };
  const sent: unknown[] = [];
  let fetchCalled = 0;

  const s3Hit = {
    async send(cmd: unknown) {
      sent.push(cmd);
      if (cmd instanceof HeadObjectCommand) return { ContentLength: 52_000_000 };
      throw new Error("unexpected PutObjectCommand when object already exists");
    },
  };

  assert.equal(await objectExists(s3Hit, cfg, "seadrive/seadrive-3.0.12.pkg"), true);
  const url = await mirrorOne(
    s3Hit,
    cfg,
    "https://www.seafile.com/seadrive-3.0.12.pkg",
    "pkg",
    "3.0.12",
    objectExists,
    async () => {
      fetchCalled += 1;
      throw new Error("should not download");
    },
  );
  assert.equal(url, "https://cdn.example.com/seadrive/seadrive-3.0.12.pkg");
  assert.equal(fetchCalled, 0);
  assert.equal(sent.every((c) => c instanceof HeadObjectCommand), true);

  // 404 or HEAD error falls back to download + upload.
  const sentMiss: unknown[] = [];
  const s3Miss = {
    async send(cmd: unknown) {
      sentMiss.push(cmd);
      if (cmd instanceof HeadObjectCommand) {
        const err = new Error("NotFound");
        (err as { $metadata?: { httpStatusCode: number } }).$metadata = { httpStatusCode: 404 };
        throw err;
      }
      return {};
    },
  };
  assert.equal(await objectExists(s3Miss, cfg, "seadrive/seadrive-3.0.12.pkg"), false);
  const uploadedUrl = await mirrorOne(
    s3Miss,
    cfg,
    "https://www.seafile.com/seadrive-3.0.12.pkg",
    "pkg",
    "3.0.12",
    objectExists,
    async () => new Response("pkg-bytes", { status: 200, headers: { "content-length": "9" } }),
  );
  assert.equal(uploadedUrl, "https://cdn.example.com/seadrive/seadrive-3.0.12.pkg");
  assert.equal(sentMiss.some((c) => c instanceof PutObjectCommand), true);
});

test("unmirrored result does not replace a mirrored entry of the same version", async () => {
  let upsertCalls = 0;
  const saved = await saveLatest(
    async () => {
      upsertCalls += 1;
      return { error: null };
    },
    { ...latest, mac_url: both.mac, win_url: both.win, mirrored: false },
    { ...latest, mirrored: true },
    "2026-12-01T00:00:00.000Z",
    "record",
  );
  assert.equal(saved, false);
  assert.equal(upsertCalls, 0);

  // End-to-end through runMirrorWith when existing is mirrored for same version.
  const written: SeaDriveLatest[] = [];
  await runMirrorWith({
    readConfig: async <T = unknown>(keys: string[]): Promise<Record<string, T>> => {
      if (keys.includes("SEADRIVE_LATEST")) {
        return {
          SEADRIVE_LATEST: { ...latest, mirrored: true, checked_at: "2026-01-01T00:00:00.000Z" } as T,
        };
      }
      return {} as Record<string, T>;
    },
    fetchPage: async () =>
      new Response(
        `<a href="${both.mac}">mac</a><a href="${both.win}">win</a>`,
        { status: 200 },
      ),
    upsertLatest: async (row) => {
      written.push(row.value);
      return { error: null };
    },
    now: () => new Date("2026-01-15T00:00:00.000Z").getTime(),
  });
  assert.equal(written.length, 1);
  assert.equal(written[0].mirrored, true);
  assert.equal(written[0].checked_at, "2026-01-15T00:00:00.000Z");
});

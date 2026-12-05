import { beforeEach, expect, it, vi } from "vitest";
import { createSpacesUploader } from "../../../packages/agent-common/src/spaces-uploader";

const { build, send } = vi.hoisted(() => ({ build: vi.fn(), send: vi.fn() }));
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class {
    send = send;
    constructor(config: unknown) { build(config); }
  },
  PutObjectCommand: class {
    constructor(public input: unknown) {}
  },
}));

const defaults = () => ({
  bucket: "original", region: "nyc3", key: "fixture", secret: "fixture", endpoint: "https://storage.invalid",
});
const key = "thumbnails/example.jpg";
const body = Buffer.from("image");
beforeEach(() => vi.clearAllMocks());

for (const policy of ["eager-if-changed", "always-lazy"] as const) {
  it(`preserves upload settings and client lifetime for ${policy}`, async () => {
    const uploader = createSpacesUploader({ defaults, reinitPolicy: policy });
    const eager = policy === "eager-if-changed";
    await uploader.uploadToSpaces(key, body);
    expect(build).toHaveBeenCalledTimes(1);

    expect(uploader.reinitialize({})).toBe(!eager);
    expect(build).toHaveBeenCalledTimes(1);
    await uploader.uploadToSpaces(key, body);
    const afterNoOp = eager ? 1 : 2;
    expect(build).toHaveBeenCalledTimes(afterNoOp);

    expect(uploader.reinitialize({ bucket: "updated", region: "sfo3" })).toBe(true);
    expect(build).toHaveBeenCalledTimes(afterNoOp + (eager ? 1 : 0));
    expect(await uploader.uploadToSpaces(key, body)).toBe(
      `https://updated.sfo3.digitaloceanspaces.com/${key}`,
    );
    expect(build).toHaveBeenCalledTimes(afterNoOp + 1);
    expect(build).toHaveBeenLastCalledWith(expect.objectContaining({ region: "sfo3" }));
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ input: {
      Bucket: "updated", Key: key, Body: body, ContentType: "image/jpeg",
      ACL: "public-read", CacheControl: "public, max-age=31536000, immutable",
    } }));
  });
}

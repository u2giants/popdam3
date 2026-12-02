import test from "node:test";
import assert from "node:assert/strict";
import { downloadPdf, errorMessage, processBatch, processForm, PermanentFormError, type FormDeps, type FormResult } from "./factory-approval-ocr.js";

const LMS = "Manufacturer Name: Acme Crafts Co Ltd\nManufacturer Code: L-12813\n";
const job = (over: Record<string, unknown> = {}) =>
  ({ id: "f1", program: "nbcu", file_name: "a.pdf", download_url: "https://x/a.pdf", attempts: 1, ...over });

function deps(over: Partial<FormDeps> = {}) {
  const saved: FormResult[] = [];
  const d: FormDeps = {
    download: async () => Buffer.from("pdf"),
    readText: async () => LMS,
    complete: async (r) => { saved.push(r); },
    ...over,
  };
  return { d, saved };
}

test("success records the parsed fields", async () => {
  const { d, saved } = deps();
  await processForm(job(), d);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].number, "L-12813");
  assert.equal(saved[0].error, null);
});

test("transient download failure under 3 attempts records nothing", async () => {
  const { d, saved } = deps({ download: async () => { throw new Error("download HTTP 503"); } });
  await processForm(job({ attempts: 2 }), d);
  assert.equal(saved.length, 0);
});

test("transient failure on attempt 3 records failed with gave-up reason", async () => {
  const { d, saved } = deps({ readText: async () => { throw new Error("no embedded text and Indra OCR is not available"); } });
  await processForm(job({ attempts: 3 }), d);
  assert.match(saved[0].error ?? "", /^gave up after 3 attempts: no embedded text/);
});

test("permanent content failure records failed on first attempt", async () => {
  const { d, saved } = deps({ readText: async () => "nothing useful here" });
  await processForm(job(), d);
  assert.match(saved[0].error ?? "", /could not find the LMS manufacturer/);
});

test("unknown program is a permanent failure", async () => {
  const { d, saved } = deps();
  await processForm(job({ program: "warner" }), d);
  assert.match(saved[0].error ?? "", /unsupported program warner/);
});

test("success-path completion failure is not recorded as a content failure", async () => {
  const saved: FormResult[] = [];
  const { d } = deps({ complete: async (r) => { saved.push(r); throw new Error("network down"); } });
  await assert.rejects(processForm(job(), d), /network down/);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].error, null);
});

test("non-Error throw is reported as text", async () => {
  assert.equal(errorMessage("boom"), "boom");
  assert.equal(errorMessage(undefined), "undefined");
  const { d, saved } = deps({ download: async () => { throw "string thrown"; } });
  await processForm(job({ attempts: 3 }), d);
  assert.match(saved[0].error ?? "", /string thrown/);
});

test("one failing job does not stop the batch", async () => {
  const seen: string[] = [];
  const { d } = deps({ complete: async (r) => { seen.push(r.form_id); if (r.form_id === "a") throw new Error("save failed"); } });
  await processBatch([job({ id: "a" }), job({ id: "b" })], d);
  assert.deepEqual(seen, ["a", "b"]);
});

const res = (body: BodyInit | null, init: ResponseInit & { headers?: Record<string, string> } = {}) =>
  (async () => new Response(body, init)) as unknown as typeof fetch;

test("HTTP 404 is permanent; 403 and 5xx are transient", async () => {
  await assert.rejects(downloadPdf("u", res(null, { status: 404 })), PermanentFormError);
  await assert.rejects(downloadPdf("u", res(null, { status: 403 })), (e) => !(e instanceof PermanentFormError));
  await assert.rejects(downloadPdf("u", res(null, { status: 502 })), (e) => !(e instanceof PermanentFormError));
});

test("declared size over the cap is refused before reading", async () => {
  await assert.rejects(downloadPdf("u", res("x", { status: 200, headers: { "content-length": "999" } }), 10), PermanentFormError);
});

test("body over the cap aborts without buffering it all", async () => {
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) { pulled++; c.enqueue(new Uint8Array(8)); if (pulled > 1000) c.close(); },
  });
  await assert.rejects(downloadPdf("u", res(stream, { status: 200 }), 20), /file over/);
  assert.ok(pulled < 10, `pulled ${pulled} chunks`);
});

test("download within the cap returns the bytes", async () => {
  const buf = await downloadPdf("u", res("hello", { status: 200 }), 10);
  assert.equal(buf.toString(), "hello");
});

test("download timeout is transient", async () => {
  const f = (async () => { throw new DOMException("timed out", "TimeoutError"); }) as unknown as typeof fetch;
  await assert.rejects(downloadPdf("u", f), (e) => !(e instanceof PermanentFormError));
});

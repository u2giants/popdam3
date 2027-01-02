/**
 * Factory approval form reader (shared-db#7070): Disney FAMA and NBCU LMS PDFs
 * uploaded in DesignFlow. Claims pending forms, reads embedded PDF text (or Indra
 * OCR when the pages have none), parses the fields, and records the result.
 *
 * Errors (#1341): a form whose content cannot be read goes to `failed` with the
 * reason (PermanentFormError). Anything else (network, timeout, expired link,
 * Indra missing, the completion call itself) is transient: nothing is recorded
 * and the database lease re-offers the form in 30 minutes, until MAX_ATTEMPTS.
 */
import type { FactoryApprovalFormJob } from "./common/agent-contract.js";
import { logger } from "./common/logger.js";
import { indraPython, ocrPngsWithIndra } from "./common/indra-ocr.js";
import { parseFactoryApprovalForm, UnsupportedProgramError } from "./common/factory-approval-parse.js";
import * as api from "./api-client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dynamicImport = new Function("m", "return import(m)") as (m: string) => Promise<any>;

const MAX_PAGES = 6;
export const MAX_BYTES = 50 * 1024 * 1024;
const MIN_EMBEDDED_CHARS = 80;
const DOWNLOAD_TIMEOUT_MS = 60_000;
export const MAX_ATTEMPTS = 3;

/** The form itself cannot be read; retrying will not help. */
export class PermanentFormError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentFormError";
  }
}

export function errorMessage(e: unknown): string {
  return String((e as Error)?.message ?? e).slice(0, 1000);
}

/** Download with a timeout; never holds more than maxBytes in memory. */
export async function downloadPdf(url: string, fetchFn: typeof fetch = fetch, maxBytes = MAX_BYTES): Promise<Buffer> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (res.status === 404 || res.status === 410) throw new PermanentFormError(`download HTTP ${res.status}`);
  if (!res.ok) throw new Error(`download HTTP ${res.status}`);
  const tooBig = `file over ${Math.round(maxBytes / 1024 / 1024)} MB`;
  const declared = Number(res.headers.get("content-length") ?? "");
  if (declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw new PermanentFormError(tooBig);
  }
  if (!res.body) return Buffer.from(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new PermanentFormError(tooBig);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Embedded text first; renders pages for Indra OCR only when there is too little, one page at a time. */
async function readPdfText(pdf: Buffer): Promise<string> {
  const mupdf = await dynamicImport("mupdf");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let doc: any;
  try {
    doc = mupdf.Document.openDocument(pdf, "application/pdf");
  } catch (e) {
    throw new PermanentFormError(`not a readable PDF: ${errorMessage(e)}`);
  }
  try {
    const n = Math.min(doc.countPages(), MAX_PAGES);
    const texts: string[] = [];
    for (let p = 0; p < n; p++) {
      const page = doc.loadPage(p);
      try {
        texts.push(String(page.toStructuredText("preserve-whitespace").asText() ?? ""));
      } finally {
        page.destroy?.();
      }
    }
    const embedded = texts.join("\n").trim();
    if (embedded.replace(/\s+/g, "").length >= MIN_EMBEDDED_CHARS) return embedded;

    const indra = indraPython();
    if (!indra) throw new Error("no embedded text and Indra OCR is not available on this agent");
    const out: string[] = [];
    for (let p = 0; p < n; p++) {
      const page = doc.loadPage(p);
      let png: Buffer;
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const pix = page.toPixmap([2, 0, 0, 2, 0, 0] as any, mupdf.ColorSpace.DeviceRGB, false);
        try {
          png = Buffer.from(pix.asPNG() as Uint8Array);
        } finally {
          pix.destroy?.();
        }
      } finally {
        page.destroy?.();
      }
      out.push(...(await ocrPngsWithIndra(indra, [png])));
    }
    return out.join("\n").trim();
  } finally {
    doc.destroy?.();
  }
}

export type FormResult = Parameters<typeof api.completeFactoryApprovalForm>[0];

export interface FormDeps {
  download: (url: string) => Promise<Buffer>;
  readText: (pdf: Buffer) => Promise<string>;
  complete: (result: FormResult) => Promise<void>;
}

const defaultDeps: FormDeps = {
  download: (url) => downloadPdf(url),
  readText: readPdfText,
  complete: (r) => api.completeFactoryApprovalForm(r),
};

function failure(formId: string, ocrText: string | null, error: string): FormResult {
  return {
    form_id: formId, ocr_text: ocrText, name: null, number: null, expires_on: null,
    issued_on: null, form_reference: null, aliases: null, error,
  };
}

/** Read one form. Throws only when saving the result failed (transient; the lease retries). */
export async function processForm(job: FactoryApprovalFormJob, deps: FormDeps = defaultDeps): Promise<void> {
  let ocrText: string | null = null;
  let result: FormResult;
  try {
    const buf = await deps.download(job.download_url);
    ocrText = await deps.readText(buf);
    if (!ocrText) throw new PermanentFormError("no text found in form");
    let f;
    try {
      f = parseFactoryApprovalForm(job.program, ocrText);
    } catch (e) {
      if (e instanceof UnsupportedProgramError) throw new PermanentFormError(e.message);
      throw e;
    }
    if (!f.name && !f.number) {
      throw new PermanentFormError(`could not find the ${job.program === "disney" ? "FAMA facility" : "LMS manufacturer"} name or number`);
    }
    result = {
      form_id: job.id, ocr_text: ocrText, name: f.name, number: f.number, expires_on: f.expiresOn,
      issued_on: f.issuedOn, form_reference: f.formReference, aliases: f.aliases, error: null,
    };
  } catch (e) {
    const msg = errorMessage(e);
    const attempts = Number(job.attempts) || 1;
    if (e instanceof PermanentFormError) {
      logger.warn("Factory approval form failed", { formId: job.id, error: msg });
      result = failure(job.id, ocrText, msg);
    } else if (attempts >= MAX_ATTEMPTS) {
      logger.warn("Factory approval form gave up", { formId: job.id, attempts, error: msg });
      result = failure(job.id, ocrText, `gave up after ${attempts} attempts: ${msg}`.slice(0, 1000));
    } else {
      logger.warn("Factory approval form will retry", { formId: job.id, attempts, error: msg });
      return;
    }
  }
  await deps.complete(result);
  if (!result.error) logger.info("Factory approval form read", { formId: job.id, program: job.program, number: result.number });
}

/** Process a batch; one failing job never stops the rest. */
export async function processBatch(jobs: FactoryApprovalFormJob[], deps: FormDeps = defaultDeps): Promise<void> {
  for (const job of jobs) {
    try {
      await processForm(job, deps);
    } catch (e) {
      logger.warn("Factory approval form result not saved (will retry)", { formId: job.id, error: errorMessage(e) });
    }
  }
}

let running = false;

/** One pass: drain pending forms, 5 at a time. Never throws. */
export async function runFactoryApprovalOcr(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (let round = 0; round < 20; round++) {
      const jobs = await api.claimFactoryApprovalForms(5);
      if (jobs.length === 0) break;
      await processBatch(jobs);
    }
  } catch (e) {
    logger.warn("Factory approval OCR pass failed (will retry)", { error: errorMessage(e) });
  } finally {
    running = false;
  }
}

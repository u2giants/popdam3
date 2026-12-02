// Pure checks for the factory approval form routes in agent-api (#1341).

export const FACTORY_FORM_MAX_ATTEMPTS = 3;
export const OCR_TEXT_MAX_CHARS = 200_000;
const ALIAS_MAX = 10;
const ALIAS_MAX_CHARS = 200;
const NAME_MAX_CHARS = 300;
const CODE_MAX_CHARS = 40;

/** Only the Windows render agent reads factory approval forms. */
export function isWindowsAgent(agentType: unknown): boolean {
  return agentType === "windows-render";
}

export function isSupportedProgram(program: unknown): program is "disney" | "nbcu" {
  return program === "disney" || program === "nbcu";
}

/**
 * A storage signing error: "permanent" when the file is missing or the form has
 * used its tries (record it failed), else "retry" (leave it for the lease).
 */
export function classifySignError(message: string, attempts: number): "permanent" | "retry" {
  if (/not\s*found|\b404\b/i.test(message)) return "permanent";
  return attempts >= FACTORY_FORM_MAX_ATTEMPTS ? "permanent" : "retry";
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t && t.length <= max ? t : null;
};
/** A real calendar date in YYYY-MM-DD form (rejects 2026-02-31). */
const date = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? t : null;
};

export interface FactoryFormCompletion {
  formId: string | null;
  ocrText: string | null;
  name: string | null;
  number: string | null;
  expiresOn: string | null;
  issuedOn: string | null;
  formReference: string | null;
  aliases: string[] | null;
  error: string | null;
}

/** Trim and cap the agent's completion body; over-long or malformed values become null. */
export function sanitizeCompletion(body: Record<string, unknown>): FactoryFormCompletion {
  const ocr = typeof body.ocr_text === "string" ? body.ocr_text.trim().slice(0, OCR_TEXT_MAX_CHARS) : "";
  const seen = new Set<string>();
  const aliases: string[] = [];
  if (Array.isArray(body.aliases)) {
    for (const a of body.aliases) {
      if (aliases.length >= ALIAS_MAX) break;
      if (typeof a !== "string") continue;
      const t = a.trim().slice(0, ALIAS_MAX_CHARS);
      if (!t || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      aliases.push(t);
    }
  }
  const error = typeof body.error === "string" && body.error.trim() ? body.error.trim().slice(0, 1000) : null;
  return {
    formId: text(body.form_id, 64),
    ocrText: ocr || null,
    name: text(body.name, NAME_MAX_CHARS),
    number: text(body.number, CODE_MAX_CHARS),
    expiresOn: date(body.expires_on),
    issuedOn: date(body.issued_on),
    formReference: text(body.form_reference, CODE_MAX_CHARS),
    aliases: aliases.length ? aliases : null,
    error,
  };
}

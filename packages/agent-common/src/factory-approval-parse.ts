/**
 * Parsers for factory approval forms read by the Indra worker
 * (core.factory_approval_form, shared-db#7070):
 *   - Disney FAMA ("FACILITY AND MERCHANDISE AUTHORIZATION")
 *   - NBCUniversal LMS letters (e.g. "WAIVER APPROVAL")
 * Input is page text (embedded PDF text or Indra OCR), output feeds
 * core.record_factory_approval_form_ocr.
 */

export interface FactoryApprovalFields {
  name: string | null;
  number: string | null;
  issuedOn: string | null; // YYYY-MM-DD
  expiresOn: string | null; // YYYY-MM-DD
  formReference: string | null;
  aliases: string[] | null;
}

export type FactoryApprovalProgram = "disney" | "nbcu";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function iso(y: number, m: number, d: number): string | null {
  if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Parses MM/DD/YYYY, YYYY-MM-DD, "May 28, 2027" and "28 May 2027". */
export function parseFormDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const s = text.trim();
  let m = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/);
  if (m) return iso(+m[3], +m[1], +m[2]);
  m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (m &&MONTHS[m[1].slice(0, 3).toLowerCase()]) return iso(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return iso(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
  return null;
}

function lines(text: string): string[] {
  return text.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim());
}

const LABEL_LIKE = /^[A-Z][A-Za-z0-9 ()/&'.-]{1,60}:\s*/;

/**
 * Value for a label: text after the label on the same line, else the next
 * non-empty line (when that line is not itself another label).
 */
function valueAfter(ls: string[], label: RegExp): string | null {
  for (let i = 0; i < ls.length; i++) {
    const m = ls[i].match(label);
    if (!m) continue;
    const rest = ls[i].slice((m.index ?? 0) + m[0].length).trim();
    if (rest) return rest;
    for (let j = i + 1; j < ls.length && j <= i + 3; j++) {
      if (!ls[j]) continue;
      if (LABEL_LIKE.test(ls[j])) break;
      return ls[j];
    }
  }
  return null;
}

/** Lines under a heading until the next label-looking line or blank gap. */
function linesAfter(ls: string[], label: RegExp, stop: RegExp): string[] {
  const out: string[] = [];
  for (let i = 0; i < ls.length; i++) {
    const m = ls[i].match(label);
    if (!m) continue;
    const rest = ls[i].slice((m.index ?? 0) + m[0].length).trim();
    if (rest) out.push(rest);
    for (let j = i + 1; j < ls.length; j++) {
      const l = ls[j];
      if (!l) { if (out.length) break; continue; }
      if (stop.test(l) || LABEL_LIKE.test(l)) break;
      out.push(l);
    }
    break;
  }
  return out;
}

export function detectFactoryApprovalProgram(text: string): FactoryApprovalProgram | null {
  if (/FACILITY\s+AND\s+MERCHANDISE\s+AUTHORI[SZ]ATION|FAMA\s+ID|\bFAC-\d{4,}/i.test(text)) return "disney";
  if (/Manufacturer\s+Code|NBC\s*Universal|\bNBCU\b|Universal\s+Products/i.test(text)) return "nbcu";
  return null;
}

const FAC_TAIL = /\(?\s*FAC\s*-\s*\d{4,}\s*\)?\s*$/i;
/** The single distinct item, or null when there are none or several (missing beats wrong). */
function uniqueOrNull<T>(items: T[]): T | null {
  const distinct = [...new Set(items)];
  return distinct.length === 1 ? distinct[0] : null;
}

const COMPANY_WORD =/\b(co\.?|ltd\.?|limited|company|corp\.?|corporation|factory|industr(?:y|ial)\s+co|products)\b/i;

/**
 * FAMA PDFs are fillable forms: embedded text often lists every label first and
 * every value later, out of order. Use the label when its value follows it,
 * else recognise each value by its shape.
 */
export function parseFamaForm(text: string): FactoryApprovalFields {
  const ls = lines(text);
  // Labelled value first; else the facility line only when exactly one exists.
  const facLines = ls.filter((l) => FAC_TAIL.test(l) && l.replace(FAC_TAIL, "").trim().length > 2);
  const rawName = valueAfter(ls, /FACILITY\s+NAME\s*:/i) ?? uniqueOrNull(facLines);
  let name: string | null = null;
  let number: string | null = null;
  if (rawName) {
    const fac = rawName.match(/FAC\s*-\s*(\d{4,})/i);
    if (fac) number = `FAC-${fac[1]}`;
    name = rawName.replace(FAC_TAIL, "").replace(/^FACILITY\s+NAME\s*:\s*/i, "").trim() || null;
  }
  if (!number) {
    number = uniqueOrNull([...text.matchAll(/\bFAC\s*-\s*(\d{4,})\b/gi)].map((m) => `FAC-${m[1]}`));
  }

  // FAMA ID: first letter+digit token in the labelled value; else a unique bare token
  // line, and only when the form has a FAMA ID label at all.
  const REF = /\b(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{8,16}\b/;
  const isRefLine = (l: string) => /^[A-Z0-9]{8,16}$/.test(l) && /[A-Z]/.test(l) && /\d/.test(l);
  const FAMA_ID = /FAMA\s+ID\s*(?:#|NO\.?|NUMBER)?\s*:?/i;
  const refRaw = valueAfter(ls, FAMA_ID);
  const formReference = refRaw?.match(REF)?.[0]
    ?? (ls.some((l) => FAMA_ID.test(l)) ? uniqueOrNull(ls.filter(isRefLine)) : null);

  // Issue date: labelled; else the only bare date, and only when no expiry label exists.
  const bareDates = ls.filter((l) => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(l));
  const hasExpiryLabel = ls.some((l) => /Expir(?:ation|y|es)\s+Date/i.test(l));
  const issuedOn = parseFormDate(valueAfter(ls, /Issu(?:ance|ed)\s+Date\s*:/i))
    ?? (bareDates.length === 1 && !hasExpiryLabel ? parseFormDate(bareDates[0]) : null);

  // Aliases: labelled lines when the label is followed by values; otherwise company-like
  // lines that are neither the facility nor the licensee (POP Creations, COM- code).
  let aliases = linesAfter(ls, /FACILITY\s+ALIAS\s+NAME\(?S?\)?\s*:/i, /^(FACILITY|FAMA|ISSUANCE|LICENSEE|VENDOR|STREET|ADDRESS)\b/i)
    .filter((l) => !/^(N\/?A|none)$/i.test(l));
  // Accepted limitation: short aliases with no company word are found only via the label.
  if (aliases.length === 0) {
    const facTexts = facLines.map((f) => f.toLowerCase());
    aliases = ls.filter((l) => l.length <= 120 && COMPANY_WORD.test(l) && !FAC_TAIL.test(l)
      && !/\(COM-\d+\)|\(VEN-\d+\)|\bDBA\b|POP CREATIONS|Disney|Licensee|Vendor|Facility|Authori[sz]ation/i.test(l)
      && !/\d{3,}/.test(l)
      && !facTexts.some((f) => f.startsWith(l.toLowerCase())));
  }
  const seen = new Set<string>(name ? [name.toLowerCase()] : []);
  aliases = aliases.filter((a) => {
    const k = a.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map((a) => a.slice(0, 200)).slice(0, 10);
  return {
    name,
    number,
    issuedOn,
    expiresOn: parseFormDate(valueAfter(ls, /Expir(?:ation|y|es)\s+Date\s*:/i)),
    formReference,
    aliases: aliases.length ? aliases : null,
  };
}

export function parseNbcuLmsForm(text: string): FactoryApprovalFields {
  const ls = lines(text);
  const name = valueAfter(ls, /Manufacturer\s+Name\s*:/i) ?? valueAfter(ls, /Factory\s+Name\s*:/i);
  const codeRaw = valueAfter(ls, /Manufacturer\s+(?:Code|ID|Number)\s*:/i) ?? valueAfter(ls, /Factory\s+(?:Code|ID)\s*:/i);
  // Keep the whole code (letter prefix included), upper-cased: "abc12345" -> "ABC12345", "L - 12813" -> "L-12813".
  const number = (codeRaw?.match(/\b[A-Z]{1,3}(?:\s*-\s*)?\d{3,}\b/i)?.[0] ?? codeRaw?.match(/^(?:ID\s+)?(\d{3,})$/i)?.[1])
    ?.replace(/\s+/g, "").toUpperCase() ?? null;
  const issued = valueAfter(ls, /Issue(?:d)?\s+Date\s*:/i) ?? valueAfter(ls, /Date\s+Issued\s*:/i);
  const expires = valueAfter(ls, /(?:Approval\s+)?Expir(?:ation|y)\s+Date\s*:/i) ?? valueAfter(ls, /Expires\s*(?:on)?\s*:/i);
  return {
    name: name?.trim() || null,
    number,
    issuedOn: parseFormDate(issued),
    expiresOn: parseFormDate(expires),
    formReference: null,
    aliases: null,
  };
}

/** Same caps as agent-api sanitizeCompletion. */
const NAME_MAX_CHARS = 300;
const CODE_MAX_CHARS = 40;

export class UnsupportedProgramError extends Error {
  constructor(program: unknown) {
    super(`unsupported program ${String(program).slice(0, 40)}`);
    this.name = "UnsupportedProgramError";
  }
}

/**
 * Parse by the program the form was uploaded under; null name and number means unreadable.
 * Any program other than "disney" or "nbcu" throws UnsupportedProgramError.
 */
export function parseFactoryApprovalForm(program: unknown, text: string): FactoryApprovalFields {
  if (program !== "disney" && program !== "nbcu") throw new UnsupportedProgramError(program);
  const f = program === "disney" ? parseFamaForm(text) : parseNbcuLmsForm(text);
  // Match the API's caps so an over-long value fails here instead of being dropped after "done".
  return {
    ...f,
    name: f.name && f.name.length <= NAME_MAX_CHARS ? f.name : null,
    number: f.number && f.number.length <= CODE_MAX_CHARS ? f.number : null,
    formReference: f.formReference && f.formReference.length <= CODE_MAX_CHARS ? f.formReference : null,
  };
}

/**
 * Which design files a newer file has replaced (#2748). The rule itself is a business
 * ruling: popcre/shared-db docs/business-rules/digital-assets-and-file-integrity.md,
 * "Superseded design files". No database, no clock, no settings.
 *
 * A port of the reference script described in docs/plans/issue-2748-superseded-label.md.
 * A wrong label is worse than a missing one, so change a pattern only with a new ruling
 * and a new comparison with that script.
 */

/** A row of `assets` that is neither deleted nor missing. */
export interface DesignFile {
  id: string;
  file_type: string;
  filename: string;
  relative_path: string;
  file_size: number | null;
  modified_at: string;
}

export interface Superseded {
  reason: "name" | "folder";
  newerAssetId: string | null;
}

interface Entry {
  id: string;
  folder: string;
  ext: string;
  /** The normalised name without its ending. */
  key: string;
  size: number;
  /** Saved date in milliseconds. */
  time: number;
}

export const DESIGN_FILE_TYPES = ["ai", "psd", "pdf"] as const;

const SAME_SAVE_MS = 3600 * 1000;
const MONTH = "january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec";
const MM = String.raw`(?:0?[1-9]|1[0-2])`;
const DD = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const YY = String.raw`(?:20)?(?:1\d|2[0-7])`;
const SEP = "[ .]";

/** What marks a newer file, at the end of the normalised name. The order matters. */
const MARKER_TEXTS: Array<[kind: string, pattern: string]> = [
  ["paren", String.raw` ?\(\d{1,2}\)`],
  ["date", String.raw`[ .(]?(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:1\d|2[0-7])\)?`],
  ["date8", String.raw`[ .(]?(?:(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])20[12]\d|20[12]\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))\)?`],
  ["dateparts", String.raw`[ .(]${MM}${SEP}${DD}${SEP}${YY}\)?`],
  ["dateiso", String.raw`[ .(]20[12]\d${SEP}${MM}${SEP}${DD}\)?`],
  ["datename", String.raw`[ .(](?:\d{1,2} ?)?(?:${MONTH})\.? ?\d{1,4}(?:[ ,]+\d{2,4})?\)?`],
  ["versionN", String.raw`[ .(]?(?:version|vers|ver) ?\.? ?\d{1,2}\)?`],
  ["vN", String.raw`(?:[ .(]v|(?<=[a-z\d])v)[ .]?\d{1,2}(?:\.\d)?\)?`],
  ["vNletter", String.raw`[ .(]v ?\d{1,2}[a-e]\)?`],
  ["revN", String.raw`[ .(]?rev(?:ision|ised)? ?\d{1,2}\)?`],
  ["RN", String.raw`[ .(]r ?\d\)?`],
  ["roundN", String.raw`[ .(](?:round|rd) ?\d\)?`],
  ["revised", String.raw`[ .(]?(?:revised|revise|revisions?|revisado|reviced|revized)\)?`],
  ["rev", String.raw`(?:[ .(]rev|(?<=[a-z0-9])rev)\.?\)?`],
  ["updated", String.raw`[ .(]?(?:updated|update|updates|upd|updtd|actualizado)\)?`],
  ["newest", String.raw`[ .(](?:newest|latest|most recent|current)\)?`],
  ["new", String.raw`[ .(]new\)?`],
  ["finalN", String.raw`[ .(](?:final|fnl) ?\d{1,2}\)?`],
  ["final", String.raw`[ .(]?(?:final|fnl)\)?`],
  ["fixed", String.raw`[ .(](?:corrected|correction|corrections|correct|fixed|fix|fixes|corregido|modified|mod|changed|changes|change|adjusted)\)?`],
  ["edit", String.raw`[ .(](?:edited|edit|edits|editado)\)?`],
  ["remake", String.raw`[ .(]?(?:remake|redo|remade|reworked|rework)\)?`],
  ["replacement", String.raw`[ .(](?:replacement|replaced)\)?`],
];
const MARKERS = MARKER_TEXTS.map(([kind, pattern]) => ({ kind, pattern: new RegExp(`(?:${pattern})$`) }));

const DATES = new Set(["date", "date8", "dateparts", "dateiso", "datename"]);
/** Glued to the word before it, one of these may be part of a code. */
const MAYBE_CODE = new Set(["vN", "date", "revN", "versionN"]);
const STYLE_NUMBER = /^(?=.*[a-z])(?=.*\d)[a-z0-9]{9}\d{2,3}$/;
const OLD_FOLDER = /^[\s_\-x.]*(?:z+[ _])?(?:old|olds|old .*|.* old|old_.*|.*_old|archived?|previous.*|.*do[ _]?no?t[ _]use.*)[\s_]*$/i;
const SKIP_FOLDER = /(^|\/)[ _]*(assets?( or files)?|_?fonts?|links|.*assets|references?|stock images?)[ _]*(\/|$)/i;
const NAMED_OLD = /(?:^|[ .(])old ?\d{0,2}\)?$/;

/** JavaScript's own word edge treats an accented letter as the end of a word. */
const WORD = String.raw`[\p{L}\p{N}_]`;
const word = (pattern: string) => new RegExp(`(?<!${WORD})${pattern}(?!${WORD})`, "gu");
const ONE_SPELLING: Array<[RegExp, string]> = [
  [word("tech ?packs?"), "techpack"],
  [word("mock ?up"), "mockup"],
  [word("art ?file"), "artfile"],
  [word(`licen[cs]${WORD}* sheet`), "licensing sheet"],
  [word("j card"), "jcard"],
  [word("close up"), "closeup"],
];

function normalise(stem: string): string {
  const name = stem.toLowerCase().replace(/[\s_-]+/g, " ").replace(/^[ .]+|[ .]+$/g, "");
  return ONE_SPELLING.reduce((text, [pattern, spelling]) => text.replace(pattern, spelling), name);
}

/** The last marker of a name and the name before it, or null. */
function lastMarker(name: string): { kind: string; base: string } | null {
  if (STYLE_NUMBER.test(name) || STYLE_NUMBER.test(name.split(/[ .]/).at(-1) ?? "")) return null;
  for (const { kind, pattern } of MARKERS) {
    const start = name.search(pattern);
    if (start < 3) continue;
    const before = name.slice(0, start);
    // The word before a glued marker must be plain letters (artv2), not a code.
    if (!" .([+".includes(name[start]) && MAYBE_CODE.has(kind) && !/(?:^|[ .()])[a-z]{3,}$/.test(before)) continue;
    const base = before.replace(/^[ .(]+|[ .(]+$/g, "");
    if (base.length >= 3) return { kind, base };
  }
  return null;
}

function withoutMarkers(name: string) {
  const kinds: string[] = [];
  let version: string | undefined;
  let root = name;
  while (kinds.length <= 5) {
    const found = lastMarker(root);
    if (!found || found.base.length < 4) break;
    if (["vN", "vNletter", "versionN"].includes(found.kind)) {
      version ??= root.slice(found.base.length).match(/\d+(?:\.\d|[a-e])?/)?.[0];
    }
    kinds.push(found.kind);
    root = found.base;
  }
  return { root, kinds, version };
}

const hasStyleNumber = (name: string) => name.split(/[ .()]/).some((part) => STYLE_NUMBER.test(part));

function toEntry(file: DesignFile): Entry {
  const slash = file.relative_path.lastIndexOf("/");
  const name = file.relative_path.slice(slash + 1);
  // Only the last part is the ending, and leading dots do not start one.
  const [, stem, ext] = /^(\.*[^.].*?)(\.[^.]*)?$/s.exec(name) ?? [name, name, ""];
  const time = Date.parse(file.modified_at);
  // Comparing with an unknown date would give wrong labels.
  if (Number.isNaN(time)) throw new Error("A design file has no readable saved date");
  return {
    id: file.id,
    folder: file.relative_path.slice(0, Math.max(slash, 0)),
    ext: (ext ?? "").toLowerCase(),
    key: normalise(stem),
    size: Number(file.file_size ?? 0),
    time,
  };
}

/** The last saved one; ties go to the higher id. */
const newest = <T extends Entry>(files: T[]): T =>
  files.reduce((best, file) => file.time > best.time || (file.time === best.time && file.id > best.id) ? file : best);

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** The replaced files by id. `files` must be the whole catalog: a missing newer file means a missing label. */
export function findSuperseded(files: DesignFile[]): Map<string, Superseded> {
  const result = new Map<string, Superseded>();
  const inOldFolder: Entry[] = [];
  const elsewhere: Entry[] = [];
  for (const file of files) {
    if (!(DESIGN_FILE_TYPES as readonly string[]).includes(file.file_type) || file.filename.startsWith(".")) continue;
    const entry = toEntry(file);
    (entry.folder.split("/").some((part) => OLD_FOLDER.test(part)) ? inOldFolder : elsewhere).push(entry);
  }

  // A name and an ending hold no slash, so the joined text is unambiguous.
  const nameAndType = (entry: Entry) => `${entry.key}/${entry.ext}`;
  const outside = groupBy(elsewhere, nameAndType);
  for (const entry of inOldFolder) {
    const twins = outside.get(nameAndType(entry));
    const best = twins && newest(twins);
    // Newer than every file of its name outside: probably the newest file in the wrong folder.
    if (best && best.time < entry.time) continue;
    const linked = best && best.time > entry.time && hasStyleNumber(entry.key);
    result.set(entry.id, { reason: "folder", newerAssetId: linked ? best.id : null });
  }

  const versions: Array<Entry & ReturnType<typeof withoutMarkers>> = [];
  for (const entry of elsewhere) {
    if (entry.folder.toLowerCase().includes("photo") || SKIP_FOLDER.test(entry.folder) || entry.key.includes("conflict")) continue;
    if (NAMED_OLD.test(entry.key)) result.set(entry.id, { reason: "name", newerAssetId: null });
    else versions.push({ ...entry, ...withoutMarkers(entry.key) });
  }

  for (const filesByName of groupBy(versions, (entry) => `${entry.folder}/${entry.ext}/${entry.root}`).values()) {
    if (filesByName.length < 2) continue;
    const plain = filesByName.some((entry) => !entry.kinds.length);
    const styled = hasStyleNumber(filesByName[0].root);
    const group = filesByName.filter((entry) =>
      (!entry.version || (plain && styled)) && (plain || !entry.kinds.includes("paren")));
    if (group.length < 2 || !group.some((entry) => entry.kinds.length)) continue;
    // Numbered design ideas, not versions.
    if (!plain && !styled &&
        !group.some((entry) => entry.kinds.some((kind) => DATES.has(kind)))) continue;
    const winner = newest(group);
    // Name and date disagree.
    if (!winner.kinds.length) continue;
    const version = winner.version;
    if (version && (Number.parseInt(version, 10) < 2 ||
        group.some((entry) => entry.version && entry.version.localeCompare(version, "en", { numeric: true }) > 0))) continue;
    for (const entry of group) {
      if (entry === winner || winner.time - entry.time <= SAME_SAVE_MS || winner.size === entry.size) continue;
      result.set(entry.id, { reason: "name", newerAssetId: winner.id });
    }
  }
  return result;
}

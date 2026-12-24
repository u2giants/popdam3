// Photoshop "Export Paths to Illustrator" files (.ai, creator "Adobe Photoshop(TM)
// Pen Path Export"): old Illustrator 3 PostScript holding only unpainted pen
// paths (die-cut outlines) and no procset. Ghostscript, Poppler and Inkscape
// all fail or draw nothing, so we draw the outlines ourselves as a black stroke.

const PEN_PATH_CREATOR = "%%Creator: Adobe Photoshop(TM) Pen Path Export";

export function isPenPathExport(head: string): boolean {
  return head.startsWith("%!PS-Adobe") && head.includes(PEN_PATH_CREATOR);
}

const PATH_END = new Set(["n", "N", "f", "F", "s", "S", "b", "B"]);
const CLOSING = new Set(["n", "f", "s", "b"]);

/** Converts a Pen Path Export file to an SVG of its outlines; throws when it has none. */
export function penPathExportToSvg(text: string): string {
  const lines = text.split(/\r\n|\r|\n/);
  const bbox = lines
    .map((l) => /^%%(?:HiRes)?BoundingBox:\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => m.slice(1, 5).map(Number))
    .pop();
  if (!bbox || bbox.some((n) => !Number.isFinite(n)) || bbox[2] <= bbox[0] || bbox[3] <= bbox[1]) {
    throw new Error("pen_path: no bounding box");
  }
  const [x0, y0, x1, y1] = bbox;
  const pt = (x: number, y: number) => `${+(x - x0).toFixed(3)} ${+(y1 - y).toFixed(3)}`;

  const paths: string[] = [];
  let d = "";
  let cur: [number, number] = [0, 0];
  let nums: number[] = [];
  for (const line of lines) {
    if (line.startsWith("%")) continue;
    for (const tok of line.trim().split(/\s+/)) {
      if (tok === "") continue;
      const n = Number(tok);
      if (Number.isFinite(n) && /^[-+.\d]/.test(tok)) { nums.push(n); continue; }
      const a = nums;
      nums = [];
      if (tok === "m" && a.length >= 2) {
        const [x, y] = a.slice(-2); d += `M${pt(x, y)} `; cur = [x, y];
      } else if ((tok === "l" || tok === "L") && a.length >= 2) {
        const [x, y] = a.slice(-2); d += `L${pt(x, y)} `; cur = [x, y];
      } else if ((tok === "c" || tok === "C") && a.length >= 6) {
        const [p1, q1, p2, q2, x, y] = a.slice(-6);
        d += `C${pt(p1, q1)} ${pt(p2, q2)} ${pt(x, y)} `; cur = [x, y];
      } else if ((tok === "v" || tok === "V") && a.length >= 4) {
        const [p2, q2, x, y] = a.slice(-4);
        d += `C${pt(cur[0], cur[1])} ${pt(p2, q2)} ${pt(x, y)} `; cur = [x, y];
      } else if ((tok === "y" || tok === "Y") && a.length >= 4) {
        const [p1, q1, x, y] = a.slice(-4);
        d += `C${pt(p1, q1)} ${pt(x, y)} ${pt(x, y)} `; cur = [x, y];
      } else if (PATH_END.has(tok) && d) {
        paths.push((d + (CLOSING.has(tok) ? "Z" : "")).trimEnd());
        d = "";
      }
    }
  }
  if (d) paths.push(d.trimEnd());
  // A move alone (single-anchor path) draws nothing: that would be a blank thumbnail.
  if (!paths.some((p) => /[LC]/.test(p))) throw new Error("pen_path: no paths");

  const w = x1 - x0;
  const h = y1 - y0;
  const stroke = +(Math.max(w, h) / 300).toFixed(3);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`
    + `<rect width="100%" height="100%" fill="#fff"/>`
    + `<path d="${paths.join(" ")}" fill="none" stroke="#000" stroke-width="${stroke}" stroke-linejoin="round"/>`
    + `</svg>`;
}

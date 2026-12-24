import { test } from "node:test";
import assert from "node:assert/strict";
import { isPenPathExport, penPathExportToSvg } from "./pen-path-export";

const SAMPLE = [
  "%!PS-Adobe-2.0",
  "%%Creator: Adobe Photoshop(TM) Pen Path Export 7.0",
  "%%BoundingBox: 0 0 100 50",
  "%%EndComments",
  "0.0 0.0 0.0 1.0 k",
  "0 i 0 J 0 j 1 w 4 M []0 d",
  "%Adobe_Photoshop_Path_Begin:<< /defaultFill false >>",
  "*u",
  "10 40 m",
  "90 40 L",
  "90 10 80 10 70 10 C",
  "60 10 50 20 v",
  "10 20 10 30 y",
  "N",
  "*U",
].join("\r");

test("detects only Photoshop pen path exports", () => {
  assert.equal(isPenPathExport(SAMPLE.slice(0, 256)), true);
  assert.equal(isPenPathExport("%!PS-Adobe-3.0\r%%Creator: Adobe Illustrator(R) 24.0"), false);
  assert.equal(isPenPathExport("%PDF-1.6 %%Creator: Adobe Photoshop(TM) Pen Path Export"), false);
});

test("draws outlines with y flipped into the bounding box", () => {
  const svg = penPathExportToSvg(SAMPLE);
  assert.match(svg, /viewBox="0 0 100 50"/);
  assert.match(svg, /d="M10 10 L90 10 C90 40 80 40 70 40 C70 40 60 40 50 30 C10 30 10 20 10 20"/);
  assert.match(svg, /fill="none" stroke="#000"/);
});

test("rejects a file whose only path is a single anchor", () => {
  const moveOnly = "%!PS-Adobe-2.0\r%%BoundingBox: 0 0 10 10\r5 5 m\r";
  assert.throws(() => penPathExportToSvg(moveOnly + "N\r"), /no paths/);
  assert.throws(() => penPathExportToSvg(moveOnly + "n\r"), /no paths/);
  assert.match(penPathExportToSvg(moveOnly + "N\r1 1 m\r9 9 L\rN\r"), /L9 1/);
});

test("rejects files without paths or bounding box", () => {
  assert.throws(() => penPathExportToSvg("%!PS-Adobe-2.0\r%%BoundingBox: 0 0 10 10\r0 i\r"), /no paths/);
  assert.throws(() => penPathExportToSvg("%!PS-Adobe-2.0\r10 10 m\r20 20 L\rN\r"), /no bounding box/);
});

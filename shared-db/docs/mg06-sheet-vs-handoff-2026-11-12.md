---
summary: Compares Albert's 2026-11-12 MG06 style-move sheet with the MG06 fix handoff; records owner rulings.
kind: ops
status: current
read-when: reconciling Albert's MG06 sheet with the MG06 property-cleanup handoff
---

# Albert's MG06 sheet (2026-11-12) vs the MG06 fix handoff

## Plain-English summary

Albert's sheet and the handoff do different jobs. The sheet moves **individual styles** (584 of
them) from one Property value to a better one, with a reason per style. The handoff asks for a
**list of Property values** (which to inactivate, add, or rename) for Jamielynn. So the sheet
**overlaps** the handoff but does **not supersede** it: it has no inactivate rows, no rename
rows, and no "is this value active" column. Live ColdLion (2026-11-12) shows every value the
sheet points to already exists; five are inactive and need turning back on.

Owner rulings (2026-11-12): the 217 moves from MM "DY/MMF (OPA 361)" to MMF "DY/MM
Family" are **approved** — DY/MM family (OPA 372) is the parent value and DY/MM (DY/ME,
Pluto, etc.) live under it ("there's no DY/MM family (OPA 372) vs. DY/MM. one lives under
the other."). VM/RG **stays inactive**; older styles may still carry it, so moving
VSZ48VMNK01 onto it is fine.

What remains of the handoff: the corrected per-value xlsx for Jamielynn (now also covering the
"add" values Albert's sheet needs), then plan step 1 onward (step 6 included). Nothing was sent
to Jamielynn.

## Sources

- Albert's sheet: `~/Dropbox/ai/coldlion-mg06-changes-2026-11-12.xlsx`, one tab
  "ColdLion MG06 changes", columns Style, Licensor, MG05, Current MG06 code, Current property,
  New MG06 code, New property name, Why. 584 style rows.
- Handoff: [retired handoff, in history](https://github.com/popcre/shared-db/blob/f224830be6511534a0d26366729cc7c4dc8e1857/HANDOFF.d/2026-11-11T2210Z-edge-dev3-claude-mg06-site-path-and-merchgroup-fix.md).

## Value-by-value comparison

| Action type (handoff) | In Albert's sheet? | Notes |
|---|---|---|
| Inactivate | No rows | Sheet never inactivates a value. Values it empties (e.g. Disney CP "DY/CP", WP, FZ for some styles) may become inactivate candidates, but the handoff's recent-activity rule still decides. |
| Add | Implied | New codes the sheet assigns that must exist: MMF DY/MM family (OPA 372) (217 styles), WC Winnie DY/WP Classic (19), F2 DY/F2 (7), AC DY/AC (36), BMB DY/BMB (16), 1D, BL, A1, DUM, LTA, RT, LSL, CCC Coca-Cola, JD NB/JD, MG MV/MG, SX, GM, MSC, DYP, H1–H8 WB/H8 films/Literary Collection, DK1/DK2, star wars episode codes (CB, RJ, VS, PH, B8, R1, BN). Each must be checked against live ColdLion before listing as "add". |
| Rename | Partly | CKC "Coke" → CCC "Coca-Cola" and BU "DY/BU" → BL "DY/BU" are naming fixes, but the sheet does them as moves to another code, not renames. |
| Active | Not stated | Sheet has no active flag. |

## Handoff spot-checks

- **NB/BTF** — not in the sheet. No conflict; handoff bug 1 still stands.
- **VM/RG** — decided: RG stays inactive. Older styles can keep an inactive property;
  new ones can't use it. Style VSZ48VMNK01 (NK → RG) may move.
- **DY/MM / DY/ME** — Albert's sheet moves 217 styles MM "DY/MMF (OPA 361)" → MMF
  "DY/MM family (OPA 372)" (MMF is the parent value; the single character sits under it).
  Owner rule: DY/MM with anyone else (DY/ME, Pluto, property fb4b52e0-c6d9-4c16-bbb9-99a1fd38b9e0) stays DY/MMF (OPA 361).
  Rechecked all 217 against their Disney submissions: 202 move as DY/MM, 1 as DY/ME
  Mouse (MBZ6XDYMM15), 9 stay on DY/MMF (OPA 361) (HSR3MDYMM01, SQX26DYMM05, MQE48DYMM02,
  MTP57DYMM04, SQZ26DYMM01, MBZ80DYMM03, FG04DDYMM02, MTP70DYMM01, GFZ21DYMM02), and 5 name no
  character in the submission and need a look (VSZ14DYMM01, VSZ14DYMM03, RPZ14DYMM01,
  MBC80DYMM01, 3FZ93DYMM02).
  5 CP styles and 1 LS style go *to* MM "DY/MMF (OPA 361)", so MM stays in use.
  No DY/ME rows.
- **property b32e4f17-bdef-4d8e-99ac-4938415712df** — no property b32e4f17-bdef-4d8e-99ac-4938415712df rows; 4 styles CR "CREATURE" → CAR "Cars".
- **Disney CP catch-all** — AGREES with handoff bug 5: the sheet splits CP into many specific
  properties instead of renaming it to one.

## Other things noticed in the sheet

- Odd current values that look like earlier data-entry mistakes, which the sheet fixes:
  Disney FR "SW/FR" → DY/NX; Warner FR "SW/FR"
  → WB/HP; Star Wars PT labelled "DY/PT" moved to six different episodes.
- "DTR - NO LICENSE" CC "DY/CC" → CCC "Coca-Cola" (10 styles).

## Conclusion

Overlap, not supersede. Rebuild the handoff's per-value xlsx using Albert's sheet as an input
(its new codes become "add" or "already exists" rows), settle the VM/RG and MMF
points per the owner rulings above, then continue with the plan.

Corrected xlsx (not sent to Jamielynn): `~/Dropbox/ai/MG06 changes for Jamielynn - corrected - 2026-11-12.xlsx`.

// Names that count for PopSG tags although the official lists lack them, or give them in a form a
// folder or file name does not use (#2206). Add a name only with a decision or a source.
// A name counts only on files of the licensor with this code (core.licensor.code).
export interface AddedName {
  name: string;
  facet: "property" | "character";
  licensorCode: string;
  // Other spellings that give the same tag.
  also?: readonly string[];
  // "start": only as the first word(s) of the folder or file name.
  match?: "start";
}

export const ADDED_NAMES: readonly AddedName[] = [
  // Properties: owner's answer to Q140, December 25, 2026.
  { name: "Peanuts", facet: "property", licensorCode: "PN" },
  { name: "Tom & Jerry", facet: "property", licensorCode: "WB", also: ["Tom and Jerry"] },
  // Official characters whose name is a number. File names there start with the character; a number
  // further on belongs to another character's name or to a size.
  { name: "25", facet: "character", licensorCode: "SB", match: "start" },
  { name: "67", facet: "character", licensorCode: "SB", match: "start" },
];

#!/usr/bin/env node
/**
 * Writes every generated copy of a shared rule from its one original (#2061).
 *
 *   node scripts/sync-shared-copies.mjs            writes the copies
 *   node scripts/sync-shared-copies.mjs --check    fails when a copy differs
 *
 * The programs are built separately (Deno, Node, containers that see only their
 * own folder), so they cannot all import one file. Edit the original, never a copy.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SHARED = "supabase/functions/_shared";

const RULE_SECTIONS = [
  ["folders", "everyProgram"],
  ["folders", "agentsOnly"],
  ["folders", "serverOnly"],
  ["agentFolderPrefixes"],
  ["junkFiles", "everyProgram"],
  ["junkFiles", "scannerAndCleanupOnly"],
  ["junkFilePrefixes"],
];

const isText = (value) => typeof value === "string" && value.trim() !== "";

/** Turns the rules data file into a module, so no program needs a JSON import. */
export function rulesModule(text) {
  const { about: _about, ...rules } = JSON.parse(text);
  for (const path of RULE_SECTIONS) {
    const values = path.reduce((part, key) => part?.[key], rules);
    if (!Array.isArray(values) || values.length === 0 || !values.every(isText)) {
      throw new Error(`Path rules: "${path.join(".")}" is missing or empty`);
    }
  }
  if (!isText(rules.junkPathText)) throw new Error('Path rules: "junkPathText" is missing or empty');
  for (const name of Object.values(rules.folders).flat()) {
    if (name !== name.toLowerCase()) throw new Error(`Path rules: folder "${name}" must be lower case`);
  }
  // The formatting job rewrites supabase/functions/, which would make this copy differ.
  return `// deno-fmt-ignore-file\nexport const PATH_RULES = ${JSON.stringify(rules, null, 2)} as const;\n`;
}

/** Node programs import "./x.js" where Deno imports "./x.ts". */
const nodeImports = (text) => text.replace(/(from "\.\/[^"]+)\.ts"/g, '$1.js"');

/** The worker's image is built from apps/worker only; its Dockerfile copies these by name. */
const WORKER_VENDOR = [
  "canonical-item-identity",
  "changed-fields",
  "operation-policy",
  "tag-asset-contract",
  "tag-style-group-contract",
  "tagging-metadata-policy",
];

export const COPIES = [
  ...[SHARED, "packages/agent-common/src", "packages/path-filters"].map((folder) => ({
    from: `${SHARED}/path-rules.json`,
    to: `${folder}/path-rules.generated.ts`,
    render: rulesModule,
  })),
  ...WORKER_VENDOR.flatMap((name) => ["js", "d.ts"].map((ext) => ({
    from: `${SHARED}/${name}.${ext}`,
    to: `apps/worker/vendor/${name}.${ext}`,
  }))),
  ...[
    ["model-pool-core.ts", "apps/worker/src"],
    ["central-pool.ts", "apps/worker/src"],
    ["model-pool-core.ts", "packages/agent-common/src"],
    ["ingestion-rules.ts", "packages/agent-common/src"],
    ["agent-contract.ts", "packages/agent-common/src"],
  ].map(([name, folder]) => ({ from: `${SHARED}/${name}`, to: `${folder}/${name}`, render: nodeImports })),
];

const unix = (text) => text.replace(/\r\n/g, "\n");

export function renderCopy({ from, render = (text) => text }, original) {
  return `// GENERATED from ${from} by scripts/sync-shared-copies.mjs. Do not edit.\n${render(unix(original))}`;
}

/** Returns one line for each copy that is missing or differs, or whose original is missing. */
export function findProblems(copies, read) {
  const problems = [];
  for (const copy of copies) {
    const original = read(copy.from);
    const current = read(copy.to);
    if (original === null) problems.push(`${copy.from}: the original is missing`);
    else if (current === null) problems.push(`${copy.to}: the copy is missing`);
    else if (unix(current) !== renderCopy(copy, original)) problems.push(`${copy.to}: differs from ${copy.from}`);
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = (path) => new URL(`../${path}`, import.meta.url);
  const read = (path) => {
    try {
      return readFileSync(file(path), "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  };
  if (process.argv.includes("--check")) {
    const problems = findProblems(COPIES, read);
    if (problems.length > 0) {
      console.error([...problems, "Edit the original, then run: node scripts/sync-shared-copies.mjs"].join("\n"));
      process.exit(1);
    }
    console.log(`Generated copies that match their originals: ${COPIES.length}`);
  } else {
    for (const copy of COPIES) writeFileSync(file(copy.to), renderCopy(copy, readFileSync(file(copy.from), "utf8")));
    console.log(`Generated copies written: ${COPIES.length}`);
  }
}

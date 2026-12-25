#!/usr/bin/env node
// Which database functions do the application repositories call? (#8152)
//
//   node tools/find-rpc-callers.mjs --functions api.crm_overview_counts,public.foo \
//     <repo checkout> [<repo checkout> ...]
//
// Run this before removing EXECUTE from any function. It FAILS CLOSED:
//   caller-found      a literal .rpc('name'), /rpc/name address or qualified SQL call
//   caller-unknown    the name is only quoted somewhere, or a repository passes a
//                     variable to .rpc(), so any function in that schema may be
//                     called. NOT evidence of no caller: prove it with live logs.
//   no-caller-found   neither of those, in any scanned repository
//
// Migration 20261225010205 removed access that the live PopCRM Overview page
// used, because an earlier search read "no literal .rpc() call" as "no caller".

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const CODE = /\.(?:[cm]?[jt]sx?|py|vue|svelte|html|sh|ps1|cs|go|rb|php|sql|ya?ml|json)$/i;
// shared-db/ is this repository's read-only copy, not application code.
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "shared-db", ".next", "coverage"]);
const ANY_SCHEMA = "*";

function* codeFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* codeFiles(full);
    } else if (entry.isFile() && CODE.test(entry.name)) yield full;
  }
}

const lineAt = (text, index) => text.slice(0, index).split("\n").length;

// Every use of rpc in one file: { name } when literal, { schema } when not.
export function rpcUses(text) {
  const uses = [];
  for (const m of text.matchAll(/(?:\?\.|\.)\s*rpc\b|\[\s*["'`]rpc["'`]\s*\]/g)) {
    const after = text.slice(m.index + m[0].length);
    const literal = after.match(/^\s*(?:<[^()]*>)?\s*(?:\?\.)?\s*\(\s*(["'`])(\w+)\1\s*[,)]/);
    if (literal) {
      uses.push({ index: m.index, name: literal[2] });
      continue;
    }
    // Schema is trusted only when written directly before .rpc; a client held in
    // a variable may be bound to any schema.
    const schema = text.slice(0, m.index).match(/\.schema\(\s*["'`](\w+)["'`]\s*\)\s*$/);
    uses.push({ index: m.index, schema: schema ? schema[1] : ANY_SCHEMA });
  }
  // A prefix followed by interpolation or concatenation is not a complete name.
  for (const m of text.matchAll(/\/rpc\/(?:(\w+)(?=$|[?#/\s]|["'`](?!\s*\+)))?/g)) {
    uses.push(m[1] ? { index: m.index, name: m[1] } : { index: m.index, schema: ANY_SCHEMA });
  }
  return uses;
}

export function classifyCallers(functions, repos) {
  if (!functions.length) throw new Error("name at least one function");
  if (!repos.length) throw new Error("name at least one repository checkout");
  const rows = functions.map((fn) => {
    const [schema, name, extra] = fn.split(".");
    if (!schema || !name || extra) throw new Error(`use schema.name, got: ${fn}`);
    return { function: fn, schema, name, found: [], unknown: [] };
  });
  for (const repo of repos) {
    let scanned = 0;
    for (const file of codeFiles(repo)) {
      scanned += 1;
      const text = fs.readFileSync(file, "utf8");
      const where = (index) => `${path.basename(repo)}/${path.relative(repo, file).replace(/\\/g, "/")}:${lineAt(text, index)}`;
      for (const use of rpcUses(text)) {
        for (const row of rows) {
          if (use.name === row.name) row.found.push(where(use.index));
          else if (use.schema === ANY_SCHEMA || use.schema === row.schema) {
            row.unknown.push(`${where(use.index)} (name is a variable)`);
          }
        }
      }
      for (const m of text.matchAll(/(?:"(\w+)"|\b(\w+))\s*\.\s*(?:"(\w+)"|(\w+))\s*\(/g)) {
        const schema = m[1] ?? m[2].toLowerCase();
        const name = m[3] ?? m[4].toLowerCase();
        for (const row of rows) {
          if (row.schema === schema && row.name === name) row.found.push(where(m.index));
        }
      }
      for (const row of rows) {
        const quoted = text.search(new RegExp(`["'\`](?:${row.schema}\\.)?${row.name}["'\`]`));
        if (quoted !== -1) row.unknown.push(`${where(quoted)} (name is quoted)`);
      }
    }
    if (!scanned) throw new Error(`no code files read in ${repo}: a scan of nothing proves nothing`);
  }
  return rows.map(({ function: fn, found, unknown }) => ({
    function: fn,
    status: found.length ? "caller-found" : unknown.length ? "caller-unknown" : "no-caller-found",
    evidence: found.length ? found : unknown,
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--functions");
  const functions = at === -1 ? [] : (args.splice(at, 2)[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  try {
    console.log(JSON.stringify(classifyCallers(functions, args), null, 2));
  } catch (error) {
    console.error(`find-rpc-callers: ${error.message}`);
    process.exit(1);
  }
}

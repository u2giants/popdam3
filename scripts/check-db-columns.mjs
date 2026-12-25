#!/usr/bin/env node
/**
 * Reports database column names that do not exist (issue #2109).
 *
 * The type check refuses a wrong table, and a wrong column in select and update.
 * The Supabase client's own types accept a wrong column in filters, order, or,
 * onConflict and insert, and a wrong optional argument of a database function.
 * This check compares those names with the generated description.
 *
 * It also reports a query on an untyped client, because nothing checks that one.
 * A file that must keep one says why in a comment: `// db-columns-ok: <reason>`.
 *
 * Not covered: names put together while the program runs, and values inside Json.
 * Usage: node scripts/check-db-columns.mjs   (needs the worker's packages too)
 */
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const NOT_CHECKED =
  /\.d\.ts$|node_modules|\.(test|spec|vitest)\.tsx?$|-harness\.ts$|\/src\/test\/|\/database\.types\.ts$|\/integrations\/supabase\/types\.ts$/;
const REASON = /db-columns-ok:\s*\S/;
const FILTERS = new Set([
  "eq", "neq", "gt", "gte", "lt", "lte", "like", "likeAllOf", "likeAnyOf", "ilike", "ilikeAllOf", "ilikeAnyOf",
  "is", "isDistinct", "in", "notIn", "contains", "containedBy", "overlaps", "not", "filter", "order", "textSearch",
  "rangeGt", "rangeGte", "rangeLt", "rangeLte", "rangeAdjacent", "regexMatch", "regexIMatch",
]);
const WRITES = { insert: "Insert", upsert: "Insert", update: "Update" };
const OR_COLUMN =
  /(?:^|[(,])\s*([a-z_][\w.>-]*?)\.(?:not\.)?(?:eq|neq|gte?|lte?|i?like|is|in|cs|cd|ov|i?match|isdistinct|(?:pl|ph|w)?fts)[.(]/g;

/** Every wrong name in the program's own files, as { file, line, message }. */
export function findWrongColumns(program, root = ROOT) {
  const checker = program.getTypeChecker();
  const found = [];
  let checked = 0;

  const parts = (type) => type.isUnion() ? type.types : [type];
  const argsOf = (type) =>
    type.objectFlags & ts.ObjectFlags.Reference ? checker.getTypeArguments(type) : type.aliasTypeArguments ?? [];
  const has = (type, name) => parts(type).some((part) => checker.getPropertyOfType(part, name));
  const member = (type, name) => {
    const symbol = type && checker.getPropertyOfType(type, name);
    return symbol && checker.getTypeOfSymbol(symbol);
  };
  const isOpen = (type) =>
    Boolean(type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) || checker.getIndexInfosOfType(type).length > 0;
  /** The texts a value can have, or null when that is only known while running. */
  const texts = (node) => {
    const all = parts(checker.getTypeAtLocation(node));
    return all.every((part) => part.isStringLiteral()) ? all.map((part) => part.value) : null;
  };
  const optionTexts = (node, name) => {
    if (!node || !ts.isObjectLiteralExpression(node)) return [];
    const property = node.properties.find((entry) => ts.isPropertyAssignment(entry) && entry.name.getText() === name);
    return (property && texts(property.initializer)) ?? [];
  };

  const databaseFile = program.getSourceFiles().find((file) =>
    /\/(integrations\/supabase\/types|database\.types)\.ts$/.test(file.fileName)
  );
  const databaseSymbol = databaseFile &&
    checker.getExportsOfModule(checker.getSymbolAtLocation(databaseFile)).find((entry) => entry.name === "Database");
  const schemas = databaseSymbol
    ? checker.getDeclaredTypeOfSymbol(databaseSymbol).getProperties().map((schema) => checker.getTypeOfSymbol(schema))
    : [];
  const functionArguments = (name) =>
    schemas.flatMap((schema) => {
      const entry = member(member(schema, "Functions"), name);
      return entry ? parts(entry).map((part) => member(part, "Args")).filter(Boolean) : [];
    });
  const tableHas = (schema, table, column) =>
    ["Tables", "Views"].some((group) => {
      const row = member(member(member(schema, group), table), "Row");
      return row && has(row, column);
    });

  for (const source of program.getSourceFiles()) {
    if (NOT_CHECKED.test(source.fileName) || REASON.test(source.text)) continue;
    const file = relative(root, source.fileName).replaceAll("\\", "/");
    const reportedChains = new Set();

    const checkCall = (call) => {
      const method = call.expression.name.text;
      const [first, second] = call.arguments;
      const report = (problem) => {
        const { line } = source.getLineAndCharacterOfPosition(call.expression.name.getStart());
        found.push({ file, line: line + 1, message: `${method}: ${problem}` });
      };
      const compare = (names, exists) => {
        for (const name of new Set(names)) {
          checked++;
          if (!exists(name)) report(`"${name}" does not exist`);
        }
      };

      const checkClientOnly = method === "select" || method === "delete";
      if (!checkClientOnly) {
        if (!first) return;
        if (!FILTERS.has(method) && !WRITES[method] && !["or", "match", "rpc"].includes(method)) return;
      }

      const receiver = checker.getTypeAtLocation(call.expression.expression);
      if (receiver.flags & ts.TypeFlags.Any) {
        // Visit the outer call first and report each query chain only once.
        if (!reportedChains.has(call.getStart()) &&
            (method === "rpc" || /\.from\s*\(/.test(call.expression.expression.getText()))) {
          reportedChains.add(call.getStart());
          report("the database client has no type");
        }
        return;
      }
      if (checkClientOnly) return;
      if (method === "rpc") {
        const wanted = second ? (texts(first) ?? []).flatMap(functionArguments) : [];
        if (!wanted.length) return;
        const given = parts(checker.getTypeAtLocation(second)).filter((type) => !isOpen(type));
        compare(
          given.flatMap((type) => type.getProperties().map(({ name }) => name)),
          (name) => wanted.some((args) => has(args, name)),
        );
        return;
      }
      const builders = parts(receiver).filter((part) =>
        /^Postgrest(Query|Filter|Transform)?Builder$/.test(part.symbol?.name ?? "")
      );
      if (!builders.length) return;

      if (WRITES[method]) {
        const targets = builders.map((builder) => member(argsOf(builder)[2], WRITES[method]))
          .filter((target) => target && !isOpen(target));
        if (!targets.length) return;
        const rows = parts(checker.getTypeAtLocation(first))
          .flatMap((type) => checker.isArrayType(type) ? parts(checker.getTypeArguments(type)[0]) : [type])
          .filter((row) => !isOpen(row));
        const conflict = optionTexts(second, "onConflict").flatMap((text) => text.split(",").map((name) => name.trim()));
        compare(
          [...rows.flatMap((row) => checker.getPropertiesOfType(row).map(({ name }) => name)), ...conflict],
          (name) => targets.some((target) => has(target, name)),
        );
        return;
      }

      let names = texts(first) ?? [];
      if (method === "or") {
        if (!names.length && ts.isTemplateExpression(first)) {
          // A placeholder cannot form part of a column name or join two fragments.
          names = [[first.head.text, ...first.templateSpans.map((span) => span.literal.text)].join("?")];
        }
        names = names.flatMap((text) => [...text.matchAll(OR_COLUMN)].map((match) => match[1]));
      }
      if (method === "match") {
        names = checker.getPropertiesOfType(checker.getTypeAtLocation(first)).map(({ name }) => name);
      }
      const [foreign] = [...optionTexts(second, "referencedTable"), ...optionTexts(second, "foreignTable")];
      compare(names.map((name) => name.split("->")[0]), (path) => {
        const steps = path.split(".");
        const column = steps.at(-1);
        const table = steps.at(-2) ?? foreign;
        return builders.some((builder) => {
          const [, schema, row] = argsOf(builder);
          return !row || (table ? tableHas(schema, table, column) : isOpen(row) || has(row, column));
        });
      });
    };

    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        checkCall(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { found, checked };
}

function programFromConfig(path) {
  const { config } = ts.readConfigFile(path, ts.sys.readFile);
  const { fileNames, options } = ts.parseJsonConfigFileContent(config, ts.sys, dirname(path));
  return ts.createProgram(fileNames, { ...options, noEmit: true });
}

/** Deno finds the client by an "npm:" address; here it is the website's copy of the package. */
export function serverProgram(files) {
  const client = readFileSync(resolve(ROOT, "supabase/functions/_shared/supabase-js.ts"), "utf8");
  const [, address] = /from "(npm:[^"]+)"/.exec(client);
  return ts.createProgram(files, {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types: [],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    baseUrl: ROOT,
    paths: { [address]: ["node_modules/@supabase/supabase-js"] },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const programs = {
    website: programFromConfig(resolve(ROOT, "tsconfig.app.json")),
    worker: programFromConfig(resolve(ROOT, "apps/worker/tsconfig.json")),
    "server functions": serverProgram(
      ts.sys.readDirectory(resolve(ROOT, "supabase/functions"), [".ts"], ["**/*.test.ts"]),
    ),
  };
  const problems = new Set();
  for (const [name, program] of Object.entries(programs)) {
    const { found, checked } = findWrongColumns(program);
    console.log(`${name}: ${checked} names compared`);
    // Far fewer means that the client's types were not found, so nothing was compared.
    if (checked < 100) problems.add(`${name}: too few names compared; are its packages installed?`);
    for (const { file, line, message } of found) problems.add(`${file}:${line} ${message}`);
  }
  for (const problem of problems) console.error(problem);
  if (problems.size) process.exit(1);
  console.log("Every compared name exists.");
}

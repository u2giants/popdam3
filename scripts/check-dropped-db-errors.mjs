#!/usr/bin/env node
/**
 * Reports database calls whose error is dropped (issue #2054).
 *
 * The Supabase client does not throw, so `const { data } = await db.from(...)`
 * turns a failed lookup into "no row". Handle the error, pass the result to
 * rowOrThrow / okOrThrow (supabase/functions/_shared/db-result.ts), or say why
 * the failure is harmless in a comment at the call: `// db-error-ok: <reason>`.
 *
 * Usage: node scripts/check-dropped-db-errors.mjs [folder or file ...]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FOLDERS = ["supabase/functions", "apps/worker/src", "src"];
const NOT_CHECKED =
  /(\.(test|spec|vitest)\.tsx?|\.d\.ts|-harness\.ts)$|^src\/(test|integrations\/supabase)\//;
const REASON = /db-error-ok:\s*\S/;

/** Methods only a database query has. */
const QUERY_METHODS = new Set([
  "rpc",
  "maybeSingle",
  "single",
  "select",
  "upsert",
]);

const unwrap = (node) => {
  while (
    ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ||
    ts.isNonNullExpression(node)
  ) node = node.expression;
  return node;
};

/** True for a chain such as `db.from("x").select()`, or one started from a variable that holds such a chain. */
function isQuery(node, queries) {
  node = unwrap(node);
  if (ts.isIdentifier(node)) return queries.has(node.text);
  if (ts.isConditionalExpression(node)) {
    return isQuery(node.whenTrue, queries) || isQuery(node.whenFalse, queries);
  }
  if (!ts.isCallExpression(node)) return false;
  const callee = unwrap(node.expression);
  if (!ts.isPropertyAccessExpression(callee)) return false;
  const method = callee.name.text;
  const target = unwrap(callee.expression);
  if (QUERY_METHODS.has(method)) return true;
  if (method === "from") {
    // Array.from, Buffer.from and file storage are not tables.
    const name = ts.isPropertyAccessExpression(target)
      ? target.name.text
      : ts.isIdentifier(target)
      ? target.text
      : "";
    return !/^([A-Z].*|storage)$/.test(name);
  }
  return isQuery(target, queries);
}

const enclosingFunction = (node) => {
  while (node.parent && !ts.isFunctionLike(node)) node = node.parent;
  return node;
};

/** Whether code can still see the error of a result kept in one variable. */
function resultIsChecked(name, declaration) {
  let checked = false;
  const visit = (node) => {
    if (checked) return;
    if (
      ts.isIdentifier(node) && node.text === name && node !== declaration.name
    ) {
      const parent = node.parent;
      const isMember = ts.isPropertyAccessExpression(parent) &&
        parent.expression === node;
      if (!isMember || parent.name.text === "error") checked = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(enclosingFunction(declaration));
  return checked;
}

/** Whether a name or pattern that receives a query result keeps its error. */
function keepsError(target) {
  if (ts.isIdentifier(target.name)) {
    return resultIsChecked(target.name.text, target);
  }
  if (!ts.isObjectBindingPattern(target.name)) return true;
  return target.name.elements.some((element) =>
    element.dotDotDotToken ||
    (element.propertyName ?? element.name).getText() === "error"
  );
}

export function findDroppedErrors(file, text) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lines = text.split("\n");
  const queries = new Set();
  const found = [];

  const report = (node) => {
    let statement = node;
    while (statement.parent && !ts.isStatement(statement)) {
      statement = statement.parent;
    }
    const start = source.getLineAndCharacterOfPosition(node.getStart()).line;
    const first =
      source.getLineAndCharacterOfPosition(statement.getStart()).line;
    // The reason may sit on the call's own lines or in the comment lines right above.
    let from = Math.min(start, first);
    while (from > 0 && /^\s*(\/\/|\*|\/\*)/.test(lines[from - 1])) from--;
    let above = start;
    while (above > 0 && /^\s*(\/\/|\*|\/\*)/.test(lines[above - 1])) above--;
    const last = source.getLineAndCharacterOfPosition(node.getEnd()).line;
    const nearby = [
      ...lines.slice(from, first + 1),
      ...lines.slice(above, last + 1),
    ];
    if (!nearby.some((line) => REASON.test(line))) {
      found.push({ file, line: start + 1, text: lines[start].trim() });
    }
  };

  const findQueries = (node) => {
    if (
      ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) &&
      node.initializer && isQuery(node.initializer, queries)
    ) queries.add(node.name.text);
    ts.forEachChild(node, findQueries);
  };
  findQueries(source);

  const visit = (node) => {
    if (ts.isAwaitExpression(node)) {
      let user = node.parent;
      while (ts.isParenthesizedExpression(user) || ts.isAsExpression(user)) {
        user = user.parent;
      }
      const awaited = unwrap(node.expression);
      const all = ts.isCallExpression(awaited) &&
        awaited.expression.getText() === "Promise.all" && awaited.arguments[0];
      if (isQuery(awaited, queries)) {
        const dropped = ts.isExpressionStatement(user) ||
          (ts.isVariableDeclaration(user) && !keepsError(user)) ||
          (ts.isPropertyAccessExpression(user) && user.name.text !== "error");
        if (dropped) report(node);
      } else if (all && ts.isArrayLiteralExpression(all)) {
        all.elements.forEach((element, index) => {
          if (!isQuery(element, queries)) return;
          const target = ts.isVariableDeclaration(user) &&
              ts.isArrayBindingPattern(user.name)
            ? user.name.elements[index]
            : undefined;
          const dropped = ts.isExpressionStatement(user) ||
            (target && (ts.isOmittedExpression(target) || !keepsError(target)));
          if (dropped) report(element);
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export function filesToCheck(folders = FOLDERS) {
  return execFileSync("git", [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    ...folders,
  ], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter((file) =>
      /\.tsx?$/.test(file) && !NOT_CHECKED.test(file) &&
      existsSync(resolve(ROOT, file))
    );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const files = filesToCheck(
    process.argv.length > 2 ? process.argv.slice(2) : FOLDERS,
  );
  const found = files.flatMap((file) =>
    findDroppedErrors(file, readFileSync(resolve(ROOT, file), "utf8"))
  );
  for (const { file, line, text } of found) {
    console.log(`${file}:${line}: ${text}`);
  }
  if (found.length > 0) {
    console.error(
      `\n${found.length} database call(s) drop their error. See the top of scripts/check-dropped-db-errors.mjs.`,
    );
    process.exit(1);
  }
  console.log(`No dropped database errors in ${files.length} files.`);
}

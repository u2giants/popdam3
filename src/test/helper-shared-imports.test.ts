import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../..");
const helperRoot = path.join(repoRoot, "apps/popdam-helper");
const helperSrcDir = path.join(helperRoot, "src");
const agentCommonSrcDir = path.join(repoRoot, "packages/agent-common/src");

function toPosix(p: string): string {
  return p.split(path.sep).join("/");
}

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !/\.(test|vitest)\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function resolveTsFile(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    base.replace(/\.js$/, ".ts"),
    path.join(base, "index.ts"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return `${base}.ts`;
}

function isUnderDir(filePath: string, dirPath: string): boolean {
  const rel = path.relative(dirPath, filePath);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function extractRelativeSpecifiers(filePath: string): string[] {
  const content = readFileSync(filePath, "utf8");
  return ts
    .preProcessFile(content, true, true)
    .importedFiles.map((imp) => imp.fileName)
    .filter((spec) => spec.startsWith("."));
}

function readWorkflowPushPaths(workflowPath: string): string[] {
  const lines = readFileSync(workflowPath, "utf8").split(/\r?\n/);
  let inOn = false;
  let onIndent = -1;
  let inPush = false;
  let pushIndent = -1;
  let inPaths = false;
  let pathsIndent = -1;
  const paths: string[] = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = raw.search(/\S/);

    if (inPaths) {
      if (indent <= pathsIndent && !trimmed.startsWith("-")) {
        inPaths = false;
      } else {
        const match = trimmed.match(/^-\s+["']?([^"'#]+?)["']?\s*(?:#.*)?$/);
        if (match) paths.push(match[1].trim());
        continue;
      }
    }

    if (!inOn) {
      if (/^on:\s*$/.test(trimmed)) {
        inOn = true;
        onIndent = indent;
      }
      continue;
    }

    if (indent <= onIndent) break;

    if (!inPush) {
      if (/^push:\s*$/.test(trimmed)) {
        inPush = true;
        pushIndent = indent;
      }
      continue;
    }

    if (indent <= pushIndent) {
      inPush = false;
      continue;
    }

    if (/^paths:\s*$/.test(trimmed)) {
      inPaths = true;
      pathsIndent = indent;
    }
  }

  return paths;
}

function matchesIncludePattern(absTarget: string, baseDir: string, pattern: string): boolean {
  const resolved = path.resolve(baseDir, pattern);
  if (resolved === absTarget) return true;
  if (pattern.endsWith("/**") || pattern.endsWith("/**/*")) {
    const prefix = path.resolve(baseDir, pattern.replace(/\/\*\*(\/\*)?$/, ""));
    return isUnderDir(absTarget, prefix);
  }
  return false;
}

it("lists every Helper import from packages/agent-common/src in tsconfig.node.json and publish-popdam-helper.yml", () => {
  const sharedImports = new Set<string>();
  const queue: string[] = [];

  for (const helperFile of walkSourceFiles(helperSrcDir)) {
    for (const spec of extractRelativeSpecifiers(helperFile)) {
      const resolved = resolveTsFile(helperFile, spec);
      if (resolved && isUnderDir(resolved, agentCommonSrcDir)) {
        sharedImports.add(resolved);
        queue.push(resolved);
      }
    }
  }

  expect(sharedImports.size).toBeGreaterThan(0);

  // Follow any relative imports inside the shared files themselves.
  const visited = new Set<string>();
  while (queue.length > 0) {
    const sharedFile = queue.pop()!;
    if (visited.has(sharedFile)) continue;
    visited.add(sharedFile);
    expect(existsSync(sharedFile), `Missing shared file: ${toPosix(path.relative(repoRoot, sharedFile))}`).toBe(true);
    for (const spec of extractRelativeSpecifiers(sharedFile)) {
      const resolved = resolveTsFile(sharedFile, spec);
      if (resolved) {
        sharedImports.add(resolved);
        queue.push(resolved);
      }
    }
  }

  const tsconfig = JSON.parse(readFileSync(path.join(helperRoot, "tsconfig.node.json"), "utf8")) as {
    include?: string[];
  };
  const includePatterns = tsconfig.include ?? [];

  const workflowPaths = readWorkflowPushPaths(path.join(repoRoot, ".github/workflows/publish-popdam-helper.yml"));
  expect(workflowPaths.length).toBeGreaterThan(0);

  for (const absSharedFile of sharedImports) {
    const repoRel = toPosix(path.relative(repoRoot, absSharedFile));
    const inTsconfig = includePatterns.some((pattern) => matchesIncludePattern(absSharedFile, helperRoot, pattern));
    const inWorkflow = workflowPaths.some((pattern) => matchesIncludePattern(absSharedFile, repoRoot, pattern));

    expect(inTsconfig, `${repoRel} is imported by Helper but missing from apps/popdam-helper/tsconfig.node.json include`).toBe(true);
    expect(inWorkflow, `${repoRel} is imported by Helper but missing from .github/workflows/publish-popdam-helper.yml on.push.paths`).toBe(true);
  }
});

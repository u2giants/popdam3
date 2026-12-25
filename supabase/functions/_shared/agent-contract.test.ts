import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { AGENT_MESSAGES, type AgentAction, type AgentMessageInfo, type AgentType } from "./agent-contract.ts";
import { FailingDb } from "./failing-db-harness.ts";

// Compares agent-contract.ts with the running router, both agents and the guide (#2108).
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));

const ROOT = path.resolve(import.meta.dirname, "../../..");
const ROUTER = path.join(ROOT, "supabase/functions/agent-api/index.ts");
const GUIDE = path.join(ROOT, "docs/API_CONTRACTS.md");
const KEY = "synthetic-agent-key";
const messages = Object.entries(AGENT_MESSAGES) as [AgentAction, AgentMessageInfo][];

async function send(action: string, agentType: AgentType = "bridge", signedIn = true) {
  state.db = new FailingDb({
    agent_registrations: [{
      id: "agent-1",
      agent_name: "Synthetic",
      agent_type: agentType,
      agent_key_hash: createHash("sha256").update(KEY).digest("hex"),
      metadata: {},
    }],
  });
  const response = await state.handler(
    new Request("http://localhost/functions/v1/agent-api", {
      method: "POST",
      headers: signedIn ? { "x-agent-key": KEY } : {},
      // register reads these two before the key.
      body: JSON.stringify({ action, agent_name: "Synthetic", agent_type: agentType }),
    }),
  );
  return { status: response.status, error: String((await response.json()).error ?? "") };
}

/** Every text and property name that could be an action, in the router and all it imports. */
function possibleActions(): Set<string> {
  const found = new Set<string>();
  const seen = new Set<string>();
  const read = (file: string) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node)) {
        if (/^\.{1,2}\/.*\.ts$/.test(node.text)) read(path.resolve(path.dirname(file), node.text));
        else if (/^[a-z]+(-[a-z0-9]+)*$/.test(node.text)) found.add(node.text);
      } else if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) found.add(node.name.text);
      ts.forEachChild(node, visit);
    };
    visit(source);
  };
  read(ROUTER);
  return found;
}

/** The actions an agent's own code sends. */
function sentByAgent(app: string): string[] {
  const directory = path.join(ROOT, "apps", app, "src");
  const files = readdirSync(directory, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !/test\.ts$/.test(f));
  const code = files.map((f) => readFileSync(path.join(directory, f), "utf8")).join("\n");
  const sent = [...code.matchAll(/\bcallApi\(\s*"([^"]+)"|\baction: "(pair|get-latest-build)"/g)].map((m) => m[1] ?? m[2]);
  return [...new Set(sent)].sort();
}

function guideTable(): string {
  const lines = messages.map(([action, m]) => {
    const sentBy = m.sentBy === "none" ? "no known caller" : m.sentBy;
    return `| \`${action}\` | ${sentBy} | ${m.signIn}${m.onlyFor ? `, \`${m.onlyFor}\` only` : ""} | ${m.purpose} |`;
  });
  return ["| Message | Sent by | Sign-in | What it is for |", "|---|---|---|---|", ...lines].join("\n");
}

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  await import("../agent-api/index.ts");
  vi.unstubAllGlobals();
}, 60_000);
beforeEach(() => {
  vi.stubGlobal("Deno", { env: { get: (name: string) => (name === "DEPLOY_WEBHOOK_KEY" ? "synthetic-deploy-key" : undefined) } });
  vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in this test")));
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("agent-contract.ts", () => {
  it("lists every message the server handles, and nothing else", async () => {
    expect((await send("no-such-message")).error).toMatch(/^Unknown action/);
    const handled: string[] = [];
    // The server itself decides which of the words are messages, so it does not matter where a handler lives.
    for (const action of possibleActions()) {
      if (!(await send(action)).error.startsWith("Unknown action")) handled.push(action);
    }
    expect(handled.sort(), "handled by the server / listed in agent-contract.ts").toEqual(messages.map(([action]) => action).sort());
  }, 60_000);

  it.each(messages)("says who may send %s", async (action, message) => {
    const withoutKey = await send(action, "bridge", false);
    expect(withoutKey.status === 401, "refused without a key").toBe(message.signIn !== "none");
    for (const type of ["bridge", "windows-render"] as const) {
      const { status } = await send(action, type);
      expect(status === 401, "refused with an agent key").toBe(message.signIn === "deploy key");
      expect(status === 403, `refused for ${type}`).toBe(message.onlyFor !== undefined && message.onlyFor !== type);
    }
  });

  it.each([["bridge-agent", "bridge"], ["windows-agent", "windows"]])("names %s as sender of exactly what it sends", (app, sender) => {
    // The bridge has a function for these two that nothing calls; the server no longer knows them.
    const unused = ["get-checkpoint", "save-checkpoint"];
    const expected = messages.filter(([, m]) => m.sentBy === sender || m.sentBy === "both").map(([action]) => action as string);
    expect(sentByAgent(app).filter((action) => !unused.includes(action))).toEqual(expected.sort());
  });

  it("logs who sends a message no program should send, and never what was in it", async () => {
    const warn = vi.mocked(console.warn);
    for (const action of ["get-config", "bootstrap", "notify-build", "trigger-scan", "get-scan-roots"]) {
      warn.mockClear();
      await send(action);
      const lines = warn.mock.calls.map(([line]) => String(line)).filter((line) => line.includes(action));
      const signedIn = !["bootstrap", "notify-build"].includes(action);
      expect(lines, action).toContainEqual(expect.stringMatching(signedIn ? /from agent agent-1$/ : /from agent not signed in$/));
      expect(lines.join(), action).not.toContain("Synthetic");
    }
  });

  it("matches the table in docs/API_CONTRACTS.md", () => {
    const guide = readFileSync(GUIDE, "utf8").replaceAll("\r\n", "\n");
    const block = /(<!-- agent-messages:start[^>]*-->\n)([\s\S]*?)\n?(<!-- agent-messages:end -->)/;
    if (process.env.UPDATE_GUIDE) writeFileSync(GUIDE, guide.replace(block, (_, start, _old, end) => `${start}${guideTable()}\n${end}`));
    const table = block.exec(process.env.UPDATE_GUIDE ? readFileSync(GUIDE, "utf8") : guide)?.[2];
    expect(table, "run this test with UPDATE_GUIDE=1 to rewrite the table").toBe(guideTable());
  });
});

/**
 * Test support, not deployed: an in-memory database that can be told to fail (#2054).
 * It runs a function's real index.ts. The test file must mock ./http-server.ts,
 * ./service-client.ts and ./supabase-js.ts, which Node cannot load:
 *
 *   vi.mock("./http-server.ts", () => ({ serve: (h) => (state.handler = h) }));
 *   vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
 *   vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));
 *
 * Every filter is applied, so a wrong query gives a wrong answer. Like the real
 * client it never throws, .single() reports a missing row as an error, and an id
 * list too long for the request address (8 KB) is refused.
 */
import { agentRequestRpcs } from "./agent-requests-memory.ts";

type Row = Record<string, unknown>;
type Op = "select" | "insert" | "update" | "upsert" | "delete" | "rpc";
interface Failure {
  /** Table name, or function name for an rpc. */
  name: string;
  op: Op;
  /** Only the calls whose filters contain this value, for example an admin_config key. */
  where?: unknown;
}

/** A column, or one key of a JSON column named like "value->>status". */
function cell(row: Row, column: string): unknown {
  const [name, key] = column.split("->>");
  return key === undefined ? row[name] : (row[name] as Row | null | undefined)?.[key];
}

const DB_ERROR = { code: "57014", message: "canceling statement: row contents (secret-row)", details: null, hint: null };

export class FailingDb {
  readonly tables: Record<string, Row[]>;
  readonly rpcs: Record<string, (args: Row) => unknown> = agentRequestRpcs((table) => this.rows(table));
  /** Every write and rpc that reached the database without failing. */
  readonly writes: Array<{ name: string; op: Op }> = [];
  private readonly failures: Failure[] = [];
  userId = "user-1";

  constructor(tables: Record<string, Row[]> = {}) {
    this.tables = structuredClone(tables);
  }

  fail(op: Op, name: string, where?: unknown): this {
    this.failures.push({ name, op, where });
    return this;
  }

  recover(): void {
    this.failures.length = 0;
  }

  rows(table: string): Row[] {
    return this.tables[table] ??= [];
  }

  config(key: string): Row | undefined {
    return this.rows("admin_config").find((row) => row.key === key)?.value as Row | undefined;
  }

  private failing(op: Op, name: string, values: unknown[]): boolean {
    return this.failures.some((f) => f.op === op && f.name === name && (f.where === undefined || values.includes(f.where)));
  }

  readonly client = {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: this.userId } }, error: null }) },
    rpc: (name: string, args: Row = {}) => {
      if (this.failing("rpc", name, Object.values(args))) return Promise.resolve({ data: null, error: DB_ERROR });
      this.writes.push({ name, op: "rpc" });
      return Promise.resolve({ data: structuredClone(this.rpcs[name]?.(args) ?? null), error: null });
    },
    from: (table: string) => this.query(table),
    schema: (_schema?: string) => ({ from: (table: string) => this.query(table), rpc: (name: string, args?: Row) => this.client.rpc(name, args) }),
  };

  private query(table: string) {
    let op: Op = "select";
    let payload: Row[] = [];
    let conflict = "id";
    let returning = false;
    let head = false;
    let projection = "";
    let one: "single" | "maybeSingle" | undefined;
    let cap = Infinity;
    let skip = 0;
    let tooLong = false;
    const values: unknown[] = [];
    const tests: Array<(row: Row) => boolean> = [];
    const sorts: Array<(a: Row, b: Row) => number> = [];
    const where = (test: (row: Row) => boolean, value?: unknown) => {
      tests.push(test);
      if (value !== undefined) values.push(value);
      return api;
    };
    const run = () => {
      if (tooLong) return { data: null, count: null, error: { code: "414", message: "URI too long" } };
      const rows = this.rows(table);
      if (this.failing(op, table, [projection, ...values, ...payload.flatMap((row) => Object.values(row))])) {
        return { data: null, count: null, error: DB_ERROR };
      }
      let hit = rows.filter((row) => tests.every((test) => test(row)));
      if (op === "insert") {
        hit = payload.map((row, i) => ({ id: `${table}-${rows.length + i}`, ...row }));
        rows.push(...hit);
      } else if (op === "upsert") {
        hit = payload.map((row) => {
          const old = row[conflict] === undefined ? undefined : rows.find((r) => r[conflict] === row[conflict]);
          if (old) return Object.assign(old, row);
          const added = { id: `${table}-${rows.length}`, ...row };
          rows.push(added);
          return added;
        });
      } else if (op === "update") {
        for (const row of hit) Object.assign(row, payload[0]);
      } else if (op === "delete") {
        this.tables[table] = rows.filter((row) => !hit.includes(row));
      }
      if (op !== "select") this.writes.push({ name: table, op });
      if (sorts.length) hit = [...hit].sort((a, b) => sorts.reduce((result, sort) => result || sort(a, b), 0));
      const count = hit.length;
      if (op !== "select" && !returning) return { data: null, count, error: null };
      const fields = [...projection.matchAll(/(\w+):(\w+)->(\w+)/g)];
      const page = hit.slice(skip, skip + cap);
      const data = structuredClone(
        fields.length && fields.length === projection.split(",").length
          ? page.map((row) => Object.fromEntries(fields.map(([, alias, column, key]) => [alias, (row[column] as Row | null | undefined)?.[key] ?? null])))
          : page,
      );
      if (one && (data.length > 1 || (one === "single" && data.length === 0))) {
        return { data: null, count, error: { code: "PGRST116", message: "not one row" } };
      }
      return { data: head ? null : one ? data[0] ?? null : data, count, error: null };
    };
    // deno-lint-ignore no-explicit-any
    const api: any = {
      select: (columns = "", options?: { head?: boolean }) => (projection = columns, returning = true, head = options?.head === true, api),
      insert: (value: Row | Row[]) => (op = "insert", payload = structuredClone([value].flat() as Row[]), api),
      upsert: (value: Row | Row[], options?: { onConflict?: string }) => (
        op = "upsert", payload = structuredClone([value].flat() as Row[]), conflict = options?.onConflict ?? (table === "admin_config" ? "key" : "id"), api
      ),
      update: (value: Row) => (op = "update", payload = [structuredClone(value)], api),
      delete: () => (op = "delete", api),
      eq: (column: string, value: unknown) => where((row) => cell(row, column) === value, value),
      neq: (column: string, value: unknown) => where((row) => row[column] !== value),
      in: (column: string, list: unknown[]) => {
        tooLong ||= String(list).length > 7000;
        return where((row) => list.includes(cell(row, column)));
      },
      is: (column: string, value: unknown) => where((row) => (row[column] ?? null) === value),
      not: (column: string, _op: string, value: unknown) => where((row) => (row[column] ?? null) !== value),
      gt: (column: string, value: string) => where((row) => String(row[column]) > value),
      gte: (column: string, value: number) => where((row) => Number(row[column]) >= value),
      lt: (column: string, value: string) => where((row) => String(row[column] ?? "~") < value),
      like: (column: string, pattern: string) => where((row) => String(row[column] ?? "").startsWith(pattern.replace(/%$/, ""))),
      /** Not applied: give the test only rows that match. */
      or: () => api,
      order: (column: string, options?: { ascending?: boolean }) => {
        const sign = options?.ascending === false ? -1 : 1;
        sorts.push((a, b) => a[column] === b[column] ? 0 : (a[column] as string) < (b[column] as string) ? -sign : sign);
        return api;
      },
      range: (from: number, to: number) => (skip = from, cap = to - from + 1, api),
      limit: (n: number) => (cap = n, api),
      single: () => (one = "single", api),
      maybeSingle: () => (one = "maybeSingle", api),
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve().then(run).then(resolve, reject),
    };
    return api;
  }
}

/**
 * run-query: the Database Inspector's typed lookups.
 *
 * The database is the security boundary, not this file. popdam_inspector_query
 * runs read-only, as a role that can read only the listed PopDAM tables. The
 * SELECT check below exists only to give a friendlier message.
 */

import { err, json } from "../http.ts";
import { typedServiceClient as serviceClient } from "../typed-client.ts";

function timedOut() {
  return json({
    ok: false,
    error: "Query timed out. Try a simpler query or add WHERE/LIMIT clauses.",
    code: "statement_timeout",
  }, 408);
}

const isTimeout = (code: string | undefined, msg: string) => code === "57014" || msg.includes("57014") || msg.includes("statement timeout");

export async function handleRunQuery(body: Record<string, unknown>) {
  const sql = body.sql;
  if (typeof sql !== "string" || sql.trim() === "") {
    return err("Missing required field: sql");
  }

  const trimmed = sql.trim().replace(/;+\s*$/, "");
  if (!/^select\s/i.test(trimmed)) {
    return err("Only SELECT queries are allowed");
  }

  try {
    const { data, error } = await serviceClient().rpc("popdam_inspector_query", { query_text: trimmed });
    if (!error) {
      return json({ ok: true, rows: data ?? [], count: Array.isArray(data) ? data.length : 0 });
    }

    const msg = error.message || "";
    if (isTimeout(error.code, msg)) return timedOut();
    if (/<!doctype|<html|<head>/i.test(msg)) {
      return err("Query backend returned HTML (transient infrastructure error). Please retry.", 502);
    }
    if (error.code === "42501") {
      return err(`Not available in the Database Inspector, which reads only PopDAM's own tables: ${msg}`, 400);
    }
    return err(`Query failed: ${msg}`, 400);
  } catch (e) {
    const msg = (e as Error).message || "";
    if (isTimeout(undefined, msg)) return timedOut();
    return err(`Query execution failed: ${msg}`, 500);
  }
}

/**
 * Test support, not deployed: the request functions of popcre/shared-db (#2107) for the
 * in-memory database. The real ones have their own tests there
 * (supabase/tests/agent_requests_contracts.sql). Add a kind when its requests move here.
 */
import { randomUUID } from "node:crypto";

type Row = Record<string, unknown>;

const AGENT_TYPES: Record<string, string[]> = {
  PDF_TEXT_SAMPLE: ["bridge", "windows-render"],
  SNAPSHOT_VERSIONS: ["bridge"],
  DIR_BROWSE: ["bridge"],
  PATH_TEST: ["bridge"],
  COMPAT_AUDIT: ["windows-render"],
  COMPAT_AUDIT_PREVIEW: ["windows-render"],
  HYGIENE_SCAN: ["windows-render"],
  TIFF_SCAN: ["windows-render"],
  TIFF_REINSPECT: ["windows-render"],
  AI_SENTINEL_SCAN: ["bridge"],
  STYLE_GUIDE_CRAWL: ["bridge"],
  SCAN: ["bridge"],
  SIBLING_SCAN: ["bridge"],
  BLANK_THUMB_CLEANUP: ["bridge"],
  AGENT_UPDATE: ["bridge"],
  SNAPSHOT_RESTORE: ["bridge"],
};
/** Kinds that allow one open request at a time. */
const SINGLE_OPEN = [
  "COMPAT_AUDIT",
  "COMPAT_AUDIT_PREVIEW",
  "HYGIENE_SCAN",
  "TIFF_SCAN",
  "TIFF_REINSPECT",
  "AI_SENTINEL_SCAN",
  "BLANK_THUMB_CLEANUP",
  "STYLE_GUIDE_CRAWL",
  "SCAN",
  "AGENT_UPDATE",
];
const LEASE_MS = 600_000;
const maxTries = (kind: unknown) => kind === "AGENT_UPDATE" || kind === "SNAPSHOT_RESTORE" ? 1 : 3;

export function agentRequestRpcs(rows: (table: string) => Row[]): Record<string, (args: Row) => unknown> {
  const requests = () => rows("agent_requests");
  const now = () => new Date().toISOString();
  const leaseEnd = () => new Date(Date.now() + LEASE_MS).toISOString();
  const expired = (r: Row) => r.status === "taken" && Date.parse(r.lease_ends_at as string) <= Date.now();
  const end = (r: Row, status: string, values: Row = {}) => Object.assign(r, { status, finished_at: now() }, values);
  const held = (a: Row) =>
    requests().find((r) => r.id === a.p_request_id && r.status === "taken" && r.taken_by === a.p_agent_id && r.tries === (a.p_try ?? r.tries));

  return {
    enqueue_agent_request: (a) => {
      if (!AGENT_TYPES[a.p_kind as string]) throw new Error(`unknown agent request kind ${a.p_kind}`);
      const open = SINGLE_OPEN.includes(a.p_kind as string) && requests().find((r) => r.kind === a.p_kind && !r.finished_at);
      if (open) return [{ request_id: open.id, created: false }];
      const id = randomUUID();
      requests().push({
        id,
        kind: a.p_kind,
        payload: structuredClone(a.p_payload),
        status: "waiting",
        tries: 0,
        target_agent_type: a.p_target_agent_type,
        target_agent_id: a.p_target_agent_id,
        taken_by: null,
        taken_at: null,
        lease_ends_at: null,
        progress: null,
        result: null,
        error: null,
        created_at: now(),
        finished_at: null,
      });
      return [{ request_id: id, created: true }];
    },
    claim_agent_requests: (a) => {
      const type = rows("agent_registrations").find((r) => r.id === a.p_agent_id)?.agent_type as string;
      for (const r of requests()) {
        if (expired(r) && (r.tries as number) >= maxTries(r.kind)) end(r, "failed", { error: "The agent stopped before finishing, 3 of 3 tries." });
      }
      return (a.p_kinds as string[]).filter((kind) => AGENT_TYPES[kind]?.includes(type)).flatMap((kind) => {
        const ofKind = requests().filter((r) => r.kind === kind);
        if (ofKind.some((r) => r.status === "taken" && r.taken_by === a.p_agent_id && !expired(r))) return [];
        const next = ofKind.find((r) =>
          (r.status === "waiting" || expired(r)) && (r.target_agent_id == null || r.target_agent_id === a.p_agent_id) &&
          (r.target_agent_type === type || (r.target_agent_type == null && !(a.p_only_if_named as string[]).includes(kind)))
        );
        if (!next) return [];
        Object.assign(next, {
          status: "taken",
          taken_by: a.p_agent_id,
          taken_at: now(),
          tries: (next.tries as number) + 1,
          progress: null,
          lease_ends_at: leaseEnd(),
        });
        return [{ request_id: next.id, kind, payload: next.payload, tries: next.tries }];
      });
    },
    renew_agent_request: (a) => {
      const r = held(a);
      if (r) Object.assign(r, { progress: structuredClone(a.p_progress ?? r.progress), lease_ends_at: leaseEnd() });
      return !!r;
    },
    finish_agent_request: (a) => {
      const r = held(a);
      if (r) return end(r, a.p_status as string, { result: a.p_result, error: a.p_error }) && "finished";
      const ended = requests().some((x) => x.id === a.p_request_id && x.taken_by === a.p_agent_id && ["done", "failed"].includes(x.status as string));
      return ended ? "already" : "refused";
    },
    cancel_agent_request: (a) => {
      const r = requests().find((x) => x.id === a.p_request_id && ["waiting", "taken"].includes(x.status as string));
      return !!r && !!end(r, "cancelled", { error: a.p_reason });
    },
  };
}

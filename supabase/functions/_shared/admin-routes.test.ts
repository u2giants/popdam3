import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FailingDb } from "./failing-db-harness.ts";
import { serviceSource } from "./service-source.ts";

// Every action the admin screens may call, asked of the real router (#2057).
// The agents' list is agent-contract.ts, checked the same way in agent-contract.test.ts.
const ACTIONS = [
  "add-scoped-tag",
  "apply-erp-enrichment",
  "backfill-pdf-files-used",
  "browse-style-guide-files",
  "bulk-propagate-group-tags",
  "cancel-scan-request",
  "check-render-job",
  "clear-completed-jobs",
  "clear-failed-renders",
  "clear-failed-sg-renders",
  "clear-junk-render-jobs",
  "clear-tiff-scan",
  "count-groups-for-propagation",
  "count-untagged-assets",
  "create-ai-tag-bakeoff-run",
  "create-pairing-code",
  "debug-coldlion-lookup",
  "delete-ai-pdf-duplicates",
  "delete-tiff-originals",
  "dismiss-ai-sentinel",
  "doctor",
  "erp-enrichment-stats",
  "erp-items-browse",
  "erp-items-dismiss",
  "erp-review-action",
  "erp-review-queue",
  "fetch-thumbnail-by-url",
  "find-ai-pdf-duplicates",
  "generate-agent-key",
  "generate-bootstrap-token",
  "generate-install-bundle",
  "generate-repair-code",
  "get-ai-sentinel-status",
  "get-ai-tag-bakeoff-run",
  "get-blank-thumb-cleanup-status",
  "get-compat-audit-preview-result",
  "get-config",
  "get-dir-browse-result",
  "get-filter-options",
  "get-ingestion-rules",
  "get-latest-agent-build",
  "get-openrouter-vision-models",
  "get-path-test-result",
  "get-pdf-backfill-status",
  "get-pdf-text-samples",
  "get-popsg-pdf-backfill-status",
  "get-saved-by",
  "get-scan-request",
  "get-sg-nas-config",
  "get-sibling-scan-by-folder",
  "get-sibling-scan-result",
  "get-snapshot-restore-result",
  "get-snapshot-versions-result",
  "get-style-guide-crawl-status",
  "get-update-status",
  "ingest-sibling-images",
  "invite-user",
  "list-agents",
  "list-ai-tag-bakeoff-runs",
  "list-hygiene-findings",
  "list-invites",
  "list-pairing-codes",
  "list-render-jobs",
  "list-sibling-images",
  "list-tiff-files",
  "list-users",
  "pause-pdf-backfill",
  "pause-popsg-pdf-backfill",
  "plan-grid-bulk-edit",
  "preview-ingestion-exclusion",
  "purge-excluded-subfolder-assets",
  "purge-old-assets",
  "purge-old-assets-preview",
  "queue-tiff-jobs",
  "rank-master-data-match-candidates",
  "rebuild-character-stats",
  "refresh-group-metadata",
  "refresh-tiff-dates",
  "remove-agent-registration",
  "remove-scoped-tag",
  "render-queue-stats",
  "render-queue-tab-counts",
  "repair-invalid-property-names",
  "reprocess-asset-metadata",
  "request-dir-browse",
  "request-path-test",
  "request-snapshot-restore",
  "request-snapshot-versions",
  "requeue-all-no-preview",
  "requeue-broken-thumbnails",
  "requeue-render-job",
  "reset-pdf-text-sample",
  "reset-scan-state",
  "resolve-sku-files-used",
  "restore-missing-assets",
  "resume-pdf-backfill",
  "resume-scanning",
  "retry-failed-jobs",
  "retry-failed-renders",
  "review-scoped-tag",
  "revoke-agent",
  "revoke-invite",
  "run-ai-sentinel-cleanup",
  "run-query",
  "save-ingestion-rules",
  "score-ai-tag-bakeoff-field",
  "send-test-render",
  "set-agent-command",
  "set-config",
  "set-sg-nas-config",
  "set-user-apps",
  "snooze-ai-sentinel",
  "stop-hygiene-scan",
  "stop-scan",
  "style-group-health-counts",
  "sync-group-tags",
  "trigger-agent-update",
  "trigger-ai-sentinel-scan",
  "trigger-blank-thumb-cleanup",
  "trigger-compat-audit",
  "trigger-compat-audit-preview",
  "trigger-hygiene-scan",
  "trigger-pdf-backfill",
  "trigger-pdf-text-sample",
  "trigger-popsg-pdf-backfill",
  "trigger-scan",
  "trigger-style-guide-crawl",
  "trigger-tiff-scan",
  "trigger-windows-update",
  "update-bulk-op",
  "update-hygiene-findings",
];

const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));
// Signs everybody in, so that the router itself answers.
vi.mock("./admin-auth.ts", async (original) => ({
  ...await original<Record<string, unknown>>(),
  authenticateUser: () => Promise.resolve({ ok: true, userId: "system", via: "service_role" }),
  requireAdmin: () => Promise.resolve({ ok: true, userId: "system", via: "service_role" }),
}));

async function send(action: string): Promise<string> {
  state.db = new FailingDb();
  const response = await state.handler(
    new Request("http://localhost/functions/v1/admin-api", {
      method: "POST",
      headers: { authorization: "Bearer synthetic" },
      body: JSON.stringify({ action }),
    }),
  );
  return String((await response.json()).error ?? "");
}

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "https://fixture.invalid" } });
  await import("../admin-api/index.ts");
}, 60_000);
beforeEach(() => {
  vi.stubGlobal("Deno", { env: { get: () => "https://fixture.invalid" } });
  vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in this test")));
  for (const method of ["log", "info", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});

describe("admin-api keeps every action", () => {
  it("answers each action, and refuses one it does not know", async () => {
    expect(await send("no-such-action")).toBe("Unknown action: no-such-action");
    const lost: string[] = [];
    for (const action of ACTIONS) if ((await send(action)).startsWith("Unknown action")) lost.push(action);
    expect(lost).toEqual([]);
  }, 60_000);

  it("lists every action of the router here", () => {
    const routed = [...serviceSource("admin").matchAll(/^ {6}case "([a-z0-9-]+)":/gm)].map(([, action]) => action);
    expect(routed.sort()).toEqual(ACTIONS);
  });
});

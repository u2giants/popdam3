/**
 * Shared metadata derivation from asset relative paths.
 *
 * Single source of truth for workflow_status and is_licensed. Used by both
 * agent-api (ingest) and admin-api (reprocess).
 *
 * Licensor and property identity must never be inferred from path segments.
 * Those identities come from ColdLion codes joined to the curated core
 * taxonomy.
 */

import { rowOrThrow } from "./db-result.ts";
import type { Database, TypedClient } from "./typed-client.ts";

type WorkflowStatus = Database["public"]["Enums"]["workflow_status"];

// ── Default workflow folder map ─────────────────────────────────────

export const DEFAULT_WORKFLOW_FOLDER_MAP: Record<string, WorkflowStatus> = {
  "concept approved designs": "concept_approved",
  "concept approved": "concept_approved",
  "concept_approved": "concept_approved",
  "in development": "in_development",
  // Short folder names planned for the NAS rename (u2giants/popdam3#963).
  "in dev": "in_development",
  "freelancer art": "freelancer_art",
  "discontinued": "discontinued",
  "product ideas": "product_ideas",
  "in process": "in_process",
  "customer adopted": "customer_adopted",
  "cust adopted": "customer_adopted",
  "licensor approved": "licensor_approved",
};

// ── Result type ─────────────────────────────────────────────────────

export interface DerivedMetadata {
  workflow_status: WorkflowStatus;
  is_licensed: boolean;
}

// ── Config cache (60s TTL) ──────────────────────────────────────────

interface CachedConfig<T> {
  value: T;
  fetchedAt: number;
}

const CONFIG_CACHE_TTL_MS = 60_000;
const configCache = new Map<string, CachedConfig<unknown>>();

export async function getCachedConfig<T>(db: TypedClient, key: string): Promise<T | null> {
  const cached = configCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < CONFIG_CACHE_TTL_MS) {
    return cached.value as T;
  }
  const data = rowOrThrow(await db.from("admin_config").select("value").eq("key", key).maybeSingle(), "the metadata settings");
  const val = data?.value ?? null;
  configCache.set(key, { value: val, fetchedAt: Date.now() });
  return val as T | null;
}

// ── Main function ───────────────────────────────────────────────────

export async function deriveMetadataFromPath(
  relativePath: string,
  db: TypedClient,
): Promise<DerivedMetadata> {
  const pathParts = relativePath.split("/");
  const normalizedParts = pathParts.map((p) => p.trim().toLowerCase());

  // is_licensed is the folder fallback; ERP overrides it when it knows the item (#596):
  // - Decor/Character Licensed/** => true
  // - Decor/Generic Decor/**      => false
  const decorIndex = normalizedParts.findIndex((p) => p === "decor");
  const subFolder = decorIndex >= 0 ? (normalizedParts[decorIndex + 1] || "") : "";
  const is_licensed = subFolder === "character licensed";

  // Load configurable workflow folder map from admin_config (cached)
  let workflowFolderMap = DEFAULT_WORKFLOW_FOLDER_MAP;
  try {
    const wfValue = await getCachedConfig<Record<string, WorkflowStatus>>(db, "WORKFLOW_FOLDER_MAP");
    if (wfValue && typeof wfValue === "object" && !Array.isArray(wfValue)) {
      workflowFolderMap = { ...DEFAULT_WORKFLOW_FOLDER_MAP, ...wfValue };
    }
  } catch (_) { /* use defaults */ }

  // Skip "Concept Approved Designs" as a workflow signal when under ____New Structure
  const hasNewStructure = pathParts.some((p) => p.startsWith("____New Structure"));
  let workflow_status: WorkflowStatus = "other";

  // Scan from deepest to shallowest for most-specific match
  for (let i = normalizedParts.length - 1; i >= 0; i--) {
    const segment = normalizedParts[i];
    if (hasNewStructure && (segment === "concept approved designs" || segment === "concept approved" || segment === "concept_approved")) continue;
    const matched = workflowFolderMap[segment];
    if (matched) {
      workflow_status = matched;
      break;
    }
  }

  return { workflow_status, is_licensed };
}

import type { Json } from "@/integrations/supabase/types";

export interface SeaDriveLatest {
  version: string;
  mac_url: string | null;
  win_url: string | null;
}

function textOrNull(value: Json | undefined): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** Read the stored SEADRIVE_LATEST value. Null means the page keeps the standard download links. */
export function parseSeaDriveLatest(value: Json | undefined): SeaDriveLatest | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const version = textOrNull(value.version);
  if (!version) return null;
  return { version, mac_url: textOrNull(value.mac_url), win_url: textOrNull(value.win_url) };
}

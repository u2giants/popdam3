import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { NasConfig } from "@/lib/path-utils";

const nasConfigQuery = {
  queryKey: ["nas-config"],
  staleTime: 5 * 60 * 1000,
  queryFn: async () => {
    const { data, error } = await supabase
      .from("admin_config")
      .select("key, value")
      .in("key", ["NAS_HOST", "NAS_IP", "NAS_SHARE"]);
    if (error) throw error;
    const values: Record<string, string> = {};
    for (const row of data ?? []) values[row.key] = String(row.value);
    return values;
  },
};

function withDefaults(values: Record<string, string>): NasConfig {
  return {
    NAS_HOST: values.NAS_HOST ?? "nas",
    NAS_IP: values.NAS_IP ?? "0.0.0.0",
    NAS_SHARE: values.NAS_SHARE ?? "share",
  };
}

function strict(values: Record<string, string>): NasConfig | null {
  return values.NAS_HOST && values.NAS_IP && values.NAS_SHARE ? withDefaults(values) : null;
}

export function useNasConfig(): NasConfig | undefined {
  const query = useQuery({ ...nasConfigQuery, select: withDefaults });
  return query.isError ? undefined : query.data;
}

export function useStrictNasConfig(): NasConfig | null {
  const query = useQuery({ ...nasConfigQuery, select: strict });
  return query.isError ? null : query.data ?? null;
}

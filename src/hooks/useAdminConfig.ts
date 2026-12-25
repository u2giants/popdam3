import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAdminApi } from "@/hooks/useAdminApi";

/** What a stored setting must look like. A stored value of any other type counts as a failed load. */
interface ConfigKinds {
  string: string;
  object: Record<string, unknown>;
  list: string[];
  /** Masked by the server: the value is always blank; read `configured` instead. */
  secret: string;
}
export type AdminConfigSpec = Record<string, keyof ConfigKinds>;

interface ConfigEntry {
  value?: unknown;
  updated_at?: string | null;
  configured?: boolean;
}
interface ConfigResponse {
  config: Record<string, ConfigEntry | undefined>;
}

export interface LoadingAdminConfig {
  status: "loading";
}
export interface FailedAdminConfig {
  status: "failed";
  error: Error;
  retry: () => void;
}
export interface ReadyAdminConfig<S extends AdminConfigSpec> {
  status: "ready";
  /** The stored value, or undefined when it was never set. Only then may a default be shown. */
  value: <K extends keyof S & string>(key: K) => ConfigKinds[S[K]] | undefined;
  /** True when a masked setting has a stored value. */
  configured: (key: keyof S & string) => boolean;
  /** When the setting was last saved, or null when it was never set. */
  updatedAt: (key: keyof S & string) => string | null;
  /** Changes only when the loaded settings change. */
  revision: unknown;
}
export type AdminConfigState<S extends AdminConfigSpec> =
  | LoadingAdminConfig
  | FailedAdminConfig
  | ReadyAdminConfig<S>;

const isKind: Record<keyof ConfigKinds, (value: unknown) => boolean> = {
  string: (value) => typeof value === "string",
  secret: (value) => typeof value === "string",
  object: (value) => typeof value === "object" && !Array.isArray(value),
  list: (value) => Array.isArray(value) && value.every((item) => typeof item === "string"),
};

function checkResponse(response: unknown, spec: AdminConfigSpec): ConfigResponse {
  const config = (response as { config?: unknown } | null | undefined)?.config;
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("The server's answer did not contain any settings.");
  }
  for (const [key, kind] of Object.entries(spec)) {
    const entry = (config as Record<string, unknown>)[key];
    if (entry === undefined) continue;
    const wrapped = !!entry && typeof entry === "object" && "value" in entry;
    if (!wrapped || (entry.value !== null && !isKind[kind](entry.value))) {
      throw new Error(`The saved value of ${key} is not in the expected form.`);
    }
  }
  return response as ConfigResponse;
}

/**
 * Loads admin settings so that "failed to load" can never be mistaken for "never set" (#2183).
 * Values, and therefore defaults, exist only in the "ready" state. A background refresh that
 * fails stays "ready": the good values are still on screen.
 *
 * `cacheName` replaces the key list after "admin-config" in the query key.
 */
export function useAdminConfig<S extends AdminConfigSpec>(spec: S, cacheName?: string): AdminConfigState<S> {
  const { call } = useAdminApi();
  const keys = Object.keys(spec);
  const { data, error, refetch } = useQuery({
    queryKey: ["admin-config", ...(cacheName ? [cacheName] : keys)],
    meta: { showsOwnError: true },
    queryFn: async () => checkResponse(await call("get-config", { keys }), spec),
  });
  const retry = useCallback(() => { void refetch(); }, [refetch]);

  if (data) {
    return {
      status: "ready",
      value: <K extends keyof S & string>(key: K) =>
        (data.config[key]?.value ?? undefined) as ConfigKinds[S[K]] | undefined,
      configured: (key) => data.config[key]?.configured === true,
      updatedAt: (key) => data.config[key]?.updated_at ?? null,
      revision: data,
    };
  }
  if (error) return { status: "failed", error, retry };
  return { status: "loading" };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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

type ConfigEntries<S extends AdminConfigSpec> = { [K in keyof S & string]?: unknown };
type UpdatedAt<S extends AdminConfigSpec> = (key: keyof S & string) => string | null;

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
  /** Use as the form's `key`: it changes when a refused save means the form must start again. */
  generation: number;
  /** Internal to useConfigSave, which knows which loaded times the form was opened with. */
  saveLoadedAt: (entries: ConfigEntries<S>, loadedAt: UpdatedAt<S>) => Promise<void>;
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
  const queryClient = useQueryClient();
  const [generation, setGeneration] = useState(0);
  const keys = Object.keys(spec);
  const { data, error, refetch } = useQuery({
    queryKey: ["admin-config", ...(cacheName ? [cacheName] : keys)],
    meta: { showsOwnError: true },
    queryFn: async () => checkResponse(await call("get-config", { keys }), spec),
  });
  const retry = useCallback(() => { void refetch(); }, [refetch]);

  const saveLoadedAt = async (entries: ConfigEntries<S>, loadedAt: UpdatedAt<S>) => {
    const expected = Object.fromEntries(Object.keys(entries).map((key) => [key, loadedAt(key)]));
    try {
      await call("set-config", { entries, expected_updated_at: expected });
    } catch (e) {
      if (!(e instanceof Error) || !e.message.startsWith("[409]")) throw e;
      // Show the current values, then restart the form so it cannot send its old ones again.
      const reload = await refetch();
      if (!reload.isSuccess) {
        throw new Error("Someone else changed this setting. Nothing was saved. Could not reload the current values. Your edits are still here. Try saving again.");
      }
      setGeneration((n) => n + 1);
      throw new Error("Someone else changed this setting after you opened it. Nothing was saved. The current values are now shown: check them and save again.");
    }
    // Wait for the new times, so a second save straight after this one is not refused.
    await queryClient.invalidateQueries({ queryKey: ["admin-config"] });
  };

  if (data) {
    return {
      status: "ready",
      value: <K extends keyof S & string>(key: K) =>
        (data.config[key]?.value ?? undefined) as ConfigKinds[S[K]] | undefined,
      configured: (key) => data.config[key]?.configured === true,
      updatedAt: (key) => data.config[key]?.updated_at ?? null,
      revision: data,
      generation,
      saveLoadedAt,
    };
  }
  if (error) return { status: "failed", error, retry };
  return { status: "loading" };
}

/**
 * Returns the save function for a form. While the form has unsaved edits (`dirty`), a background
 * refresh may bring newer values that the edits do not include; the save is then checked against
 * the times the edits started from, so it is refused instead of undoing that newer change.
 */
export function useConfigSave<S extends AdminConfigSpec>(config: ReadyAdminConfig<S>, dirty: boolean) {
  const opened = useRef(config);
  /** The settings this form last saved over, until the refreshed ones arrive. */
  const savedOver = useRef<unknown>(null);
  useEffect(() => {
    // This form's own save is not somebody else's change, even if other edits are still unsaved.
    const ownSaveArrived = savedOver.current !== null && savedOver.current !== config.revision;
    if (dirty && !ownSaveArrived) return;
    opened.current = config;
    if (ownSaveArrived) savedOver.current = null;
  });
  return async (entries: ConfigEntries<S>) => {
    await config.saveLoadedAt(entries, opened.current.updatedAt);
    savedOver.current = config.revision;
  };
}

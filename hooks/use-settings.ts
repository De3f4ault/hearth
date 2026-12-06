"use client";

import useSWR from "swr";
import { DEFAULT_SETTINGS } from "@/config/defaults";
import type {
  PatchSettingsInput,
  SettingsMap,
} from "@/lib/validation/settings";
import type { ApiResponse } from "@/types/api";

const SETTINGS_KEY = "/api/settings";

interface SettingsPayload {
  settings: SettingsMap;
  meta: {
    effectiveOllamaBaseUrl: string;
    ollamaBaseUrlSource: "env" | "setting" | "default";
  };
}

async function fetchSettings(url: string): Promise<SettingsMap> {
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json()) as ApiResponse<SettingsPayload>;
  if (!res.ok || !body.ok) {
    throw new Error(!body.ok ? body.error.message : "Failed to load settings");
  }
  return body.data.settings;
}

export type UpdateSettingsResult =
  | { ok: true; settings: SettingsMap }
  | { ok: false; error: string };

export function useSettings(initialSettings?: SettingsMap) {
  const { data, error, isLoading, mutate } = useSWR<SettingsMap>(
    SETTINGS_KEY,
    fetchSettings,
    {
      fallbackData: initialSettings,
      revalidateOnFocus: false,
      dedupingInterval: 5_000,
      shouldRetryOnError: false,
    }
  );

  async function updateSettings(
    patch: PatchSettingsInput
  ): Promise<UpdateSettingsResult> {
    const previous = data ?? initialSettings ?? DEFAULT_SETTINGS;
    const optimistic: SettingsMap = { ...previous, ...patch };

    await mutate(optimistic, { revalidate: false });

    try {
      const res = await fetch(SETTINGS_KEY, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = (await res.json()) as ApiResponse<SettingsPayload>;
      if (!res.ok || !body.ok) {
        throw new Error(
          !body.ok ? body.error.message : `HTTP ${res.status}`
        );
      }

      await mutate(body.data.settings, { revalidate: false });
      return { ok: true, settings: body.data.settings };
    } catch (err) {
      await mutate(previous, { revalidate: false });
      return {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to update settings",
      };
    }
  }

  return {
    settings: data ?? initialSettings ?? DEFAULT_SETTINGS,
    error: error instanceof Error ? error.message : null,
    isLoading,
    mutateSettings: mutate,
    updateSettings,
  };
}

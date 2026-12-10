"use client";

import useSWR from "swr";
import type { ApiResponse } from "@/types/api";
import type { SerializedModel } from "@/types/ollama";

const MODELS_KEY = "/api/models";
const MODELS_POLL_INTERVAL_MS = 60_000;

interface ModelsPayload {
  models: SerializedModel[];
  synced: boolean;
}

async function fetchModels(url: string): Promise<SerializedModel[]> {
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json()) as ApiResponse<ModelsPayload>;

  if (!res.ok || !body.ok) {
    throw new Error(
      !body.ok
        ? body.error.message
        : `Failed to fetch models (HTTP ${res.status})`
    );
  }

  return body.data.models;
}

export function useModels(
  initialModels?: SerializedModel[],
  enabled = true
) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<SerializedModel[]>(
    enabled ? MODELS_KEY : null,
    fetchModels,
    {
      fallbackData: initialModels,
      refreshInterval: enabled ? MODELS_POLL_INTERVAL_MS : 0,
      revalidateOnFocus: false,
      dedupingInterval: 5_000,
      shouldRetryOnError: false,
    }
  );

  return {
    models: data ?? [],
    isLoading,
    isValidating,
    error: error instanceof Error ? error.message : null,
    refreshModels: () => mutate(),
  };
}

"use client";

import useSWR from "swr";
import { fetchApiData } from "@/lib/api-client";
import type { SerializedModel } from "@/types/ollama";

const MODELS_KEY = "/api/models";
const MODELS_POLL_INTERVAL_MS = 60_000;

interface ModelsPayload {
  models: SerializedModel[];
  synced: boolean;
}

async function fetchModels(url: string): Promise<SerializedModel[]> {
  const data = await fetchApiData<ModelsPayload>(url, "Failed to fetch models");
  return data.models;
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

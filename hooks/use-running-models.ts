"use client";

import useSWR from "swr";
import type { RunningModelInfo } from "@/app/api/models/running/route";
import type { ApiResponse } from "@/types/api";

export interface RunningModelsSnapshot {
  models: RunningModelInfo[];
  totalSizeBytes: number;
  totalVramBytes: number;
  totalRamBytes: number;
}

const EMPTY_SNAPSHOT: RunningModelsSnapshot = {
  models: [],
  totalSizeBytes: 0,
  totalVramBytes: 0,
  totalRamBytes: 0,
};

async function fetchRunningModels(url: string): Promise<RunningModelsSnapshot> {
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json()) as ApiResponse<RunningModelsSnapshot>;
  if (!res.ok || !body.ok) {
    throw new Error(
      !body.ok ? body.error.message : "Failed to inspect running models"
    );
  }
  return body.data;
}

export function useRunningModels() {
  const { data, error, isLoading, mutate } = useSWR<RunningModelsSnapshot>(
    "/api/models/running",
    fetchRunningModels,
    {
      fallbackData: EMPTY_SNAPSHOT,
      refreshInterval: 5_000,
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    }
  );

  return {
    snapshot: data ?? EMPTY_SNAPSHOT,
    error: error instanceof Error ? error.message : null,
    isLoading,
    refreshRunningModels: () => mutate(),
  };
}

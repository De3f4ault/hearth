"use client";

import useSWR from "swr";
import type { ApiResponse } from "@/types/api";
import type { OllamaHealthStatus } from "@/types/ollama";

const HEALTH_POLL_INTERVAL_MS = 15_000;

async function fetchHealth(url: string): Promise<OllamaHealthStatus> {
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json()) as ApiResponse<OllamaHealthStatus>;

  // IMPORTANT: GET /api/health intentionally returns HTTP 200 even when Ollama
  // is unreachable (with data.ok === false) to avoid noisy 503 console errors
  // on every polling tick. NEVER check `res.ok` alone — always check `body.ok && body.data.ok`.
  if (!res.ok || !body.ok) {
    return {
      ok: false,
      baseUrl: "",
      latencyMs: 0,
      error: !body.ok
        ? body.error.message
        : `Health endpoint returned HTTP ${res.status}`,
    };
  }

  return body.data;
}

export function useOllamaHealth() {
  const { data, isLoading, mutate } = useSWR<OllamaHealthStatus>(
    "/api/health",
    fetchHealth,
    {
      refreshInterval: HEALTH_POLL_INTERVAL_MS,
      revalidateOnFocus: true,
      dedupingInterval: 2_000,
    }
  );

  return {
    health: data ?? null,
    isReachable: data?.ok ?? false,
    isChecking: isLoading,
    recheck: () => mutate(),
  };
}

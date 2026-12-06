"use client";

import useSWR from "swr";
import type { ApiResponse } from "@/types/api";

export interface ProviderUsageRow {
  provider: string;
  remainingRequests: number | null;
  remainingTokens: number | null;
  limitRemaining: number | null;
  usageDaily: number | null;
  lastUpdatedAt: string;
}

export interface ProviderStatusInfo {
  id: string;
  name: string;
  isLocal: boolean;
  configured: boolean;
}

interface UsagePayload {
  providers: ProviderStatusInfo[];
  usage: ProviderUsageRow[];
}

async function fetchUsage(url: string): Promise<UsagePayload> {
  const res = await fetch(url);
  const body = (await res.json()) as ApiResponse<UsagePayload>;
  if (!res.ok || !body.ok) {
    throw new Error(!body.ok ? body.error.message : "Failed to load usage");
  }
  return body.data;
}

export function useProviderUsage() {
  const { data, error, mutate } = useSWR<UsagePayload>(
    "/api/usage",
    fetchUsage,
    {
      revalidateOnFocus: false,
      dedupingInterval: 10_000,
    }
  );

  return {
    providers: data?.providers ?? [],
    usage: data?.usage ?? [],
    error: error instanceof Error ? error.message : null,
    refreshUsage: () => mutate(),
  };
}

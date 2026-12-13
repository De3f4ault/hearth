"use client";

import useSWR from "swr";
import type { SerializedWorkspace } from "@/lib/db/workspaces";
import type { ApiResponse } from "@/types/api";

const WORKSPACES_KEY = "/api/workspaces";

async function fetchWorkspaces(url: string): Promise<SerializedWorkspace[]> {
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json()) as ApiResponse<{
    workspaces: SerializedWorkspace[];
  }>;

  if (!res.ok || !body.ok) {
    throw new Error(
      !body.ok
        ? body.error.message
        : `Failed to fetch workspaces (HTTP ${res.status})`
    );
  }

  return body.data.workspaces;
}

export function useWorkspaces() {
  const { data, error, isLoading, mutate } = useSWR<SerializedWorkspace[]>(
    WORKSPACES_KEY,
    fetchWorkspaces,
    {
      revalidateOnFocus: true,
      dedupingInterval: 2_000,
    }
  );

  return {
    workspaces: data ?? [],
    isLoading,
    error: error instanceof Error ? error.message : null,
    mutateWorkspaces: mutate,
  };
}

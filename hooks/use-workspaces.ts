"use client";

import useSWR from "swr";
import { fetchApiData } from "@/lib/api-client";
import type { SerializedWorkspace } from "@/lib/db/workspaces";

const WORKSPACES_KEY = "/api/workspaces";

async function fetchWorkspaces(url: string): Promise<SerializedWorkspace[]> {
  const data = await fetchApiData<{ workspaces: SerializedWorkspace[] }>(
    url,
    "Failed to fetch workspaces"
  );
  return data.workspaces;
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

"use client";

import useSWR from "swr";
import type { ApiResponse } from "@/types/api";
import type { SerializedConversation } from "@/types/chat";

const CONVERSATIONS_KEY = "/api/conversations";
const CONVERSATIONS_POLL_INTERVAL_MS = 15_000;

async function fetchConversations(
  url: string
): Promise<SerializedConversation[]> {
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json()) as ApiResponse<{
    conversations: SerializedConversation[];
  }>;

  if (!res.ok || !body.ok) {
    throw new Error(
      !body.ok
        ? body.error.message
        : `Failed to fetch conversations (HTTP ${res.status})`
    );
  }

  return body.data.conversations;
}

export function useConversations(
  initialConversations?: SerializedConversation[]
) {
  const { data, error, isLoading, mutate } = useSWR<SerializedConversation[]>(
    CONVERSATIONS_KEY,
    fetchConversations,
    {
      fallbackData: initialConversations,
      refreshInterval: CONVERSATIONS_POLL_INTERVAL_MS,
      revalidateOnFocus: true,
      dedupingInterval: 2_000,
    }
  );

  return {
    conversations: data ?? [],
    isLoading,
    error: error instanceof Error ? error.message : null,
    mutateConversations: mutate,
  };
}

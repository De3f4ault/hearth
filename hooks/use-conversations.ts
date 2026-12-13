"use client";

import useSWR from "swr";
import { fetchApiData } from "@/lib/api-client";
import type { SerializedConversation } from "@/types/chat";

const CONVERSATIONS_KEY = "/api/conversations";
const CONVERSATIONS_POLL_INTERVAL_MS = 15_000;

async function fetchConversations(
  url: string
): Promise<SerializedConversation[]> {
  const data = await fetchApiData<{ conversations: SerializedConversation[] }>(
    url,
    "Failed to fetch conversations"
  );
  return data.conversations;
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

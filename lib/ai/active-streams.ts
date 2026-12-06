export interface ActiveStreamEntry {
  messageId: string;
  conversationId: string;
  controller: AbortController;
  stopReason?: string;
}

const globalForStreams = globalThis as typeof globalThis & {
  __hearthActiveStreams?: Map<string, ActiveStreamEntry>;
};

const activeStreams: Map<string, ActiveStreamEntry> =
  globalForStreams.__hearthActiveStreams ??
  (globalForStreams.__hearthActiveStreams = new Map<
    string,
    ActiveStreamEntry
  >());

export function registerActiveStream(
  messageId: string,
  conversationId: string
): ActiveStreamEntry {
  const entry: ActiveStreamEntry = {
    messageId,
    conversationId,
    controller: new AbortController(),
  };
  activeStreams.set(messageId, entry);
  return entry;
}

export function getActiveStream(
  messageId: string
): ActiveStreamEntry | undefined {
  return activeStreams.get(messageId);
}

export function getActiveStreamIds(): string[] {
  return Array.from(activeStreams.keys());
}

export function unregisterActiveStream(messageId: string): void {
  activeStreams.delete(messageId);
}

export function stopStreamsForConversation(
  conversationId: string,
  reason = "Cancelled by user",
  messageId?: string
): number {
  let count = 0;
  for (const entry of activeStreams.values()) {
    if (entry.conversationId !== conversationId) continue;
    if (messageId && entry.messageId !== messageId) continue;
    entry.stopReason = reason;
    entry.controller.abort();
    count++;
  }
  return count;
}

export function stopAllActiveStreams(reason = "Models unloaded"): number {
  let count = 0;
  for (const entry of activeStreams.values()) {
    entry.stopReason = reason;
    entry.controller.abort();
    count++;
  }
  return count;
}

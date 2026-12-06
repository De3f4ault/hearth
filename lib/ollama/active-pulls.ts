import type { PullSseEvent } from "@/types/ollama";
import { getOllamaBaseUrl } from "./client";
import { translateOllamaError } from "./errors";
import { listAndSyncModels } from "./models";
import { encodeSseEvent, openPullStream, parsePullLine } from "./pull";

export interface LayerProgress {
  digest: string;
  status: string;
  total: number;
  completed: number;
}

export type ServerPullStatus = "pulling" | "completed" | "error" | "cancelled";

export interface ActivePullSnapshot {
  modelName: string;
  status: ServerPullStatus;
  layers: LayerProgress[];
  statusText: string;
  percent: number | null;
  startedAt: number;
  finalEvent: PullSseEvent | null;
}

export interface ActivePullEntry {
  modelName: string;
  controller: AbortController;
  subscribers: Set<(event: PullSseEvent) => void>;
  layers: Map<string, LayerProgress>;
  lastStatusText: string;
  percent: number | null;
  status: ServerPullStatus;
  finalEvent: PullSseEvent | null;
  startedAt: number;
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

const REGISTRY_RETENTION_MS = 30_000;

const globalForPulls = globalThis as typeof globalThis & {
  __hearthActivePulls?: Map<string, ActivePullEntry>;
};

const activePulls: Map<string, ActivePullEntry> =
  globalForPulls.__hearthActivePulls ??
  (globalForPulls.__hearthActivePulls = new Map<string, ActivePullEntry>());

function computeAggregatePercent(layers: Map<string, LayerProgress>): number | null {
  let totalBytes = 0;
  let completedBytes = 0;
  for (const layer of layers.values()) {
    if (layer.total > 0) {
      totalBytes += layer.total;
      completedBytes += Math.min(layer.completed, layer.total);
    }
  }
  return totalBytes > 0 ? Math.round((completedBytes / totalBytes) * 100) : null;
}

function broadcastEvent(entry: ActivePullEntry, event: PullSseEvent): void {
  for (const listener of entry.subscribers) {
    try {
      listener(event);
    } catch {
      // Ignore closed/failed subscriber callbacks.
    }
  }
}

function scheduleEntryCleanup(modelName: string, delayMs = REGISTRY_RETENTION_MS): void {
  const entry = activePulls.get(modelName);
  if (!entry) return;
  if (entry.cleanupTimer) {
    clearTimeout(entry.cleanupTimer);
  }
  entry.cleanupTimer = setTimeout(() => {
    const current = activePulls.get(modelName);
    if (!current || current !== entry) return;
    current.subscribers.clear();
    current.layers.clear();
    activePulls.delete(modelName);
  }, delayMs);
}

function applyProgressEvent(entry: ActivePullEntry, event: PullSseEvent): void {
  if (event.type !== "progress") return;
  entry.lastStatusText = event.status;

  if (event.digest) {
    const existing = entry.layers.get(event.digest);
    const total = event.total ?? existing?.total ?? 0;
    const completed = event.completed ?? existing?.completed ?? 0;
    entry.layers.set(event.digest, {
      digest: event.digest,
      status: event.status,
      total,
      completed,
    });
    entry.percent = computeAggregatePercent(entry.layers);
  } else if (event.percent !== undefined) {
    entry.percent = event.percent;
  }
}

async function runPullPump(entry: ActivePullEntry): Promise<void> {
  let baseUrl = "http://localhost:11434";

  try {
    baseUrl = await getOllamaBaseUrl();
    const connection = await openPullStream(
      entry.modelName,
      entry.controller.signal
    );
    baseUrl = connection.baseUrl;

    const decoder = new TextDecoder("utf-8");
    const reader = connection.body.getReader();
    let buffer = "";
    let failed = false;

    try {
      while (true) {
        if (entry.status === "cancelled" || entry.controller.signal.aborted) {
          failed = true;
          await reader.cancel().catch(() => {});
          break;
        }

        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const event = parsePullLine(line);
          if (!event) continue;

          if (event.type === "error") {
            failed = true;
            entry.status = "error";
            entry.finalEvent = event;
            broadcastEvent(entry, event);
            await reader.cancel().catch(() => {});
            break;
          }

          applyProgressEvent(entry, event);
          broadcastEvent(entry, event);
        }

        if (failed) break;
      }

      if (!failed && entry.status === "pulling") {
        const tail = buffer + decoder.decode();
        if (tail.trim()) {
          const event = parsePullLine(tail);
          if (event) {
            if (event.type === "error") {
              failed = true;
              entry.status = "error";
              entry.finalEvent = event;
              broadcastEvent(entry, event);
            } else {
              applyProgressEvent(entry, event);
              broadcastEvent(entry, event);
            }
          }
        }
      }

      if (!failed && entry.status === "pulling") {
        await listAndSyncModels().catch(() => {});
        const doneEvent: PullSseEvent = {
          type: "done",
          model: entry.modelName,
        };
        entry.status = "completed";
        entry.percent = 100;
        entry.lastStatusText = "Completed";
        entry.finalEvent = doneEvent;
        broadcastEvent(entry, doneEvent);
      }
    } finally {
      reader.releaseLock();
    }
  } catch (err) {
    if (entry.status === "cancelled" || entry.controller.signal.aborted) {
      return;
    }
    const { error } = translateOllamaError(err, {
      baseUrl,
      operation: "pull",
    });
    const errorEvent: PullSseEvent = { type: "error", error };
    entry.status = "error";
    entry.finalEvent = errorEvent;
    broadcastEvent(entry, errorEvent);
  } finally {
    if (entry.status !== "cancelled") {
      entry.subscribers.clear();
      scheduleEntryCleanup(entry.modelName, REGISTRY_RETENTION_MS);
    }
  }
}

export function getActivePull(modelName: string): ActivePullEntry | undefined {
  return activePulls.get(modelName);
}

export function getActivePullSnapshots(): ActivePullSnapshot[] {
  return Array.from(activePulls.values()).map((entry) => ({
    modelName: entry.modelName,
    status: entry.status,
    layers: Array.from(entry.layers.values()),
    statusText: entry.lastStatusText,
    percent: entry.percent,
    startedAt: entry.startedAt,
    finalEvent: entry.finalEvent,
  }));
}

export function ensureActivePull(modelName: string): ActivePullEntry {
  const existing = activePulls.get(modelName);
  if (existing && existing.status === "pulling") {
    return existing;
  }

  if (existing?.cleanupTimer) {
    clearTimeout(existing.cleanupTimer);
  }

  const entry: ActivePullEntry = {
    modelName,
    controller: new AbortController(),
    subscribers: new Set(),
    layers: new Map(),
    lastStatusText: "starting pull…",
    percent: null,
    status: "pulling",
    finalEvent: null,
    startedAt: Date.now(),
  };

  activePulls.set(modelName, entry);
  void runPullPump(entry);
  return entry;
}

export function cancelActivePull(modelName: string): boolean {
  const entry = activePulls.get(modelName);
  if (!entry) return false;

  if (entry.cleanupTimer) {
    clearTimeout(entry.cleanupTimer);
    entry.cleanupTimer = undefined;
  }

  const cancelEvent: PullSseEvent = {
    type: "error",
    error: {
      code: "CANCELLED",
      message: "Pull cancelled by user",
    },
  };

  entry.status = "cancelled";
  entry.finalEvent = cancelEvent;
  entry.controller.abort();
  broadcastEvent(entry, cancelEvent);

  entry.subscribers.clear();
  entry.layers.clear();
  activePulls.delete(modelName);
  return true;
}

/**
 * Creates a client-facing SSE stream attached to a background ActivePullEntry.
 * Closing the client HTTP stream only unsubscribes this listener; it never
 * aborts the underlying Ollama pull.
 */
export function createSubscriberSseStream(
  entry: ActivePullEntry
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const send = (event: PullSseEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encodeSseEvent(encoder, event));
          if (event.type === "done" || event.type === "error") {
            closed = true;
            unsubscribe?.();
            controller.close();
          }
        } catch {
          closed = true;
          unsubscribe?.();
        }
      };

      // Replay bounded per-layer snapshot (O(layers) memory)
      for (const layer of entry.layers.values()) {
        const layerPercent =
          layer.total > 0
            ? Math.min(100, Math.round((layer.completed / layer.total) * 100))
            : undefined;
        send({
          type: "progress",
          status: layer.status,
          digest: layer.digest,
          total: layer.total,
          completed: layer.completed,
          percent: layerPercent,
        });
      }

      if (entry.lastStatusText) {
        send({
          type: "progress",
          status: entry.lastStatusText,
          percent: entry.percent ?? undefined,
        });
      }

      if (entry.finalEvent) {
        send(entry.finalEvent);
        return;
      }

      entry.subscribers.add(send);
      unsubscribe = () => {
        entry.subscribers.delete(send);
      };
    },
    cancel() {
      unsubscribe?.();
    },
  });
}

export function createSyntheticDoneSseStream(
  modelName: string
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encodeSseEvent(encoder, { type: "done", model: modelName })
      );
      controller.close();
    },
  });
}

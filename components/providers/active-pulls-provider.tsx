"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import type { ApiResponse } from "@/types/api";
import type { PullSseEvent } from "@/types/ollama";

export type PullStatus = "pulling" | "completed" | "error" | "cancelled";

export interface LayerProgress {
  digest: string;
  status: string;
  total: number;
  completed: number;
}

export interface PullState {
  modelName: string;
  status: PullStatus;
  statusText: string;
  layers: Map<string, LayerProgress>;
  percent: number | null;
  completedBytes: number;
  totalBytes: number;
  doneLayers: number;
  totalLayers: number;
  errorMessage: string | null;
  startedAt: number;
  lastUpdatedAt: number;
}

interface ServerPullSnapshot {
  modelName: string;
  status: PullStatus;
  layers: LayerProgress[];
  statusText: string;
  percent: number | null;
  startedAt: number;
  finalEvent: PullSseEvent | null;
}

interface ActivePullsContextValue {
  pulls: PullState[];
  activePullCount: number;
  startPull: (modelName: string, options?: { reattach?: boolean }) => void;
  cancelPull: (modelName: string) => void;
  dismissPull: (modelName: string) => void;
  isPullingModel: (modelName: string) => boolean;
}

const COMPLETED_EVICTION_MS = 30_000;
const CANCELLED_EVICTION_MS = 10_000;

const ActivePullsContext = createContext<ActivePullsContextValue | null>(null);

function computeLayerStats(layers: Map<string, LayerProgress>): {
  percent: number | null;
  completedBytes: number;
  totalBytes: number;
  doneLayers: number;
  totalLayers: number;
} {
  let totalBytes = 0;
  let completedBytes = 0;
  let doneLayers = 0;
  let totalLayers = 0;

  for (const layer of layers.values()) {
    if (layer.total > 0) {
      totalLayers++;
      totalBytes += layer.total;
      const c = Math.min(layer.completed, layer.total);
      completedBytes += c;
      if (c >= layer.total) doneLayers++;
    }
  }

  const percent =
    totalBytes > 0 ? Math.round((completedBytes / totalBytes) * 100) : null;

  return { percent, completedBytes, totalBytes, doneLayers, totalLayers };
}

export function ActivePullsProvider({ children }: { children: ReactNode }) {
  const { mutate } = useSWRConfig();
  const pullsRef = useRef<Map<string, PullState>>(new Map());
  const readersRef = useRef<Map<string, ReadableStreamDefaultReader<Uint8Array>>>(
    new Map()
  );
  const evictionTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const isPageUnloadingRef = useRef(false);
  const [pulls, setPulls] = useState<PullState[]>([]);

  const syncPullsState = useCallback(() => {
    setPulls(Array.from(pullsRef.current.values()));
  }, []);

  const clearEvictionTimer = useCallback((modelName: string) => {
    const existing = evictionTimersRef.current.get(modelName);
    if (existing) {
      clearTimeout(existing);
      evictionTimersRef.current.delete(modelName);
    }
  }, []);

  const scheduleEviction = useCallback(
    (modelName: string, delayMs: number) => {
      clearEvictionTimer(modelName);
      const timer = setTimeout(() => {
        evictionTimersRef.current.delete(modelName);
        const current = pullsRef.current.get(modelName);
        if (!current || current.status === "pulling") return;
        pullsRef.current.delete(modelName);
        syncPullsState();
      }, delayMs);
      evictionTimersRef.current.set(modelName, timer);
    },
    [clearEvictionTimer, syncPullsState]
  );

  const dismissPull = useCallback(
    (modelName: string) => {
      clearEvictionTimer(modelName);
      if (pullsRef.current.delete(modelName)) {
        syncPullsState();
      }
    },
    [clearEvictionTimer, syncPullsState]
  );

  useEffect(() => {
    const handleBeforeUnload = () => {
      isPageUnloadingRef.current = true;
    };
    const handlePageShow = () => {
      isPageUnloadingRef.current = false;
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  const startPull = useCallback(
    (rawName: string, options?: { reattach?: boolean }) => {
      const modelName = rawName.trim();
      if (!modelName) return;

      clearEvictionTimer(modelName);

      // Avoid opening a duplicate reader if one is already attached.
      if (readersRef.current.has(modelName)) {
        return;
      }

      const existing = pullsRef.current.get(modelName);
      if (!existing || existing.status !== "pulling") {
        const now = Date.now();
        pullsRef.current.set(modelName, {
          modelName,
          status: "pulling",
          statusText: "starting pull…",
          layers: new Map(),
          percent: null,
          completedBytes: 0,
          totalBytes: 0,
          doneLayers: 0,
          totalLayers: 0,
          errorMessage: null,
          startedAt: existing?.startedAt ?? now,
          lastUpdatedAt: now,
        });
        syncPullsState();
      }

      void (async () => {
        try {
          const res = await fetch("/api/models/pull", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: modelName,
              ...(options?.reattach ? { reattach: true } : {}),
            }),
          });

          if (!res.ok) {
            const json = (await res.json().catch(() => null)) as
              | ApiResponse<never>
              | null;
            const msg =
              json && !json.ok
                ? json.error.message
                : `Pull failed (HTTP ${res.status})`;
            const current = pullsRef.current.get(modelName);
            if (current) {
              pullsRef.current.set(modelName, {
                ...current,
                status: "error",
                statusText: "Failed",
                errorMessage: msg,
                lastUpdatedAt: Date.now(),
              });
              syncPullsState();
            }
            toast.error(msg);
            return;
          }

          if (!res.body) {
            throw new Error("Server returned an empty pull stream");
          }

          const reader = res.body.getReader();
          readersRef.current.set(modelName, reader);
          const decoder = new TextDecoder("utf-8");
          let buffer = "";
          let terminalHandled = false;

          const applyEvent = (event: PullSseEvent) => {
            const current = pullsRef.current.get(modelName);
            if (!current) return;

            if (event.type === "progress") {
              const nextLayers = new Map(current.layers);
              if (event.digest) {
                const prevLayer = nextLayers.get(event.digest);
                const total = event.total ?? prevLayer?.total ?? 0;
                const completed = event.completed ?? prevLayer?.completed ?? 0;
                nextLayers.set(event.digest, {
                  digest: event.digest,
                  status: event.status,
                  total,
                  completed,
                });
              }
              const stats = computeLayerStats(nextLayers);
              pullsRef.current.set(modelName, {
                ...current,
                status: "pulling",
                statusText: event.status,
                layers: nextLayers,
                percent:
                  stats.percent ??
                  (event.percent !== undefined ? event.percent : current.percent),
                completedBytes: stats.completedBytes,
                totalBytes: stats.totalBytes,
                doneLayers: stats.doneLayers,
                totalLayers: stats.totalLayers,
                lastUpdatedAt: Date.now(),
              });
              syncPullsState();
            } else if (event.type === "error") {
              terminalHandled = true;
              if (event.error.code === "CANCELLED") {
                pullsRef.current.set(modelName, {
                  ...current,
                  status: "cancelled",
                  statusText: "Cancelled",
                  errorMessage: null,
                  lastUpdatedAt: Date.now(),
                });
                syncPullsState();
                scheduleEviction(modelName, CANCELLED_EVICTION_MS);
              } else {
                pullsRef.current.set(modelName, {
                  ...current,
                  status: "error",
                  statusText: "Failed",
                  errorMessage: event.error.message,
                  lastUpdatedAt: Date.now(),
                });
                syncPullsState();
                toast.error(`Failed to pull ${modelName}: ${event.error.message}`);
              }
            } else if (event.type === "done") {
              terminalHandled = true;
              pullsRef.current.set(modelName, {
                ...current,
                status: "completed",
                statusText: "Downloaded",
                percent: 100,
                errorMessage: null,
                lastUpdatedAt: Date.now(),
              });
              syncPullsState();
              scheduleEviction(modelName, COMPLETED_EVICTION_MS);
              void mutate("/api/models");
              toast.success(`Pulled ${modelName}`);
            }
          };

          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;

              buffer += decoder.decode(value, { stream: true });
              const blocks = buffer.split("\n\n");
              buffer = blocks.pop() ?? "";

              for (const block of blocks) {
                const dataLine = block
                  .split("\n")
                  .find((l) => l.startsWith("data:"));
                if (!dataLine) continue;
                const jsonStr = dataLine.slice(5).trim();
                if (!jsonStr) continue;
                try {
                  const event = JSON.parse(jsonStr) as PullSseEvent;
                  applyEvent(event);
                } catch {
                  // Ignore malformed SSE event.
                }
              }
            }
          } finally {
            readersRef.current.delete(modelName);
            reader.releaseLock();
          }

          const latest = pullsRef.current.get(modelName);
          if (
            !terminalHandled &&
            latest &&
            latest.status === "pulling" &&
            !isPageUnloadingRef.current
          ) {
            pullsRef.current.set(modelName, {
              ...latest,
              status: "error",
              statusText: "Stream ended unexpectedly",
              errorMessage: "Stream ended before completion",
              lastUpdatedAt: Date.now(),
            });
            syncPullsState();
          }
        } catch (err) {
          readersRef.current.delete(modelName);
          if (isPageUnloadingRef.current) return;

          const current = pullsRef.current.get(modelName);
          if (!current || current.status === "cancelled") return;

          // If the browser's SSE stream dropped (e.g. Firefox "Error in input stream"
          // during HMR/network hiccup), check if the server pull is still alive and
          // auto-reattach instead of falsely failing.
          const checkRes = await fetch("/api/models/pull").catch(() => null);
          if (checkRes?.ok) {
            const checkJson = (await checkRes.json().catch(() => null)) as
              | ApiResponse<{ activePulls: ServerPullSnapshot[] }>
              | null;
            const serverEntry =
              checkJson && checkJson.ok
                ? checkJson.data.activePulls.find(
                    (p) => p.modelName === modelName
                  )
                : undefined;
            if (serverEntry && serverEntry.status === "pulling") {
              startPull(modelName, { reattach: true });
              return;
            }
          }

          const message =
            err instanceof Error ? err.message : "Network error while pulling";
          pullsRef.current.set(modelName, {
            ...current,
            status: "error",
            statusText: "Failed",
            errorMessage: message,
            lastUpdatedAt: Date.now(),
          });
          syncPullsState();
          toast.error(`Failed to pull ${modelName}: ${message}`);
        }
      })();
    },
    [clearEvictionTimer, mutate, scheduleEviction, syncPullsState]
  );

  // Amendment 5: Server cancel first (fire-and-forget), then client reader cancel,
  // then optimistic status update, then verify after 500ms.
  const cancelPull = useCallback(
    (modelName: string) => {
      const cancelPromise = fetch(
        `/api/models/pull/${encodeURIComponent(modelName)}/cancel`,
        { method: "POST" }
      );

      const reader = readersRef.current.get(modelName);
      if (reader) {
        readersRef.current.delete(modelName);
        void reader.cancel().catch(() => {});
      }

      const current = pullsRef.current.get(modelName);
      if (current) {
        pullsRef.current.set(modelName, {
          ...current,
          status: "cancelled",
          statusText: "Cancelled",
          errorMessage: null,
          lastUpdatedAt: Date.now(),
        });
        syncPullsState();
        scheduleEviction(modelName, CANCELLED_EVICTION_MS);
      }

      void cancelPromise
        .then(async (res) => {
          if (!res.ok) {
            toast.error(
              "Cancel request failed — pull may continue in background."
            );
            return;
          }
          await new Promise((r) => setTimeout(r, 500));
          const verifyRes = await fetch("/api/models/pull").catch(() => null);
          if (verifyRes?.ok) {
            const verifyJson = (await verifyRes.json().catch(() => null)) as
              | ApiResponse<{ activePulls: ServerPullSnapshot[] }>
              | null;
            const stillActive =
              verifyJson &&
              verifyJson.ok &&
              verifyJson.data.activePulls.some(
                (p) => p.modelName === modelName && p.status === "pulling"
              );
            if (stillActive) {
              toast.error(
                "Cancel request failed — pull may continue in background."
              );
              return;
            }
          }
          toast.info(`Cancelled ${modelName} download`);
        })
        .catch(() => {
          toast.error(
            "Cancel request failed — pull may continue in background."
          );
        });
    },
    [scheduleEviction, syncPullsState]
  );

  // Amendment 2: Hydrate full snapshots immediately on mount (F5 recovery),
  // then re-attach for live updates on active pulls.
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/models/pull");
        if (!res.ok || !active) return;
        const json = (await res.json()) as ApiResponse<{
          activePulls: ServerPullSnapshot[];
        }>;
        if (!json.ok || !active) return;

        for (const snap of json.data.activePulls) {
          const layerMap = new Map<string, LayerProgress>();
          for (const layer of snap.layers) {
            layerMap.set(layer.digest, layer);
          }
          const stats = computeLayerStats(layerMap);
          pullsRef.current.set(snap.modelName, {
            modelName: snap.modelName,
            status: snap.status,
            statusText: snap.statusText || "downloading…",
            layers: layerMap,
            percent: stats.percent ?? snap.percent,
            completedBytes: stats.completedBytes,
            totalBytes: stats.totalBytes,
            doneLayers: stats.doneLayers,
            totalLayers: stats.totalLayers,
            errorMessage:
              snap.finalEvent?.type === "error"
                ? snap.finalEvent.error.message
                : null,
            startedAt: snap.startedAt,
            lastUpdatedAt: Date.now(),
          });
        }
        syncPullsState();

        for (const snap of json.data.activePulls) {
          if (snap.status === "pulling") {
            startPull(snap.modelName, { reattach: true });
          } else if (snap.status === "completed") {
            scheduleEviction(snap.modelName, COMPLETED_EVICTION_MS);
            void mutate("/api/models");
          } else if (snap.status === "cancelled") {
            scheduleEviction(snap.modelName, CANCELLED_EVICTION_MS);
          }
        }
      } catch {
        // Non-fatal on mount.
      }
    })();

    return () => {
      active = false;
    };
  }, [mutate, scheduleEviction, startPull, syncPullsState]);

  const isPullingModel = useCallback(
    (modelName: string) =>
      pulls.some((p) => p.modelName === modelName && p.status === "pulling"),
    [pulls]
  );

  const activePullCount = useMemo(
    () => pulls.filter((p) => p.status === "pulling").length,
    [pulls]
  );

  const value = useMemo<ActivePullsContextValue>(
    () => ({
      pulls,
      activePullCount,
      startPull,
      cancelPull,
      dismissPull,
      isPullingModel,
    }),
    [pulls, activePullCount, startPull, cancelPull, dismissPull, isPullingModel]
  );

  return (
    <ActivePullsContext.Provider value={value}>
      {children}
    </ActivePullsContext.Provider>
  );
}

export function useActivePulls(): ActivePullsContextValue {
  const ctx = useContext(ActivePullsContext);
  if (!ctx) {
    throw new Error("useActivePulls must be used within ActivePullsProvider");
  }
  return ctx;
}

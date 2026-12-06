"use client";

import { ChevronDown, ChevronRight, Cpu, PowerOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useActiveGenerations } from "@/components/providers/active-generations-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useRunningModels } from "@/hooks/use-running-models";
import type { ApiResponse } from "@/types/api";

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  const gb = bytes / 1_000_000_000;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / 1_000_000)} MB`;
}

function formatExpiry(expiresAt: string | null): string {
  if (!expiresAt) return "—";
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return "Expiring…";
  const totalSec = Math.round(diffMs / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}m ${sec}s`;
}

export function RunningModelsPanel() {
  const { snapshot, error, refreshRunningModels } = useRunningModels();
  const { abortAll, activeGenerationCount } = useActiveGenerations();

  const [isOpen, setIsOpen] = useState(false);
  const [isUnloading, setIsUnloading] = useState(false);

  const loadedCount = snapshot.models.length;
  const showBody = loadedCount > 0 || isOpen;
  const hasAnythingToStop = loadedCount > 0 || activeGenerationCount > 0;

  async function handleStopAndUnloadAll() {
    if (isUnloading || !hasAnythingToStop) return;
    setIsUnloading(true);
    try {
      const stoppedCount = await abortAll();
      const res = await fetch("/api/models/unload", { method: "POST" });
      const body = (await res.json()) as ApiResponse<{ unloaded: string[] }>;

      if (!res.ok || !body.ok) {
        toast.error(
          !body.ok ? body.error.message : "Failed to unload running models"
        );
        return;
      }

      await refreshRunningModels();

      const unloadedCount = body.data.unloaded.length;
      if (unloadedCount > 0 && stoppedCount > 0) {
        toast.success(
          `Stopped ${stoppedCount} stream(s) and unloaded ${unloadedCount} model(s).`
        );
      } else if (unloadedCount > 0) {
        toast.success(`Unloaded ${unloadedCount} model(s) from memory.`);
      } else if (stoppedCount > 0) {
        toast.success(`Stopped ${stoppedCount} active generation(s).`);
      } else {
        toast.info("No loaded models in memory.");
      }
    } catch {
      toast.error("Failed to unload running models");
    } finally {
      setIsUnloading(false);
    }
  }

  return (
    <div className="mb-5 rounded-2xl border border-border/70 bg-muted/20">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-expanded={showBody}
          className="inline-flex items-center gap-2 text-left text-xs font-medium text-foreground hover:text-foreground/80 focus:outline-none"
        >
          {showBody ? (
            <ChevronDown className="size-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 text-muted-foreground" />
          )}
          <Cpu className="size-3.5 text-muted-foreground" />
          <span>Running in Memory</span>
          <Badge variant="secondary" className="font-mono text-[10px]">
            {loadedCount} loaded
          </Badge>
          {loadedCount > 0 ? (
            <span className="text-[11px] font-normal text-muted-foreground">
              {formatBytes(snapshot.totalRamBytes)} RAM ·{" "}
              {formatBytes(snapshot.totalVramBytes)} VRAM
            </span>
          ) : null}
        </button>

        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={!hasAnythingToStop || isUnloading}
          onClick={() => void handleStopAndUnloadAll()}
          className="gap-1.5 rounded-full border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <PowerOff className="size-3" />
          {isUnloading ? "Unloading…" : "Stop & Unload All"}
        </Button>
      </div>

      {showBody ? (
        <div className="border-t border-border px-4 py-3">
          {error ? (
            <p className="text-xs text-muted-foreground">
              Unable to query loaded models ({error}).
            </p>
          ) : loadedCount === 0 ? (
            <p className="text-xs text-muted-foreground">
              No models currently warm in RAM/VRAM.
            </p>
          ) : (
            <div className="space-y-2">
              {snapshot.models.map((m) => (
                <div
                  key={m.name}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <span className="truncate font-mono font-medium">
                      {m.name}
                    </span>
                    {m.parameterSize ? (
                      <Badge variant="outline" className="text-[10px]">
                        {m.parameterSize}
                      </Badge>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
                    <span>RAM {formatBytes(m.ramBytes)}</span>
                    <span>VRAM {formatBytes(m.vramBytes)}</span>
                    <span>TTL {formatExpiry(m.expiresAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

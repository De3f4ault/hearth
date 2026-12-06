"use client";

import {
  AlertCircle,
  CheckCircle2,
  Download,
  RotateCcw,
  X,
} from "lucide-react";
import { useActivePulls } from "@/components/providers/active-pulls-provider";
import { Button } from "@/components/ui/button";

function fmtBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const gb = bytes / 1_073_741_824;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1_048_576;
  if (mb >= 1) return `${mb.toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export function ActiveDownloadsPanel() {
  const { pulls, activePullCount, cancelPull, dismissPull, startPull } =
    useActivePulls();

  if (pulls.length === 0) return null;

  return (
    <div
      className="mb-6 rounded-lg border border-border bg-card"
      data-testid="active-downloads-panel"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Download className="size-4 text-primary" />
          <span>Active Downloads</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {activePullCount > 0 ? `${activePullCount} active` : `${pulls.length} recent`}
          </span>
        </div>
      </div>

      <div className="divide-y divide-border">
        {pulls.map((pull) => {
          const isPulling = pull.status === "pulling";
          const isCompleted = pull.status === "completed";
          const isError = pull.status === "error";
          const isCancelled = pull.status === "cancelled";

          return (
            <div
              key={pull.modelName}
              className="flex flex-col gap-2 px-4 py-3"
              data-testid={`active-download-${pull.modelName}`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  {isCompleted ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  ) : isError ? (
                    <AlertCircle className="size-4 shrink-0 text-destructive" />
                  ) : (
                    <span
                      className={`size-2 shrink-0 rounded-full ${
                        isPulling ? "animate-pulse bg-primary" : "bg-muted-foreground"
                      }`}
                    />
                  )}
                  <span className="truncate font-mono text-sm font-medium">
                    {pull.modelName}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    · {pull.statusText}
                    {pull.totalLayers > 0 && isPulling
                      ? ` (${pull.doneLayers}/${pull.totalLayers} layers)`
                      : ""}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {pull.totalBytes > 0 && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {fmtBytes(pull.completedBytes)} / {fmtBytes(pull.totalBytes)}
                      {pull.percent !== null ? ` · ${pull.percent}%` : ""}
                    </span>
                  )}
                  {pull.totalBytes === 0 && pull.percent !== null && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {pull.percent}%
                    </span>
                  )}

                  {isPulling ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => cancelPull(pull.modelName)}
                      aria-label={`Cancel ${pull.modelName} download`}
                    >
                      <X className="size-3.5" />
                      Cancel
                    </Button>
                  ) : (
                    <>
                      {isError && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => startPull(pull.modelName)}
                        >
                          <RotateCcw className="size-3.5" />
                          Retry
                        </Button>
                      )}
                      {(isCompleted || isError || isCancelled) && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => dismissPull(pull.modelName)}
                          aria-label={`Dismiss ${pull.modelName}`}
                        >
                          <X className="size-3.5" />
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {isPulling && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  {pull.percent !== null ? (
                    <div
                      className="h-full bg-primary transition-[width] duration-200"
                      style={{ width: `${pull.percent}%` }}
                    />
                  ) : (
                    <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/70" />
                  )}
                </div>
              )}

              {isError && pull.errorMessage && (
                <p className="text-xs text-destructive">{pull.errorMessage}</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

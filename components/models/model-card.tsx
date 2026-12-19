"use client";

import {
  AudioLines,
  Brain,
  Eye,
  MessageSquare,
  MoreHorizontal,
  Star,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useState, type ComponentType } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useRunningModels } from "@/hooks/use-running-models";
import { cn } from "@/lib/utils";
import type { SerializedModel } from "@/types/ollama";
import { DeleteModelDialog } from "./delete-model-dialog";

/** Format BigInt bytes string as human-readable size (e.g. "4.6 GB"). */
function formatBytes(sizeStr: string | null): string {
  if (!sizeStr) return "Unknown size";
  try {
    const bytes = BigInt(sizeStr);
    const gb = Number(bytes) / 1_073_741_824;
    if (gb >= 1) return `${gb.toFixed(1)} GB`;
    const mb = Number(bytes) / 1_048_576;
    return `${mb.toFixed(0)} MB`;
  } catch {
    return "Unknown size";
  }
}

const CAPABILITY_META: Record<
  string,
  { label: string; icon: ComponentType<{ className?: string }>; className: string }
> = {
  vision: {
    label: "Vision",
    icon: Eye,
    className: "border-sky-500/30 bg-sky-500/10 text-sky-400",
  },
  thinking: {
    label: "Thinking",
    icon: Brain,
    className: "border-violet-500/30 bg-violet-500/10 text-violet-400",
  },
  tools: {
    label: "Tools",
    icon: Wrench,
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  audio: {
    label: "Audio",
    icon: AudioLines,
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
};

interface ModelCardProps {
  model: SerializedModel;
  isDefault: boolean;
  onSetDefault: (name: string) => Promise<void>;
  onClearDefault: () => Promise<void>;
  onRefresh: () => void;
}

/**
 * Card for a single installed model. Exposes a three-dot DropdownMenu with
 * "Set as default" and "Delete" actions.
 */
export function ModelCard({
  model,
  isDefault,
  onSetDefault,
  onClearDefault,
  onRefresh,
}: ModelCardProps) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { snapshot } = useRunningModels();
  const isLocal = (model.provider || "ollama") === "ollama";
  const isWarm = isLocal && snapshot.models.some((m) => m.name === model.name);
  const isCloud = !isLocal || model.size === "0" || model.size === null;
  const metaParts = [
    model.parameterSize,
    model.quantizationLevel,
    isCloud ? "Cloud" : formatBytes(model.size),
  ].filter(Boolean);
  const visibleCapabilities = model.capabilities.filter(
    (cap) => cap.toLowerCase() !== "completion"
  );

  return (
    <>
      <div className="group flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-muted/40">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span
            className={cn(
              "mt-1.5 size-2 shrink-0 rounded-full",
              isWarm
                ? "bg-emerald-500"
                : isLocal
                  ? "bg-muted-foreground/30"
                  : "bg-sky-400/80"
            )}
            title={
              isWarm
                ? "Loaded in memory"
                : isLocal
                  ? "On disk"
                  : `Cloud (${model.provider})`
            }
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-sm font-medium" title={model.name}>
                  {model.name}
                </span>
                {model.family ? (
                  <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                    {model.family}
                  </span>
                ) : null}
              </div>
              {!isLocal ? (
                <Badge
                  variant="outline"
                  className="rounded-full border-sky-400/30 px-2 py-0 text-[10px] font-normal uppercase text-sky-400"
                >
                  {model.provider}
                </Badge>
              ) : null}
              {isDefault ? (
                <Badge
                  variant="secondary"
                  className="rounded-full px-2 py-0 text-[10px] font-medium"
                >
                  Default
                </Badge>
              ) : null}
            </div>
            {visibleCapabilities.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                {visibleCapabilities.map((cap) => {
                  const key = cap.toLowerCase();
                  const meta = CAPABILITY_META[key];
                  const Icon = meta?.icon;
                  return (
                    <Badge
                      key={cap}
                      variant="outline"
                      className={cn(
                        "gap-1 rounded-full px-1.5 py-0 text-[10px] font-normal",
                        meta?.className ?? "border-border/70 text-muted-foreground"
                      )}
                    >
                      {Icon ? <Icon className="size-2.5" /> : null}
                      <span>{meta?.label ?? cap}</span>
                    </Badge>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden font-mono text-xs text-muted-foreground tabular-nums md:inline">
            {metaParts.join(" · ")}
          </span>

          <Link
            href="/chat"
            className={cn(
              buttonVariants({ variant: "ghost", size: "xs" }),
              "h-7 gap-1 rounded-full px-2.5 text-xs opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            )}
          >
            <MessageSquare className="size-3" />
            <span>Chat</span>
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Options for ${model.name}`}
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40 rounded-xl p-1">
              <DropdownMenuGroup>
                {!isDefault && (
                  <DropdownMenuItem
                    onClick={() => void onSetDefault(model.name)}
                  >
                    <Star className="size-4" />
                    Set as default
                  </DropdownMenuItem>
                )}
                {isDefault && (
                  <DropdownMenuItem disabled>
                    <Star className="size-4 fill-current" />
                    Default model
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
              {isLocal && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => setDeleteOpen(true)}
                    >
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <DeleteModelDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        model={model}
        isDefault={isDefault}
        onClearDefault={onClearDefault}
        onRefresh={onRefresh}
      />
    </>
  );
}

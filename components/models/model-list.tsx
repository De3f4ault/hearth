"use client";

import { Boxes, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SerializedModel } from "@/types/ollama";
import { ModelCard } from "./model-card";

interface ModelListProps {
  models: SerializedModel[];
  isLoading: boolean;
  defaultModel: string | null;
  onSetDefault: (name: string) => Promise<void>;
  onClearDefault: () => Promise<void>;
  onRefresh: () => void;
  onPullClick: () => void;
}

/**
 * Renders either an empty state (with Pull CTA) or a grid of ModelCards.
 * onRefresh is forwarded so DeleteModelDialog can revalidate the list after
 * a successful deletion.
 */
export function ModelList({
  models,
  defaultModel,
  onSetDefault,
  onClearDefault,
  onRefresh,
  onPullClick,
}: ModelListProps) {
  if (models.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl border border-border bg-card shadow-xs">
          <Boxes className="size-6 text-muted-foreground" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium">No models installed</p>
          <p className="text-xs text-muted-foreground">
            Pull one to get started.
          </p>
        </div>
        <Button size="sm" onClick={onPullClick}>
          <Download className="size-3.5" />
          Pull Model
        </Button>
      </div>
    );
  }

  return (
    <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/70 bg-muted/20">
      {models.map((model) => (
        <ModelCard
          key={model.id}
          model={model}
          isDefault={model.name === defaultModel}
          onSetDefault={onSetDefault}
          onClearDefault={onClearDefault}
          onRefresh={onRefresh}
        />
      ))}
    </div>
  );
}

"use client";

import { Check, ChevronDown, Cloud, HardDrive } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { SerializedModel } from "@/types/ollama";

const PROVIDER_LABELS: Record<string, string> = {
  ollama: "Local Models",
  groq: "Cloud (Groq)",
  nvidia: "Cloud (NVIDIA NIM)",
  openrouter: "Cloud (OpenRouter)",
  google: "Cloud (Google Gemini)",
};

const PROVIDER_ORDER = ["ollama", "groq", "nvidia", "openrouter", "google"];

interface ModelSelectorProps {
  value: string;
  onChange: (modelName: string) => void;
  models: SerializedModel[];
  disabled?: boolean;
}

export function ModelSelector({
  value,
  onChange,
  models,
  disabled = false,
}: ModelSelectorProps) {
  const hasModels = models.length > 0;
  const activeModel = models.find((m) => m.name === value);
  const isCloudSelected =
    activeModel !== undefined && activeModel.provider !== "ollama";
  const label = value || (hasModels ? "Select a model" : "No models available");

  const grouped = PROVIDER_ORDER.map((providerId) => ({
    providerId,
    label: PROVIDER_LABELS[providerId] ?? providerId,
    isLocal: providerId === "ollama",
    items: models.filter((m) => (m.provider || "ollama") === providerId),
  })).filter((g) => g.items.length > 0);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 max-w-56 justify-between gap-1.5 rounded-full border border-border/60 bg-transparent px-3 text-xs font-normal hover:bg-accent"
          />
        }
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {isCloudSelected ? (
            <Cloud className="size-3.5 shrink-0 text-sky-400" />
          ) : (
            <HardDrive className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate">{label}</span>
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        side="top"
        className="max-h-96 w-[560px] max-w-[92vw] overflow-y-auto rounded-2xl p-3"
      >
        {!hasModels ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            No models found. Pull a model or configure a cloud key on the Models
            page.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {grouped.map((group) => (
              <DropdownMenuGroup
                key={group.providerId}
                className="min-w-0 rounded-xl border border-border/50 bg-muted/20 p-1.5"
              >
                <DropdownMenuLabel className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-muted-foreground">
                  {group.isLocal ? (
                    <HardDrive className="size-3 shrink-0" />
                  ) : (
                    <Cloud className="size-3 shrink-0 text-sky-400" />
                  )}
                  <span className="truncate">{group.label}</span>
                </DropdownMenuLabel>
                <div className="max-h-56 space-y-0.5 overflow-y-auto">
                  {group.items.map((model) => {
                    const isSelected = model.name === value;
                    return (
                      <DropdownMenuItem
                        key={`${model.provider}:${model.name}`}
                        onClick={() => onChange(model.name)}
                        className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">
                            {model.name}
                          </p>
                          {model.parameterSize || model.quantizationLevel ? (
                            <p className="truncate text-[10px] text-muted-foreground">
                              {[model.parameterSize, model.quantizationLevel]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          ) : null}
                        </div>
                        {isSelected && (
                          <Check className="size-3.5 shrink-0 text-primary" />
                        )}
                      </DropdownMenuItem>
                    );
                  })}
                </div>
              </DropdownMenuGroup>
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

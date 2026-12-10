"use client";

import { useState } from "react";
import {
  Check,
  ChevronDown,
  Cloud,
  HardDrive,
  Search,
} from "lucide-react";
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

const CAPABILITY_LABELS: Record<string, string> = {
  vision: "Vision",
  thinking: "Thinking",
  tools: "Tools",
  embedding: "Embeddings",
};

type ModelFilter = "all" | "local" | "cloud";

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
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ModelFilter>("all");
  const localCount = models.filter(
    (model) => (model.provider || "ollama") === "ollama"
  ).length;
  const cloudCount = models.length - localCount;

  const grouped = PROVIDER_ORDER.map((providerId) => ({
    providerId,
    label: PROVIDER_LABELS[providerId] ?? providerId,
    isLocal: providerId === "ollama",
    items: models.filter((m) => (m.provider || "ollama") === providerId),
  })).filter((g) => g.items.length > 0);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredGroups = grouped
    .map((group) => ({
      ...group,
      items: group.items.filter((model) => {
        if (filter === "local" && !group.isLocal) return false;
        if (filter === "cloud" && group.isLocal) return false;

        const searchableText = [
          model.name,
          model.provider,
          model.family,
          model.parameterSize,
          model.quantizationLevel,
          ...model.capabilities,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return searchableText.includes(normalizedQuery);
      }),
    }))
    .filter((group) => group.items.length > 0);
  const visibleModelCount = filteredGroups.reduce(
    (total, group) => total + group.items.length,
    0
  );
  const filters: { id: ModelFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: models.length },
    { id: "local", label: "Local", count: localCount },
    { id: "cloud", label: "Cloud", count: cloudCount },
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Select model. Current model: ${label}`}
            title={label}
            className="h-7 max-w-[min(17rem,45vw)] justify-between gap-2 rounded-full border border-border/60 bg-muted/35 px-2.5 text-[11px] font-medium text-foreground/80 transition-colors hover:border-border hover:bg-muted/70 hover:text-foreground"
          />
        }
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {isCloudSelected ? (
            <Cloud className="size-3 shrink-0 text-sky-400" />
          ) : (
            <HardDrive className="size-3 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate">{label}</span>
        </span>
        <ChevronDown className="size-3 shrink-0 text-muted-foreground/80" />
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        side="top"
        sideOffset={8}
        className="w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-border/70 bg-popover p-1.5 shadow-xl"
      >
        <div className="px-2.5 pb-2 pt-2">
          <div className="mb-2 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold">Choose a model</p>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                Switch the model for this conversation
              </p>
            </div>
            {hasModels ? (
              <span className="shrink-0 rounded-full bg-muted px-2 py-1 text-[10px] text-muted-foreground">
                {visibleModelCount}{" "}
                {visibleModelCount === 1 ? "model" : "models"}
              </span>
            ) : null}
          </div>
          {hasModels ? (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus
                aria-label="Search models"
                placeholder="Search models or capabilities..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Escape") event.stopPropagation();
                }}
                className="h-9 w-full rounded-lg border border-border/60 bg-background/70 pl-8 pr-3 text-xs outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-ring focus:ring-2 focus:ring-ring/20"
              />
            </div>
          ) : null}
          {hasModels ? (
            <div className="mt-2 flex gap-1 rounded-lg bg-muted/50 p-1">
              {filters.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={filter === option.id}
                  disabled={option.count === 0 && option.id !== "all"}
                  onClick={() => setFilter(option.id)}
                  className={`flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-[10px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    filter === option.id
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>{option.label}</span>
                  <span className="tabular-nums opacity-70">
                    {option.count}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {!hasModels ? (
          <div className="px-2.5 pb-3 text-xs text-muted-foreground">
            No models found. Pull a model or configure a cloud key on the Models
            page.
          </div>
        ) : filteredGroups.length > 0 ? (
          <div className="max-h-72 space-y-2 overflow-y-auto border-t border-border/50 px-1 pb-1 pt-2">
            {filteredGroups.map((group) => (
              <DropdownMenuGroup key={group.providerId}>
                <DropdownMenuLabel className="flex items-center justify-between gap-2 px-2 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {group.isLocal ? (
                      <HardDrive className="size-3 shrink-0" />
                    ) : (
                      <Cloud className="size-3 shrink-0 text-sky-400" />
                    )}
                    <span className="truncate">{group.label}</span>
                  </span>
                  <span className="text-[10px] font-normal normal-case tracking-normal">
                    {group.items.length}
                  </span>
                </DropdownMenuLabel>
                <div className="space-y-0.5">
                  {group.items.map((model) => {
                    const isSelected = model.name === value;
                    const details = [
                      model.parameterSize,
                      model.quantizationLevel,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    const capabilities = model.capabilities
                      .map((capability) => CAPABILITY_LABELS[capability])
                      .filter(Boolean);

                    return (
                      <DropdownMenuItem
                        key={`${model.provider}:${model.name}`}
                        onClick={() => {
                          onChange(model.name);
                          setQuery("");
                        }}
                        className={`flex min-h-11 items-center justify-between gap-3 rounded-lg px-2.5 py-2 ${
                          isSelected ? "bg-muted/70" : ""
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">
                            {model.name}
                          </p>
                          {details || capabilities.length > 0 ? (
                            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5">
                              {details ? (
                                <span className="truncate text-[10px] text-muted-foreground">
                                  {details}
                                </span>
                              ) : null}
                              {capabilities.map((capability) => (
                                <span
                                  key={capability}
                                  className="rounded-full bg-background/80 px-1.5 py-0.5 text-[9px] leading-none text-muted-foreground"
                                >
                                  {capability}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                        {isSelected ? (
                          <Check className="size-3.5 shrink-0 text-primary" />
                        ) : null}
                      </DropdownMenuItem>
                    );
                  })}
                </div>
              </DropdownMenuGroup>
            ))}
          </div>
        ) : (
          <div className="border-t border-border/50 px-3 py-6 text-center">
            <p className="text-xs font-medium">
              {normalizedQuery
                ? "No matching models"
                : filter === "cloud"
                  ? "No cloud models available"
                  : "No matching models"}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground">
              {normalizedQuery
                ? "Try a different model name or capability."
                : "Try another filter."}
            </p>
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

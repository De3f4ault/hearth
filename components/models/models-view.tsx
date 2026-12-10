"use client";

import {
  AlertCircle,
  Cloud,
  ExternalLink,
  RefreshCw,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useModels } from "@/hooks/use-models";
import { useProviderUsage } from "@/hooks/use-provider-usage";
import { useSettings } from "@/hooks/use-settings";
import { cn } from "@/lib/utils";
import type { SerializedModel } from "@/types/ollama";
import { ActiveDownloadsPanel } from "./active-downloads-panel";
import { ModelList } from "./model-list";
import { PullModelDialog } from "./pull-model-dialog";
import { RunningModelsPanel } from "./running-models-panel";

export interface ProviderStatusItem {
  id: string;
  name: string;
  isLocal: boolean;
  configured: boolean;
}

const PROVIDER_ENV_VARS: Record<string, string> = {
  groq: "GROQ_API_KEY",
  nvidia: "NVIDIA_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
};

const PROVIDER_DASHBOARDS: Record<string, string> = {
  nvidia: "https://build.nvidia.com",
  google: "https://aistudio.google.com",
};

interface ModelsViewProps {
  initialModels: SerializedModel[];
  initialDefaultModel: string | null;
  providerStatuses?: ProviderStatusItem[];
  embedded?: boolean;
}

/**
 * Client shell for /models. Owns the useModels SWR, the shared useSettings SWR,
 * and all dialog state. Passes derived data down to pure presentational
 * children.
 */
export function ModelsView({
  initialModels,
  initialDefaultModel,
  providerStatuses,
  embedded = false,
}: ModelsViewProps) {
  const [pullOpen, setPullOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"all" | "local" | "cloud">("all");
  const [refreshingOpenRouter, setRefreshingOpenRouter] = useState(false);
  const { models, error, isValidating, refreshModels } =
    useModels(initialModels);
  const { providers, usage, refreshUsage } = useProviderUsage();
  const { settings, updateSettings } = useSettings();

  async function handleRefreshOpenRouterUsage() {
    if (refreshingOpenRouter) return;
    setRefreshingOpenRouter(true);
    try {
      const res = await fetch("/api/usage/openrouter");
      if (!res.ok) {
        toast.error("Failed to fetch OpenRouter usage");
        return;
      }
      await refreshUsage();
      toast.success("OpenRouter usage updated");
    } catch {
      toast.error("Failed to fetch OpenRouter usage");
    } finally {
      setRefreshingOpenRouter(false);
    }
  }
  const defaultModel = settings.defaultModel ?? initialDefaultModel;

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      const isCloud = (m.provider || "ollama") !== "ollama";
      if (scope === "local" && isCloud) return false;
      if (scope === "cloud" && !isCloud) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        (m.family?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [models, query, scope]);

  const cloudProviders = (providerStatuses ?? providers).filter(
    (provider) => !provider.isLocal
  );

  /** Optimistically update defaultModel in the SWR cache, then PATCH. */
  async function handleSetDefault(name: string) {
    const res = await updateSettings({ defaultModel: name });
    if (res.ok) {
      toast.success(`${name} is now the default model`);
    } else {
      toast.error("Failed to set default model");
    }
  }

  /** After deleting the current default, clear defaultModel in settings. */
  async function handleClearDefault() {
    await updateSettings({ defaultModel: null });
  }

  const showOfflineBanner = !!error && models.length > 0;

  return (
    <div
      className={
        embedded
          ? "min-h-full"
          : "flex h-full flex-col overflow-y-auto"
      }
    >
      <div
        className={`mx-auto w-full max-w-4xl ${
          embedded ? "px-0 py-0" : "px-6 py-6"
        }`}
      >
        {/* Header */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold">Models</h1>
            <p className="text-xs text-muted-foreground">
              Manage your locally installed Ollama models
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refreshModels()}
              disabled={isValidating}
              aria-label="Refresh model list"
              className="rounded-full"
            >
              <RefreshCw
                className={`size-3.5 ${isValidating ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>
            <PullModelDialog
              models={models}
              onDone={refreshModels}
              open={pullOpen}
              onOpenChange={setPullOpen}
            />
          </div>
        </div>

        {/* Offline / sync-error banner */}
        {showOfflineBanner && (
          <div
            role="alert"
            className="mb-5 flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-xs text-destructive"
          >
            <AlertCircle className="size-3.5 shrink-0" />
            Unable to sync with Ollama ({error}). Showing cached models.
          </div>
        )}

        <ActiveDownloadsPanel />
        <RunningModelsPanel />

        {cloudProviders.length > 0 && (
          <div className="mb-5 rounded-2xl border border-border/70 bg-muted/20 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Cloud className="size-3.5 text-sky-400" />
                <span>Cloud Providers</span>
              </div>
              <Link
                href="/settings"
                className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                Configure keys in .env / Settings
              </Link>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {cloudProviders.map((provider) => {
                const row = usage.find((u) => u.provider === provider.id);
                const dashboardUrl = PROVIDER_DASHBOARDS[provider.id];

                return (
                  <div
                    key={provider.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-border/60 bg-background/40 px-3.5 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium">
                          {provider.name}
                        </p>
                        <p className="truncate font-mono text-[10px] text-muted-foreground">
                          {PROVIDER_ENV_VARS[provider.id] ?? provider.id}
                        </p>
                      </div>
                      <Badge
                        variant="secondary"
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0 text-[10px]",
                          provider.configured
                            ? "bg-emerald-500/15 text-emerald-500"
                            : "text-muted-foreground"
                        )}
                      >
                        {provider.configured ? "Configured" : "Not set"}
                      </Badge>
                    </div>

                    {!provider.configured ? (
                      <p className="text-[11px] text-muted-foreground">
                        Add API key in{" "}
                        <code className="font-mono">.env</code> to enable
                      </p>
                    ) : provider.id === "openrouter" ? (
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-muted-foreground">
                          {row?.limitRemaining != null
                            ? `$${row.limitRemaining.toFixed(2)} remaining${
                                row.usageDaily != null
                                  ? ` · $${row.usageDaily.toFixed(4)} today`
                                  : ""
                              }`
                            : "Click refresh for live balance"}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={refreshingOpenRouter}
                          onClick={() => void handleRefreshOpenRouterUsage()}
                          className="h-6 gap-1 rounded-full px-2 text-[10px]"
                        >
                          <RefreshCw
                            className={cn(
                              "size-2.5",
                              refreshingOpenRouter && "animate-spin"
                            )}
                          />
                          Refresh
                        </Button>
                      </div>
                    ) : provider.id === "groq" ? (
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {row?.remainingRequests != null
                          ? `~${row.remainingRequests} requests remaining${
                              row.remainingTokens != null
                                ? ` · ~${row.remainingTokens} tok`
                                : ""
                            }`
                          : "Send a Groq message to capture quota"}
                      </p>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span>Usage not tracked — check</span>
                        {dashboardUrl ? (
                          <a
                            href={dashboardUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-foreground underline underline-offset-2 hover:text-primary"
                          >
                            <span>Dashboard</span>
                            <ExternalLink className="size-2.5" />
                          </a>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {models.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter models…"
                className="h-8 rounded-full border-border/70 bg-muted/30 pl-8 text-xs"
                aria-label="Filter models"
              />
            </div>
            <div className="flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 p-0.5">
              {(["all", "local", "cloud"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setScope(tab)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs capitalize transition-colors",
                    scope === tab
                      ? "bg-background font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
        )}

        <ModelList
          models={filteredModels}
          isLoading={false}
          defaultModel={defaultModel ?? null}
          onSetDefault={handleSetDefault}
          onClearDefault={handleClearDefault}
          onRefresh={refreshModels}
          onPullClick={() => setPullOpen(true)}
        />
      </div>
    </div>
  );
}

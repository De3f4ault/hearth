"use client";

import { useRef, useState } from "react";
import {
  Check,
  Loader2,
  Menu,
  Monitor,
  Moon,
  PanelLeftOpen,
  Pencil,
  RefreshCw,
  Shield,
  Sparkles,
  SquarePen,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { useActiveGenerations } from "@/components/providers/active-generations-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useConversations } from "@/hooks/use-conversations";
import { useMounted } from "@/hooks/use-mounted";
import { useOllamaHealth } from "@/hooks/use-ollama-health";
import { useSettings } from "@/hooks/use-settings";
import { useWorkspaces } from "@/hooks/use-workspaces";
import type { ApiResponse } from "@/types/api";
import type { SerializedConversation } from "@/types/chat";

interface TopbarProps {
  sidebarCollapsed: boolean;
  onToggleDesktopSidebar: () => void;
  onOpenMobileSidebar: () => void;
  authEnabled?: boolean;
  title?: string;
}

export function Topbar({
  sidebarCollapsed,
  onToggleDesktopSidebar,
  onOpenMobileSidebar,
  authEnabled = false,
  title,
}: TopbarProps) {
  const mounted = useMounted();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { conversations, mutateConversations } = useConversations();
  const { workspaces } = useWorkspaces();
  const { requestAiRename, isAiRenamingConversation } = useActiveGenerations();
  const { health, isReachable, isChecking, recheck } = useOllamaHealth();
  const { theme, setTheme } = useTheme();
  const { settings, updateSettings } = useSettings();
  const activeTheme = settings.theme ?? theme ?? "system";
  const activeChatId = pathname.startsWith("/chat/")
    ? pathname.slice("/chat/".length)
    : null;
  const activeConversation = activeChatId
    ? conversations.find((conversation) => conversation.id === activeChatId)
    : undefined;
  const resolvedTitle =
    title ??
    (activeChatId
      ? conversations.find((c) => c.id === activeChatId)?.title
      : undefined);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const cancelledRef = useRef(false);
  const isAiRenaming = activeChatId
    ? isAiRenamingConversation(activeChatId)
    : false;

  async function commitTitleRename(nextTitle: string) {
    const trimmed = nextTitle.trim();
    setIsEditingTitle(false);
    if (!activeChatId || !trimmed || trimmed === resolvedTitle) return;

    await mutateConversations(
      (prev) =>
        prev?.map((c) =>
          c.id === activeChatId
            ? { ...c, title: trimmed, titleSource: "USER" }
            : c
        ),
      { revalidate: false }
    );
    const res = await fetch(`/api/conversations/${activeChatId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: trimmed, titleSource: "USER" }),
    }).catch(() => null);
    if (!res?.ok) {
      await mutateConversations();
      toast.error("Failed to rename conversation");
    }
  }

  async function cycleTheme() {
    const prev = activeTheme;
    const next =
      prev === "system" ? "dark" : prev === "dark" ? "light" : "system";
    setTheme(next);
    const res = await updateSettings({ theme: next });
    if (!res.ok) {
      setTheme(prev);
      toast.error(res.error);
    }
  }

  async function moveConversation(workspaceId: string | null) {
    if (!activeChatId || activeConversation?.workspaceId === workspaceId) return;

    await mutateConversations(
      (prev) =>
        prev?.map((conversation) =>
          conversation.id === activeChatId
            ? { ...conversation, workspaceId }
            : conversation
        ),
      { revalidate: false }
    );

    try {
      const res = await fetch(`/api/conversations/${activeChatId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId }),
      });
      const body = (await res.json()) as ApiResponse<{
        conversation: SerializedConversation;
      }>;
      if (!res.ok || !body.ok) {
        throw new Error(
          !body.ok ? body.error.message : `HTTP ${res.status}`
        );
      }

      const params = new URLSearchParams(searchParams.toString());
      if (workspaceId) {
        params.set("workspace", workspaceId);
      } else {
        params.delete("workspace");
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
      toast.success(
        workspaceId
          ? "Conversation moved to workspace."
          : "Conversation moved to All chats."
      );
    } catch (error) {
      await mutateConversations();
      toast.error(
        error instanceof Error ? error.message : "Failed to move conversation."
      );
    }
  }

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onOpenMobileSidebar}
          className="md:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="size-4" />
        </Button>

        {sidebarCollapsed ? (
          <div className="hidden items-center gap-0.5 rounded-full border border-border/70 bg-muted/50 px-1.5 py-0.5 md:inline-flex">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onToggleDesktopSidebar}
              className="size-7 rounded-full"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="size-3.5" />
            </Button>
            <Link
              href="/chat"
              className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              aria-label="New chat"
              title="New chat"
            >
              <SquarePen className="size-3.5" />
            </Link>
          </div>
        ) : null}

        {resolvedTitle && activeChatId ? (
          isEditingTitle ? (
            <Input
              autoFocus
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void commitTitleRename(draftTitle);
                else if (e.key === "Escape") {
                  cancelledRef.current = true;
                  setIsEditingTitle(false);
                }
              }}
              onBlur={() => {
                if (!cancelledRef.current) void commitTitleRename(draftTitle);
              }}
              className="h-7 w-56 rounded-full px-3 text-xs"
              aria-label="Rename conversation"
            />
          ) : mounted ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                title="Click to rename"
                className={
                  sidebarCollapsed
                    ? "hidden max-w-56 truncate rounded-full border border-border/70 bg-muted/50 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted focus:outline-none sm:inline-block"
                    : "hidden max-w-72 truncate rounded-md px-2 py-1 text-sm font-medium text-foreground transition-colors hover:bg-muted/60 focus:outline-none sm:inline-block"
                }
              >
                {resolvedTitle}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-44 rounded-xl p-1">
                <DropdownMenuItem
                  onClick={() => {
                    setDraftTitle(resolvedTitle);
                    cancelledRef.current = false;
                    setIsEditingTitle(true);
                  }}
                >
                  <Pencil className="size-4" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => requestAiRename(activeChatId, resolvedTitle)}
                >
                  {isAiRenaming ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Sparkles className="size-4" />
                  )}
                  Rename with AI
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Move to workspace</DropdownMenuLabel>
                <DropdownMenuItem
                  onClick={() => void moveConversation(null)}
                  disabled={!activeConversation?.workspaceId}
                >
                  All chats
                  {!activeConversation?.workspaceId ? (
                    <Check className="ml-auto size-3.5" />
                  ) : null}
                </DropdownMenuItem>
                {workspaces.map((workspace) => (
                  <DropdownMenuItem
                    key={workspace.id}
                    onClick={() => void moveConversation(workspace.id)}
                    disabled={activeConversation?.workspaceId === workspace.id}
                  >
                    {workspace.name}
                    {activeConversation?.workspaceId === workspace.id ? (
                      <Check className="ml-auto size-3.5" />
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span
              className={
                sidebarCollapsed
                  ? "hidden max-w-56 truncate rounded-full border border-border/70 bg-muted/50 px-3 py-1 text-xs font-medium text-foreground sm:inline-block"
                  : "hidden max-w-72 truncate rounded-md px-2 py-1 text-sm font-medium text-foreground sm:inline-block"
              }
            >
              {resolvedTitle}
            </span>
          )
        ) : resolvedTitle ? (
          <span className="hidden max-w-72 truncate text-sm font-medium text-foreground sm:inline-block">
            {resolvedTitle}
          </span>
        ) : null}
      </div>

      <div className="flex items-center gap-2">
        {mounted ? (
          <>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => void recheck()}
                    className="inline-flex items-center focus:outline-none"
                    aria-label="Ollama status"
                  />
                }
              >
                {isChecking && !health ? (
                  <Badge variant="outline" className="gap-1.5 text-xs font-normal">
                    <RefreshCw className="size-3 animate-spin" />
                    <span className="hidden sm:inline">Checking Ollama…</span>
                  </Badge>
                ) : isReachable ? (
                  <Badge
                    variant="outline"
                    className="gap-1.5 border-emerald-500/30 bg-emerald-500/10 text-xs font-normal text-emerald-700 dark:text-emerald-400"
                  >
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    <span className="sm:hidden">Online</span>
                    <span className="hidden sm:inline">
                      Ollama {health?.version ? `v${health.version}` : "Online"}
                    </span>
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="gap-1.5 border-destructive/40 bg-destructive/10 text-xs font-normal text-destructive"
                  >
                    <span className="size-1.5 rounded-full bg-destructive" />
                    <span className="sm:hidden">Offline</span>
                    <span className="hidden sm:inline">Ollama Offline</span>
                  </Badge>
                )}
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {isReachable
                  ? `Connected to ${health?.baseUrl || "Ollama"} (${health?.latencyMs ?? 0}ms). Click to recheck.`
                  : `${health?.error ?? "Ollama is unreachable."} Click to retry.`}
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void cycleTheme()}
                    aria-label="Cycle color theme"
                  />
                }
              >
                {activeTheme === "dark" ? (
                  <Moon className="size-4" />
                ) : activeTheme === "light" ? (
                  <Sun className="size-4" />
                ) : (
                  <Monitor className="size-4" />
                )}
              </TooltipTrigger>
              <TooltipContent side="bottom">
                Theme: {activeTheme} (click to cycle)
              </TooltipContent>
            </Tooltip>

            {authEnabled ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Link
                      href="/setup"
                      className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                      aria-label="Security & Sessions"
                    />
                  }
                >
                  <Shield className="size-4" />
                </TooltipTrigger>
                <TooltipContent side="bottom">Security &amp; Sessions</TooltipContent>
              </Tooltip>
            ) : null}
          </>
        ) : (
          <>
            <div
              className="inline-flex items-center"
              aria-hidden="true"
            >
              <Badge variant="outline" className="gap-1.5 text-xs font-normal">
                <RefreshCw className="size-3" />
                <span className="hidden sm:inline">Checking Ollama…</span>
              </Badge>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled
              aria-label="Cycle color theme"
            >
              <Monitor className="size-4" />
            </Button>
            {authEnabled ? (
              <Link
                href="/setup"
                className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground"
                aria-label="Security & Sessions"
              >
                <Shield className="size-4" />
              </Link>
            ) : null}
          </>
        )}
      </div>
    </header>
  );
}

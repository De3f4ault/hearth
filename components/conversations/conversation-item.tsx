"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import {
  ArrowUpRight,
  Copy,
  Eye,
  Loader2,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useActiveGenerations } from "@/components/providers/active-generations-provider";
import { useConversations } from "@/hooks/use-conversations";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import type { ApiResponse } from "@/types/api";
import type {
  ConversationPreviewMap,
  ConversationPreviewPoint,
  SerializedConversation,
  SerializedMessage,
} from "@/types/chat";
import { HighlightedSnippet } from "./highlighted-snippet";
import { fetchApiData } from "@/lib/api-client";

async function fetchConversationPreview(
  url: string
): Promise<ConversationPreviewMap> {
  return fetchApiData<ConversationPreviewMap>(
    url,
    "Failed to load conversation preview"
  );
}

function getPreviewPointTitle(point: ConversationPreviewPoint): string {
  if (point.kind === "anchor") return "Start";
  if (point.kind === "follow_up") return "Follow-up";
  if (point.conceptName) {
    return point.conceptName
      .split("-")
      .filter(Boolean)
      .map((word) => word[0].toUpperCase() + word.slice(1))
      .join(" ");
  }

  switch (point.relation) {
    case "prerequisite_dive":
      return "Deeper dive";
    case "sibling_topic":
      return "Related topic";
    case "return_to_main":
      return "Back to main";
    default:
      return "Topic shift";
  }
}

interface ConversationPreviewContentProps {
  conversation: SerializedConversation;
  previewMap?: ConversationPreviewMap;
  previewError?: Error;
  isPreviewLoading: boolean;
  isStreaming: boolean;
  onSelectPoint?: (messageId: string) => void;
  onOpenConversation?: () => void;
}

function ConversationPreviewContent({
  conversation,
  previewMap,
  previewError,
  isPreviewLoading,
  isStreaming,
  onSelectPoint,
  onOpenConversation,
}: ConversationPreviewContentProps) {
  return (
    <>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-semibold">
          {conversation.title}
        </p>
        {onOpenConversation ? (
          <button
            type="button"
            onClick={onOpenConversation}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent active:scale-95"
          >
            <span>Open chat</span>
            <ArrowUpRight className="size-3" />
          </button>
        ) : null}
      </div>
      <div className="flex min-w-0 items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="truncate">{conversation.model}</span>
        <span className="shrink-0">
          {conversation.messageCount.toLocaleString("en-US")} messages
        </span>
      </div>
      <div className="border-t border-border pt-2">
        {isPreviewLoading ? (
          <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" />
            Loading conversation map…
          </div>
        ) : previewError ? (
          <p className="py-1 text-xs text-muted-foreground">
            Conversation preview unavailable.
          </p>
        ) : previewMap?.points.length ? (
          <div className="space-y-1.5">
            {previewMap.points.map((point) => (
              <button
                type="button"
                key={point.messageId}
                onClick={() => onSelectPoint?.(point.messageId)}
                className="group/point -mx-1.5 block w-[calc(100%+0.75rem)] min-w-0 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <p className="truncate text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                    {getPreviewPointTitle(point)}
                  </p>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[9px] text-muted-foreground">
                    <span>
                      Turn {point.turnIndex}/{previewMap.totalUserTurns}
                    </span>
                    <ArrowUpRight className="size-2.5 opacity-0 transition-opacity group-hover/point:opacity-100" />
                  </span>
                </div>
                <div className="mt-0.5 flex min-w-0 items-start gap-1">
                  {point.hasPastedContent ? (
                    <span
                      aria-label="Includes pasted content"
                      className="mt-0.5 shrink-0 text-muted-foreground"
                      role="img"
                    >
                      <Paperclip aria-hidden="true" className="size-3" />
                    </span>
                  ) : null}
                  <p className="line-clamp-3 min-w-0 whitespace-pre-wrap break-words text-xs leading-4 text-foreground/90">
                    {point.prompt}
                  </p>
                </div>
                {point.summary ? (
                  <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-[10px] leading-4 text-muted-foreground">
                    {point.summary}
                  </p>
                ) : null}
              </button>
            ))}
          </div>
        ) : (
          <p className="py-1 text-xs text-muted-foreground">
            No message preview available.
          </p>
        )}
      </div>
      {isStreaming || conversation.isPinned ? (
        <div className="flex gap-2 border-t border-border pt-2 text-[11px] text-muted-foreground">
          {isStreaming ? <span>Generating</span> : null}
          {conversation.isPinned ? <span>Pinned</span> : null}
        </div>
      ) : null}
    </>
  );
}

interface ConversationItemProps {
  conversation: SerializedConversation;
  isActive: boolean;
  searchSnippet?: string;
  onNavigate?: () => void;
  workspaceFilterId?: string | null;
}

/**
 * A single sidebar conversation row.
 *
 * Features:
 * - Right-click or keyboard context menu with conversation actions.
 * - Inline rename: click menu → Rename → Input auto-focused; Enter/blur saves,
 *   Esc cancels. Optimistic mutate + rollback on error.
 * - AlertDialog for delete with spinner and inline error (close-on-success).
 * - Delete item disabled with tooltip when conversation is streaming.
 * - On delete of the active conversation: router.replace("/chat") immediately.
 */
export function ConversationItem({
  conversation,
  isActive,
  searchSnippet,
  onNavigate,
  workspaceFilterId,
}: ConversationItemProps) {
  const router = useRouter();
  const { mutateConversations } = useConversations();
  const { requestAiRename, isAiRenamingConversation } = useActiveGenerations();
  const titleViewportRef = useRef<HTMLSpanElement>(null);
  const titleTextRef = useRef<HTMLSpanElement>(null);
  const [titleOverflow, setTitleOverflow] = useState(0);

  // ---- rename state ----
  const [isEditing, setIsEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(conversation.title);
  const isAiRenaming = isAiRenamingConversation(conversation.id);
  // Track whether Esc was pressed so onBlur doesn't save after a cancel.
  const cancelledRef = useRef(false);

  // ---- menu & prefetch state ----
  const [menuOpen, setMenuOpen] = useState(false);
  const [shouldPrefetch, setShouldPrefetch] = useState(false);
  const [previewRequested, setPreviewRequested] = useState(false);
  const [previewPopoverOpen, setPreviewPopoverOpen] = useState(false);
  const [previewDialogOpen, setPreviewDialogOpen] = useState(false);
  const hoverOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearPreviewTimers() {
    if (hoverOpenTimerRef.current) {
      clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }

  useEffect(() => clearPreviewTimers, []);

  function schedulePreviewOpen() {
    if (
      typeof window !== "undefined" &&
      (window.innerWidth < 768 ||
        !window.matchMedia("(hover: hover)").matches)
    ) {
      return;
    }
    clearPreviewTimers();
    hoverOpenTimerRef.current = setTimeout(() => {
      setPreviewRequested(true);
      setPreviewPopoverOpen(true);
    }, 320);
  }

  function schedulePreviewClose() {
    clearPreviewTimers();
    hoverCloseTimerRef.current = setTimeout(() => {
      setPreviewPopoverOpen(false);
    }, 180);
  }

  function openConversation(messageId?: string) {
    clearPreviewTimers();
    setPreviewPopoverOpen(false);
    setPreviewDialogOpen(false);
    onNavigate?.();
    const targetHref = messageId
      ? `${conversationHref}${conversationHref.includes("?") ? "&" : "?"}messageId=${encodeURIComponent(messageId)}`
      : conversationHref;
    router.push(targetHref);
  }
  const previewKey = previewRequested
    ? `/api/conversations/${conversation.id}/preview-map?updatedAt=${encodeURIComponent(conversation.lastMessageAt)}`
    : null;
  const {
    data: previewMap,
    error: previewError,
    isLoading: isPreviewLoading,
  } = useSWR(previewKey, fetchConversationPreview, {
    dedupingInterval: 60_000,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });

  // ---- rename handlers ----
  function startEditing() {
    setDraftTitle(conversation.title);
    cancelledRef.current = false;
    setIsEditing(true);
  }

  async function commitRename(nextTitle: string) {
    const trimmed = nextTitle.trim();
    if (!trimmed || trimmed === conversation.title) {
      setIsEditing(false);
      return;
    }

    const previousTitle = conversation.title;
    const previousSource = conversation.titleSource;

    // Optimistic update.
    await mutateConversations(
      (prev) =>
        prev?.map((c) =>
          c.id === conversation.id
            ? { ...c, title: trimmed, titleSource: "USER" }
            : c
        ),
      { revalidate: false }
    );
    setIsEditing(false);

    try {
      const res = await fetch(`/api/conversations/${conversation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed, titleSource: "USER" }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch {
      // Rollback only this conversation functionally so concurrent edits/deletes aren't clobbered.
      await mutateConversations(
        (prev) =>
          prev?.map((c) =>
            c.id === conversation.id
              ? { ...c, title: previousTitle, titleSource: previousSource }
              : c
          ),
        { revalidate: true }
      );
      toast.error("Failed to rename conversation");
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      void commitRename(draftTitle);
    } else if (e.key === "Escape") {
      cancelledRef.current = true;
      setIsEditing(false);
    }
  }

  function handleBlur() {
    if (cancelledRef.current) return;
    void commitRename(draftTitle);
  }

  function handleAiRename() {
    setMenuOpen(false);
    requestAiRename(conversation.id, conversation.title);
  }

  async function handleTogglePin() {
    setMenuOpen(false);
    const nextPinned = !conversation.isPinned;

    await mutateConversations(
      (prev) => {
        if (!prev) return prev;
        const updated = prev.map((c) =>
          c.id === conversation.id ? { ...c, isPinned: nextPinned } : c
        );
        return updated.sort((a, b) => {
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          return (
            new Date(b.lastMessageAt).getTime() -
            new Date(a.lastMessageAt).getTime()
          );
        });
      },
      { revalidate: false }
    );

    try {
      const res = await fetch(`/api/conversations/${conversation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPinned: nextPinned }),
      });
      if (!res.ok) {
        await mutateConversations();
        toast.error("Failed to update pin status");
      }
    } catch {
      await mutateConversations();
      toast.error("Failed to update pin status");
    }
  }

  async function handleCopyAsMarkdown() {
    setMenuOpen(false);
    try {
      const res = await fetch(`/api/conversations/${conversation.id}`, {
        cache: "no-store",
      });
      const body = (await res.json()) as ApiResponse<{
        conversation: SerializedConversation;
        messages: SerializedMessage[];
      }>;
      if (!res.ok || !body.ok) {
        toast.error("Failed to load conversation for export");
        return;
      }

      const title = body.data.conversation.title || "Untitled Conversation";
      const sections = body.data.messages
        .filter((m) => m.role === "USER" || m.role === "ASSISTANT")
        .map((m) => {
          const heading = m.role === "USER" ? "## User" : "## Assistant";
          return `${heading}\n${m.content}`;
        });

      const markdown = `# ${title}\n\n${sections.join("\n\n")}`;
      await navigator.clipboard.writeText(markdown);
      toast.success("Copied conversation as Markdown");
    } catch {
      toast.error("Failed to copy conversation");
    }
  }

  // ---- undoable delete handler ----
  async function handleDelete() {
    setMenuOpen(false);
    const deletedItem = conversation;
    let settled = false;

    const restoreItem = async () => {
      await mutateConversations(
        (prev) =>
          prev?.some((c) => c.id === deletedItem.id)
            ? prev
            : [deletedItem, ...(prev ?? [])],
        { revalidate: false }
      );
    };

    const commitDelete = async () => {
      if (settled) return;
      settled = true;
      try {
        const res = await fetch(`/api/conversations/${deletedItem.id}`, {
          method: "DELETE",
        });
        if (!res.ok && res.status !== 404) {
          await restoreItem();
          toast.error("Delete failed — conversation restored");
          return;
        }
        await mutateConversations();
      } catch {
        await restoreItem();
        toast.error("Delete failed — conversation restored");
      }
    };

    // Optimistic: remove from list immediately.
    await mutateConversations(
      (prev) => prev?.filter((c) => c.id !== deletedItem.id),
      { revalidate: false }
    );

    if (isActive) {
      router.replace("/chat");
    }

    const timer = setTimeout(() => {
      void commitDelete();
    }, 10_000);

    toast(`Deleted "${deletedItem.title}"`, {
      duration: 10_000,
      action: {
        label: "Undo",
        onClick: () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          void restoreItem();
        },
      },
    });
  }

  function handleContextMenuShortcut(
    event: React.KeyboardEvent<HTMLAnchorElement>
  ) {
    if (
      event.key !== "ContextMenu" &&
      !(event.shiftKey && event.key === "F10")
    ) {
      return;
    }

    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + Math.min(20, rect.width / 2),
        clientY: rect.top + rect.height / 2,
      })
    );
  }

  const isStreaming = conversation.hasStreamingMessage;
  const conversationHref = workspaceFilterId
    ? `/chat/${conversation.id}?workspace=${encodeURIComponent(workspaceFilterId)}`
    : `/chat/${conversation.id}`;

  useEffect(() => {
    const viewport = titleViewportRef.current;
    const titleText = titleTextRef.current;
    if (!viewport || !titleText) return;

    const measureOverflow = () => {
      setTitleOverflow(Math.max(0, titleText.scrollWidth - viewport.clientWidth));
    };

    measureOverflow();
    if (typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(measureOverflow);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [conversation.title]);

  // ---- render ----
  return (
    <>
    <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <ContextMenuTrigger
        render={
          <div
            className={cn(
              "group relative flex items-center rounded-lg transition-colors",
              !isEditing &&
                "before:absolute before:top-2 before:bottom-2 before:left-0 before:w-0.5 before:rounded-full before:bg-sidebar-primary before:content-['']",
              isEditing
                ? "px-1"
                : isActive
                ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-xs before:opacity-100"
                : "text-sidebar-foreground/80 before:opacity-0 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
            )}
          />
        }
      >
        {isEditing ? (
          <Input
            autoFocus
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={handleBlur}
            className="h-8 text-sm"
            aria-label="Rename conversation"
          />
        ) : (
          <Popover
            open={previewPopoverOpen}
            onOpenChange={(open) => {
              if (!open) {
                clearPreviewTimers();
                setPreviewPopoverOpen(false);
              }
            }}
          >
          <PopoverTrigger
            nativeButton={false}
            render={
              <Link
                href={conversationHref}
                prefetch={shouldPrefetch ? true : false}
                onMouseEnter={() => {
                  setShouldPrefetch(true);
                  schedulePreviewOpen();
                }}
                onMouseLeave={schedulePreviewClose}
                onFocus={() => setShouldPrefetch(true)}
                onClick={() => {
                  clearPreviewTimers();
                  setPreviewPopoverOpen(false);
                  onNavigate?.();
                }}
                onKeyDown={handleContextMenuShortcut}
                aria-keyshortcuts="Shift+F10 ContextMenu"
                className="conversation-item-link flex min-w-0 flex-1 flex-col justify-center px-2 py-2.5 text-sm md:py-2 md:text-[13px]"
              />
            }
          >
            <span className="flex min-w-0 items-center gap-1.5 leading-snug">
              {conversation.isPinned ? (
                <Pin className="size-3 shrink-0 text-primary" />
              ) : null}
              <span
                ref={titleViewportRef}
                className="conversation-title-viewport block min-w-0 flex-1 overflow-hidden"
              >
                <span
                  ref={titleTextRef}
                  className="conversation-title-text inline-block whitespace-nowrap"
                  data-overflowing={titleOverflow > 0 ? "true" : undefined}
                  style={
                    titleOverflow > 0
                      ? ({
                          "--title-overflow": `${-titleOverflow}px`,
                        "--title-duration": `${Math.max(1, titleOverflow / 80)}s`,
                        } as CSSProperties)
                      : undefined
                  }
                >
                  {conversation.title}
                </span>
              </span>
            </span>
            {searchSnippet ? (
              <HighlightedSnippet
                text={searchSnippet}
                className="mt-0.5 truncate text-[11px] text-muted-foreground"
              />
            ) : null}
          </PopoverTrigger>
          <PopoverContent
            side="right"
            align="center"
            sideOffset={8}
            onMouseEnter={clearPreviewTimers}
            onMouseLeave={schedulePreviewClose}
            style={{
              width: "min(28rem, calc(100vw - 2rem))",
              maxHeight: "min(70dvh, calc(100dvh - 2rem))",
              scrollBehavior: "smooth",
              overscrollBehavior: "contain",
            }}
            role="region"
            aria-label="Conversation preview"
            className="flex max-w-[calc(100vw-2rem)] flex-col items-stretch gap-2.5 overflow-y-auto overscroll-contain touch-pan-y border border-border bg-popover px-3 py-3 text-popover-foreground"
          >
            <ConversationPreviewContent
              conversation={conversation}
              previewMap={previewMap}
              previewError={previewError}
              isPreviewLoading={isPreviewLoading}
              isStreaming={isStreaming}
              onSelectPoint={(messageId) => openConversation(messageId)}
            />
          </PopoverContent>
          </Popover>
        )}

      </ContextMenuTrigger>
      <ContextMenuContent>
      <DropdownMenuGroup>
        <DropdownMenuItem
          className="min-h-8 gap-2 rounded-md px-2 py-1.5 text-[13px]"
          onClick={() => {
            setMenuOpen(false);
            setPreviewRequested(true);
            setPreviewDialogOpen(true);
          }}
        >
          <Eye className="size-4" />
          Preview conversation
        </DropdownMenuItem>
        <DropdownMenuItem
          className="min-h-8 gap-2 rounded-md px-2 py-1.5 text-[13px]"
          onClick={() => {
            setMenuOpen(false);
            startEditing();
          }}
        >
          <Pencil className="size-4" />
          Rename
        </DropdownMenuItem>

        <DropdownMenuItem
          className="min-h-8 gap-2 rounded-md px-2 py-1.5 text-[13px]"
          onClick={() => {
            handleAiRename();
          }}
        >
          {isAiRenaming ? (
            <Loader2 className="size-4 animate-spin text-primary" />
          ) : (
            <Sparkles className="size-4 text-primary" />
          )}
          Rename with AI
        </DropdownMenuItem>
      </DropdownMenuGroup>

      <DropdownMenuSeparator />

      <DropdownMenuGroup>
        <DropdownMenuItem
          className="min-h-8 gap-2 rounded-md px-2 py-1.5 text-[13px]"
          onClick={() => {
            void handleTogglePin();
          }}
        >
          {conversation.isPinned ? (
            <>
              <PinOff className="size-4" />
              Unpin
            </>
          ) : (
            <>
              <Pin className="size-4" />
              Pin
            </>
          )}
        </DropdownMenuItem>

        <DropdownMenuItem
          className="min-h-8 gap-2 rounded-md px-2 py-1.5 text-[13px]"
          onClick={() => {
            void handleCopyAsMarkdown();
          }}
        >
          <Copy className="size-4" />
          Copy as Markdown
        </DropdownMenuItem>
      </DropdownMenuGroup>

      <DropdownMenuSeparator />

      {isStreaming ? (
        <Tooltip>
          {/* Wrapper needed: disabled elements don't fire mouse events */}
          <TooltipTrigger render={<span className="block" />}>
            <DropdownMenuItem
              variant="destructive"
              disabled
              className="min-h-8 gap-2 rounded-md px-2 py-1.5 text-[13px] pointer-events-none"
            >
              <Trash2 className="size-4" />
              Delete
            </DropdownMenuItem>
          </TooltipTrigger>
          <TooltipContent side="right">
            Stop generation first
          </TooltipContent>
        </Tooltip>
      ) : (
        <DropdownMenuItem
          variant="destructive"
          className="min-h-8 gap-2 rounded-md px-2 py-1.5 text-[13px]"
          onClick={() => {
            void handleDelete();
          }}
        >
          <Trash2 className="size-4" />
          Delete
        </DropdownMenuItem>
      )}
      </ContextMenuContent>
    </ContextMenu>
    <Dialog open={previewDialogOpen} onOpenChange={setPreviewDialogOpen}>
      <DialogContent
        style={{
          width: "min(28rem, calc(100vw - 2rem))",
          maxHeight: "min(70dvh, calc(100dvh - 2rem))",
          scrollBehavior: "smooth",
          overscrollBehavior: "contain",
        }}
        className="flex-col gap-2.5 overflow-y-auto overscroll-contain p-3 sm:max-w-none"
      >
        <DialogTitle className="sr-only">{conversation.title}</DialogTitle>
        <DialogDescription className="sr-only">
          Conversation overview and selected turns.
        </DialogDescription>
        <ConversationPreviewContent
          conversation={conversation}
          previewMap={previewMap}
          previewError={previewError}
          isPreviewLoading={isPreviewLoading}
          isStreaming={isStreaming}
          onSelectPoint={(messageId) => openConversation(messageId)}
          onOpenConversation={() => openConversation()}
        />
      </DialogContent>
    </Dialog>
    </>
  );
}

"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Copy,
  Loader2,
  MoreHorizontal,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import type { ApiResponse } from "@/types/api";
import type { SerializedConversation, SerializedMessage } from "@/types/chat";
import { HighlightedSnippet } from "./highlighted-snippet";

interface ConversationItemProps {
  conversation: SerializedConversation;
  isActive: boolean;
  searchSnippet?: string;
  onNavigate?: () => void;
}

/**
 * A single sidebar conversation row.
 *
 * Features:
 * - Three-dot DropdownMenu (visible on hover/focus-within) with Rename + Delete.
 * - Right-click context menu (bonus) opens the same dropdown.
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
}: ConversationItemProps) {
  const router = useRouter();
  const { mutateConversations } = useConversations();
  const { requestAiRename, isAiRenamingConversation } = useActiveGenerations();

  // ---- rename state ----
  const [isEditing, setIsEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(conversation.title);
  const isAiRenaming = isAiRenamingConversation(conversation.id);
  // Track whether Esc was pressed so onBlur doesn't save after a cancel.
  const cancelledRef = useRef(false);

  // ---- menu & prefetch state ----
  const [menuOpen, setMenuOpen] = useState(false);
  const [shouldPrefetch, setShouldPrefetch] = useState(false);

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

  // ---- context menu ----
  function handleContextMenu(e: React.MouseEvent) {
    e.preventDefault();
    setMenuOpen(true);
  }

  const isStreaming = conversation.hasStreamingMessage;

  // ---- render ----
  if (isEditing) {
    return (
      <div className="px-1">
        <Input
          autoFocus
          value={draftTitle}
          onChange={(e) => setDraftTitle(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          className="h-8 text-sm"
          aria-label="Rename conversation"
        />
      </div>
    );
  }

  return (
    <>
      <div
        className={cn(
          "group relative flex items-center rounded-lg transition-colors before:absolute before:top-2 before:bottom-2 before:left-0 before:w-0.5 before:rounded-full before:bg-sidebar-primary before:content-['']",
          isActive
            ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-xs before:opacity-100"
            : "text-sidebar-foreground/80 before:opacity-0 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
        )}
        onContextMenu={handleContextMenu}
      >
        <Link
          href={`/chat/${conversation.id}`}
          prefetch={shouldPrefetch ? true : false}
          onMouseEnter={() => setShouldPrefetch(true)}
          onFocus={() => setShouldPrefetch(true)}
          onClick={onNavigate}
          title={conversation.title}
          className="flex min-w-0 flex-1 flex-col justify-center px-3 py-2.5 text-sm md:py-1.5 md:text-[13px]"
        >
          <span className="flex items-center gap-1.5 truncate leading-snug">
            {conversation.isPinned ? (
              <Pin className="size-3 shrink-0 text-primary" />
            ) : null}
            <span className="truncate">{conversation.title}</span>
          </span>
          {searchSnippet ? (
            <HighlightedSnippet
              text={searchSnippet}
              className="mt-0.5 truncate text-[11px] text-muted-foreground"
            />
          ) : null}
        </Link>

        {/* Three-dot menu — always visible on mobile touch, hover-revealed on desktop */}
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            className={cn(
              "mr-1.5 flex size-8 shrink-0 items-center justify-center rounded opacity-100 transition-opacity md:mr-1 md:size-6 md:opacity-0",
              "md:group-hover:opacity-100 md:group-focus-within:opacity-100",
              menuOpen && "md:opacity-100",
              "hover:bg-sidebar-accent-foreground/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            )}
            aria-label="Conversation options"
          >
            <MoreHorizontal className="size-4 md:size-3.5" />
          </DropdownMenuTrigger>

          <DropdownMenuContent
            align="start"
            side="bottom"
            sideOffset={4}
            className="min-w-44 rounded-xl p-1"
          >
            <DropdownMenuItem
              onClick={() => {
                setMenuOpen(false);
                startEditing();
              }}
            >
              <Pencil className="size-4" />
              Rename
            </DropdownMenuItem>

            <DropdownMenuItem
              onClick={() => {
                handleAiRename();
              }}
            >
              {isAiRenaming ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              Rename with AI
            </DropdownMenuItem>

            <DropdownMenuItem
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
              onClick={() => {
                void handleCopyAsMarkdown();
              }}
            >
              <Copy className="size-4" />
              Copy as Markdown
            </DropdownMenuItem>

            {isStreaming ? (
              <Tooltip>
                {/* Wrapper needed: disabled elements don't fire mouse events */}
                <TooltipTrigger render={<span className="block" />}>
                  <DropdownMenuItem
                    variant="destructive"
                    disabled
                    className="pointer-events-none"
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
                onClick={() => {
                  void handleDelete();
                }}
              >
                <Trash2 className="size-4" />
                Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}

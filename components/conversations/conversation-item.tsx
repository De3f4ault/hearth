"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Loader2,
  MoreHorizontal,
  Pencil,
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
import type { SerializedConversation } from "@/types/chat";
import { DeleteConversationDialog } from "./delete-conversation-dialog";

interface ConversationItemProps {
  conversation: SerializedConversation;
  isActive: boolean;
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

  // ---- menu / dialog state ----
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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

  // ---- delete handlers ----
  async function handleDelete() {
    setIsDeleting(true);
    setDeleteError(null);

    const deletedItem = conversation;

    // Optimistic: remove from list immediately.
    await mutateConversations(
      (prev) => prev?.filter((c) => c.id !== conversation.id),
      { revalidate: false }
    );

    try {
      const res = await fetch(`/api/conversations/${conversation.id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        // Re-insert only this item functionally, preserving concurrent mutations.
        await mutateConversations(
          (prev) =>
            prev?.some((c) => c.id === deletedItem.id)
              ? prev
              : [deletedItem, ...(prev ?? [])],
          { revalidate: true }
        );
        const msg =
          res.status === 404
            ? "Conversation already deleted."
            : "Delete failed — please try again.";
        setDeleteError(msg);
        setIsDeleting(false);
        return;
      }

      // Success: close dialog, navigate away if this was the active conversation.
      setIsDeleting(false);
      setDeleteDialogOpen(false);
      if (isActive) {
        router.replace("/chat");
      }
    } catch {
      await mutateConversations(
        (prev) =>
          prev?.some((c) => c.id === deletedItem.id)
            ? prev
            : [deletedItem, ...(prev ?? [])],
        { revalidate: true }
      );
      setDeleteError("Delete failed — please try again.");
      setIsDeleting(false);
    }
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
          onClick={onNavigate}
          title={conversation.title}
          className="flex min-w-0 flex-1 items-center px-3 py-2.5 text-sm"
        >
          <span className="truncate leading-snug">{conversation.title}</span>
        </Link>

        {/* Three-dot menu — hidden until hover/focus-within */}
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            className={cn(
              "mr-1 flex size-6 shrink-0 items-center justify-center rounded opacity-0 transition-opacity",
              "group-hover:opacity-100 group-focus-within:opacity-100",
              menuOpen && "opacity-100",
              "hover:bg-sidebar-accent-foreground/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            )}
            aria-label="Conversation options"
          >
            <MoreHorizontal className="size-3.5" />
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
                  setMenuOpen(false);
                  setDeleteError(null);
                  setDeleteDialogOpen(true);
                }}
              >
                <Trash2 className="size-4" />
                Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <DeleteConversationDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          if (!isDeleting) setDeleteDialogOpen(open);
        }}
        conversationTitle={conversation.title}
        onConfirm={handleDelete}
        isDeleting={isDeleting}
        deleteError={deleteError}
      />
    </>
  );
}

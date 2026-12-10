"use client";

import { useDeferredValue, useEffect, useState } from "react";
import { Flame, PanelLeft, Search, Settings } from "lucide-react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { APP_NAME } from "@/config/constants";
import { useConversations } from "@/hooks/use-conversations";
import type { SearchConversationHit } from "@/lib/db/search";
import type { ApiResponse } from "@/types/api";
import type { SerializedConversation } from "@/types/chat";
import { ConversationItem } from "./conversation-item";
import { ConversationSearch } from "./conversation-search";
import { NewConversationButton } from "./new-conversation-button";
import type { SettingsSectionId } from "@/components/settings/settings-form";

interface SidebarProps {
  initialConversations: SerializedConversation[];
  onNavigate?: () => void;
  onCollapse?: () => void;
  onOpenSettings?: (section: SettingsSectionId) => void;
}

type TimeBucket = "Today" | "Yesterday" | "Last 7 Days" | "Earlier";

function getTimeBucket(isoDate: string): TimeBucket {
  const date = new Date(isoDate);
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - 6 * 86_400_000;
  const ts = date.getTime();

  if (ts >= startOfToday) return "Today";
  if (ts >= startOfYesterday) return "Yesterday";
  if (ts >= startOfWeek) return "Last 7 Days";
  return "Earlier";
}

const BUCKET_ORDER: TimeBucket[] = [
  "Today",
  "Yesterday",
  "Last 7 Days",
  "Earlier",
];

// Mid-stream navigation policy: clicking another conversation or "New Chat"
// navigates silently without a confirmation modal. <ChatPanel key={id}>
// unmounts, aborting the active request so the server persists partial output
// as ABORTED.
export function Sidebar({
  initialConversations,
  onNavigate,
  onCollapse,
  onOpenSettings,
}: SidebarProps) {
  const pathname = usePathname();
  const { conversations, error } = useConversations(initialConversations);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [ftsHits, setFtsHits] = useState<SearchConversationHit[]>([]);

  useEffect(() => {
    function handleFocusSearch() {
      setSearchOpen(true);
      requestAnimationFrame(() => {
        const input = document.getElementById(
          "sidebar-conversation-search"
        ) as HTMLInputElement | null;
        input?.focus();
        input?.select();
      });
    }
    window.addEventListener("hearth:focus-search", handleFocusSearch);
    return () =>
      window.removeEventListener("hearth:focus-search", handleFocusSearch);
  }, []);

  // useDeferredValue keeps typing responsive: the Input updates immediately
  // while the filtered list re-renders in a lower-priority pass.
  const deferredQuery = useDeferredValue(searchQuery);

  // Debounced FTS5 search against /api/search?q=
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setFtsHits([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then(async (res) => {
          if (!res.ok) return;
          const body = (await res.json()) as ApiResponse<{
            results: SearchConversationHit[];
          }>;
          if (body.ok) {
            setFtsHits(body.data.results);
          }
        })
        .catch(() => {});
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const ftsSnippetByConvId = new Map(
    ftsHits.map((h) => [h.conversationId, h.snippet])
  );

  const filteredConversations = deferredQuery.trim()
    ? conversations.filter(
        (c) =>
          c.title.toLowerCase().includes(deferredQuery.trim().toLowerCase()) ||
          ftsSnippetByConvId.has(c.id)
      )
    : conversations;

  return (
    <aside className="flex h-full w-full shrink-0 flex-col border-r border-sidebar-border/60 bg-sidebar pb-[env(safe-area-inset-bottom)] text-sidebar-foreground md:w-[268px] md:pb-0">
      <div className="flex h-13 items-center justify-between px-3.5 md:h-14 md:px-4">
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-lg border border-sidebar-border/70 bg-sidebar-accent text-sidebar-primary shadow-xs">
            <Flame className="size-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight">{APP_NAME}</span>
        </div>

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              setSearchOpen((v) => {
                if (v) setSearchQuery("");
                return !v;
              });
            }}
            className="size-7 text-muted-foreground hover:text-foreground"
            aria-label="Search conversations"
            title="Search"
          >
            <Search className="size-4" />
          </Button>
          {onCollapse ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onCollapse}
              className="hidden size-7 text-muted-foreground hover:text-foreground md:inline-flex"
              aria-label="Close sidebar"
              title="Close sidebar"
            >
              <PanelLeft className="size-4" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="px-3.5 pb-3">
        <NewConversationButton onClick={onNavigate} />
      </div>

      {searchOpen ? (
        <div className="px-3.5 pb-2">
          <ConversationSearch value={searchQuery} onChange={setSearchQuery} />
        </div>
      ) : null}

      <ScrollArea className="min-h-0 flex-1 px-2.5 py-2">
        {error ? (
          <p className="px-2.5 py-2 text-xs text-destructive">
            Failed to load history: {error}
          </p>
        ) : filteredConversations.length === 0 ? (
          deferredQuery ? (
            <div className="flex flex-col items-center gap-2 px-2.5 py-6 text-center">
              <p className="text-xs text-muted-foreground">
                No conversations match &quot;{deferredQuery}&quot;.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus:outline-none"
              >
                Clear search
              </button>
            </div>
          ) : (
            <p className="px-2.5 py-6 text-center text-xs text-muted-foreground">
              No conversations yet.
            </p>
          )
        ) : (
          <div className="space-y-3">
            {(() => {
              const pinnedItems = filteredConversations.filter((c) => c.isPinned);
              if (pinnedItems.length === 0) return null;
              return (
                <div className="space-y-1">
                  <p className="px-3 text-[11px] font-medium text-muted-foreground/80">
                    Pinned
                  </p>
                  <div className="flex flex-col space-y-1.5">
                    {pinnedItems.map((conversation) => (
                      <ConversationItem
                        key={conversation.id}
                        conversation={conversation}
                        isActive={pathname === `/chat/${conversation.id}`}
                        searchSnippet={
                          deferredQuery.trim().length >= 2
                            ? ftsSnippetByConvId.get(conversation.id)
                            : undefined
                        }
                        onNavigate={onNavigate}
                      />
                    ))}
                  </div>
                </div>
              );
            })()}
            {BUCKET_ORDER.map((bucket) => {
              const items = filteredConversations.filter(
                (c) =>
                  !c.isPinned &&
                  getTimeBucket(c.lastMessageAt || c.updatedAt) === bucket
              );
              if (items.length === 0) return null;
              return (
                <div key={bucket} className="space-y-1.5">
                  <p className="px-3 pt-1 text-[10px] font-semibold tracking-[0.12em] text-muted-foreground/70 uppercase">
                    {bucket}
                  </p>
                  <div className="flex flex-col space-y-0.5">
                    {items.map((conversation) => (
                      <ConversationItem
                        key={conversation.id}
                        conversation={conversation}
                        isActive={pathname === `/chat/${conversation.id}`}
                        searchSnippet={
                          deferredQuery.trim().length >= 2
                            ? ftsSnippetByConvId.get(conversation.id)
                            : undefined
                        }
                        onNavigate={onNavigate}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ScrollArea>

      <nav className="flex shrink-0 justify-end border-t border-sidebar-border/60 px-3 py-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => {
            onOpenSettings?.("general");
            onNavigate?.();
          }}
          className="size-8 text-muted-foreground hover:text-foreground"
          aria-label="Settings"
          title="Settings"
        >
          <Settings className="size-4 shrink-0" />
        </Button>
      </nav>
    </aside>
  );
}

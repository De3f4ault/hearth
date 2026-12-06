"use client";

import { useDeferredValue, useState } from "react";
import { Boxes, Flame, PanelLeftClose, Search, Settings } from "lucide-react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { NavLink } from "@/components/layout/nav-link";
import { APP_NAME } from "@/config/constants";
import { useConversations } from "@/hooks/use-conversations";
import type { SerializedConversation } from "@/types/chat";
import { ConversationItem } from "./conversation-item";
import { ConversationSearch } from "./conversation-search";
import { NewConversationButton } from "./new-conversation-button";

interface SidebarProps {
  initialConversations: SerializedConversation[];
  onNavigate?: () => void;
  onCollapse?: () => void;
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
}: SidebarProps) {
  const pathname = usePathname();
  const { conversations, error } = useConversations(initialConversations);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  // useDeferredValue keeps typing responsive: the Input updates immediately
  // while the filtered list re-renders in a lower-priority pass.
  const deferredQuery = useDeferredValue(searchQuery);

  const filteredConversations = deferredQuery
    ? conversations.filter((c) =>
        c.title.toLowerCase().includes(deferredQuery.toLowerCase())
      )
    : conversations;

  return (
    <aside className="flex h-full w-[268px] shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-13 items-center justify-between px-3.5">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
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
              <PanelLeftClose className="size-4" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="px-3 pb-2.5">
        <NewConversationButton onClick={onNavigate} />
      </div>

      {searchOpen ? (
        <div className="px-3 pb-2">
          <ConversationSearch value={searchQuery} onChange={setSearchQuery} />
        </div>
      ) : null}

      <ScrollArea className="min-h-0 flex-1 px-2.5 py-1.5">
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
            {BUCKET_ORDER.map((bucket) => {
              const items = filteredConversations.filter(
                (c) => getTimeBucket(c.lastMessageAt || c.updatedAt) === bucket
              );
              if (items.length === 0) return null;
              return (
                <div key={bucket} className="space-y-1">
                  <p className="px-3 text-[11px] font-medium text-muted-foreground/80">
                    {bucket}
                  </p>
                  <div className="flex flex-col space-y-1.5">
                    {items.map((conversation) => (
                      <ConversationItem
                        key={conversation.id}
                        conversation={conversation}
                        isActive={pathname === `/chat/${conversation.id}`}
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

      <nav className="flex shrink-0 flex-col gap-0.5 p-2.5">
        <NavLink
          href="/models"
          icon={<Boxes className="size-4 shrink-0" />}
          onClick={onNavigate}
        >
          Models
        </NavLink>
        <NavLink
          href="/settings"
          icon={<Settings className="size-4 shrink-0" />}
          onClick={onNavigate}
        >
          Settings
        </NavLink>
      </nav>
    </aside>
  );
}

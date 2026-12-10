"use client";

import type { UIMessage } from "ai";
import { Sparkles } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findTopVisibleMessageId } from "@/lib/chat/scroll";
import { cn, stripMarkdownForPreview } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ChapterPromptPreview, SerializedChapter } from "@/types/chat";
import type { MessageDisplayMeta } from "./message-bubble";

export const TIMELINE_MIN_MESSAGES = 10;
const SCROLL_DEBOUNCE_MS = 150;
const HOVER_CLOSE_DELAY_MS = 130;

interface ClosedChapterItem {
  kind: "chapter";
  id: string;
  title: string;
  startIndex: number;
  endIndex: number;
  turnCount: number;
  startTime: string;
  endTime: string;
  userPrompts: ChapterPromptPreview[];
}

interface OpenTurnItem {
  kind: "turn";
  id: string;
  turnNumber: number;
  totalTurns: number;
  startIndex: number;
  endIndex: number;
  promptPreview: string;
  replyPreview: string;
  timestamp: string | null;
  isLatest: boolean;
}

type RailItem = ClosedChapterItem | OpenTurnItem;

export interface TimelineRailProps {
  messages: UIMessage[];
  chapters: SerializedChapter[];
  messageMetaById?: Record<string, MessageDisplayMeta>;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onJumpToMessage: (messageId: string) => void;
}

function formatDateRange(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const fullFmt = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const timeOnly = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

  const sameDay =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate();

  return sameDay
    ? `${fullFmt.format(start)} – ${timeOnly.format(end)}`
    : `${fullFmt.format(start)} – ${fullFmt.format(end)}`;
}

function formatShortTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatFullTimestamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

const MAX_PREVIEW_CACHE = 500;
const previewTextCache = new Map<string, string>();

function extractMessageText(message: UIMessage, isStreaming = false): string {
  const raw = message.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ");

  if (isStreaming) {
    return raw.replace(/\s+/g, " ").trim().slice(0, 180);
  }

  const cacheKey = `${message.id}:${raw.length}`;
  const cached = previewTextCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const stripped = stripMarkdownForPreview(raw);
  if (previewTextCache.size >= MAX_PREVIEW_CACHE) {
    const firstKey = previewTextCache.keys().next().value;
    if (firstKey !== undefined) previewTextCache.delete(firstKey);
  }
  previewTextCache.set(cacheKey, stripped);
  return stripped;
}

export const TimelineRail = memo(function TimelineRail({
  messages,
  chapters,
  messageMetaById = {},
  scrollContainerRef,
  onJumpToMessage,
}: TimelineRailProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const indexById = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < messages.length; i++) {
      map.set(messages[i].id, i);
    }
    return map;
  }, [messages]);

  const items = useMemo<RailItem[]>(() => {
    if (messages.length <= TIMELINE_MIN_MESSAGES) return [];

    const totalUserTurns = messages.filter((m) => m.role === "user").length;
    const result: RailItem[] = [];
    let nextOpenIndex = 0;
    let turnCounter = 0;

    // 1. Closed chapters -> vertical pills
    for (const ch of chapters) {
      const startIndex = indexById.get(ch.startMessageId);
      const endIndex = indexById.get(ch.endMessageId);
      if (
        startIndex === undefined ||
        endIndex === undefined ||
        endIndex < startIndex
      ) {
        continue;
      }
      const sliceUserTurns = messages
        .slice(startIndex, endIndex + 1)
        .filter((m) => m.role === "user").length;
      turnCounter += sliceUserTurns;

      result.push({
        kind: "chapter",
        id: ch.id,
        title: ch.title,
        startIndex,
        endIndex,
        turnCount: Math.max(1, sliceUserTurns),
        startTime: ch.startTime,
        endTime: ch.endTime,
        userPrompts: ch.userPrompts,
      });
      nextOpenIndex = Math.max(nextOpenIndex, endIndex + 1);
    }

    // 2. Open/current segment -> vertical column of turn dots
    const openTurns: OpenTurnItem[] = [];
    for (let i = nextOpenIndex; i < messages.length; i++) {
      const msg = messages[i];
      if (msg.role !== "user") continue;

      turnCounter += 1;
      const nextMsg = messages[i + 1];
      const hasAssistantReply = nextMsg?.role === "assistant";
      const promptText =
        extractMessageText(
          msg,
          messageMetaById[msg.id]?.status === "STREAMING"
        ) || "Attachment";
      const replyText = hasAssistantReply
        ? extractMessageText(
            nextMsg,
            messageMetaById[nextMsg.id]?.status === "STREAMING"
          )
        : "";

      openTurns.push({
        kind: "turn",
        id: msg.id,
        turnNumber: turnCounter,
        totalTurns: totalUserTurns,
        startIndex: i,
        endIndex: hasAssistantReply ? i + 1 : i,
        promptPreview:
          promptText.length > 140
            ? `${promptText.slice(0, 137)}...`
            : promptText,
        replyPreview:
          replyText.length > 160
            ? `${replyText.slice(0, 157)}...`
            : replyText,
        timestamp: formatFullTimestamp(messageMetaById[msg.id]?.updatedAt),
        isLatest: false,
      });
    }

    if (openTurns.length > 0) {
      openTurns[openTurns.length - 1].isLatest = true;
      result.push(...openTurns);
    }

    return result;
  }, [chapters, indexById, messageMetaById, messages]);

  const updateActiveItem = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || items.length === 0) return;

    const topMsgId = findTopVisibleMessageId(container);
    if (!topMsgId) return;
    const msgIdx = indexById.get(topMsgId);
    if (msgIdx === undefined) return;

    let matched = items[0];
    for (const item of items) {
      if (msgIdx >= item.startIndex && msgIdx <= item.endIndex) {
        matched = item;
        break;
      }
      if (item.startIndex <= msgIdx) {
        matched = item;
      }
    }
    if (matched) {
      setActiveItemId((prev) => (prev === matched.id ? prev : matched.id));
    }
  }, [indexById, items, scrollContainerRef]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || items.length === 0) return;

    updateActiveItem();

    let timer: ReturnType<typeof setTimeout> | null = null;
    function handleScroll() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        updateActiveItem();
      }, SCROLL_DEBOUNCE_MS);
    }

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      container.removeEventListener("scroll", handleScroll);
      if (timer) clearTimeout(timer);
    };
  }, [items.length, scrollContainerRef, updateActiveItem]);

  useEffect(() => {
    return () => {
      if (hoverCloseTimerRef.current) {
        clearTimeout(hoverCloseTimerRef.current);
      }
    };
  }, []);

  if (messages.length <= TIMELINE_MIN_MESSAGES || items.length === 0) {
    return null;
  }

  function openHover(id: string) {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    setHoveredId(id);
  }

  function scheduleHoverClose(id: string) {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
    }
    hoverCloseTimerRef.current = setTimeout(() => {
      setHoveredId((curr) => (curr === id ? null : curr));
    }, HOVER_CLOSE_DELAY_MS);
  }

  return (
    <nav
      aria-label="Conversation timeline"
      className="pointer-events-auto absolute top-1/2 left-3 z-20 hidden max-h-[72vh] -translate-y-1/2 flex-col items-center gap-1.5 overflow-y-auto py-2 [scrollbar-width:none] md:flex"
    >
      {items.map((item) => {
        const isActive = activeItemId === item.id;
        const isPopoverOpen = hoveredId === item.id;

        if (item.kind === "chapter") {
          // Vertical pill scaled by turn count (14px–32px tall, 3px–4px wide)
          const pillHeightPx = Math.min(32, Math.max(14, 10 + item.turnCount * 2));
          const firstPromptId =
            item.userPrompts[0]?.id ?? messages[item.startIndex]?.id;

          return (
            <Popover
              key={item.id}
              open={isPopoverOpen}
              onOpenChange={(open) => {
                if (!open && hoveredId === item.id) setHoveredId(null);
              }}
            >
              <PopoverTrigger
                onMouseEnter={() => openHover(item.id)}
                onMouseLeave={() => scheduleHoverClose(item.id)}
                onClick={() => {
                  if (firstPromptId) onJumpToMessage(firstPromptId);
                }}
                aria-label={item.title}
                className="group flex w-4 items-center justify-center py-0.5 focus-visible:outline-none"
              >
                <span
                  style={{ height: `${pillHeightPx}px` }}
                  className={cn(
                    "block rounded-full transition-all duration-150",
                    isActive || isPopoverOpen
                      ? "w-1 bg-foreground shadow-[0_0_8px_rgba(255,255,255,0.35)]"
                      : "w-[3px] bg-muted-foreground/40 group-hover:w-1 group-hover:bg-foreground/80"
                  )}
                />
              </PopoverTrigger>
              <PopoverContent
                side="right"
                align="start"
                sideOffset={10}
                onMouseEnter={() => openHover(item.id)}
                onMouseLeave={() => scheduleHoverClose(item.id)}
                className="w-80 p-0"
              >
                <div className="border-b border-border/70 px-3 py-2.5">
                  <p className="text-xs font-semibold leading-snug text-foreground">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {formatDateRange(item.startTime, item.endTime)} ·{" "}
                    {item.turnCount} {item.turnCount === 1 ? "turn" : "turns"}
                  </p>
                </div>

                {item.userPrompts.length > 0 ? (
                  <ScrollArea className="max-h-56">
                    <div className="space-y-0.5 p-1.5">
                      {item.userPrompts.map((prompt) => {
                        const timeLabel = formatShortTime(prompt.createdAt);
                        return (
                          <button
                            key={prompt.id}
                            type="button"
                            onClick={() => {
                              setHoveredId(null);
                              onJumpToMessage(prompt.id);
                            }}
                            className="flex w-full items-baseline gap-2.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-accent"
                          >
                            {timeLabel ? (
                              <span className="w-14 shrink-0 font-mono text-[10px] text-muted-foreground">
                                {timeLabel}
                              </span>
                            ) : null}
                            <span className="line-clamp-1 text-foreground/90">
                              {prompt.preview}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </ScrollArea>
                ) : (
                  <p className="px-3 py-2.5 text-xs text-muted-foreground">
                    No user prompts in this chapter.
                  </p>
                )}
              </PopoverContent>
            </Popover>
          );
        }

        // Open-segment turn -> vertical dot / anchor
        return (
          <Popover
            key={item.id}
            open={isPopoverOpen}
            onOpenChange={(open) => {
              if (!open && hoveredId === item.id) setHoveredId(null);
            }}
          >
            <PopoverTrigger
              onMouseEnter={() => openHover(item.id)}
              onMouseLeave={() => scheduleHoverClose(item.id)}
              onClick={() => onJumpToMessage(item.id)}
              aria-label={`Turn ${item.turnNumber}: ${item.promptPreview}`}
              className="group flex h-2.5 w-4 items-center justify-center focus-visible:outline-none"
            >
              <span
                className={cn(
                  "block rounded-full transition-all duration-150",
                  isActive || isPopoverOpen
                    ? "size-1.5 bg-foreground shadow-[0_0_6px_rgba(255,255,255,0.45)]"
                    : item.isLatest
                      ? "size-1.5 animate-pulse bg-primary/80 group-hover:scale-125 group-hover:bg-primary"
                      : "size-1 bg-muted-foreground/35 group-hover:size-1.5 group-hover:bg-foreground/80"
                )}
              />
            </PopoverTrigger>
            <PopoverContent
              side="right"
              align="center"
              sideOffset={10}
              onMouseEnter={() => openHover(item.id)}
              onMouseLeave={() => scheduleHoverClose(item.id)}
              onClick={() => {
                setHoveredId(null);
                onJumpToMessage(item.id);
              }}
              className="w-72 cursor-pointer space-y-1.5 p-3 transition-colors hover:border-border/90"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <Sparkles className="size-3 shrink-0 text-primary" />
                <span>Current Session</span>
              </div>

              <p className="line-clamp-2 text-xs font-semibold leading-snug text-foreground">
                {item.promptPreview}
              </p>

              {item.replyPreview ? (
                <p className="line-clamp-2 text-xs leading-snug text-muted-foreground">
                  {item.replyPreview}
                </p>
              ) : null}

              <div className="flex items-center justify-between pt-1 text-[11px] text-muted-foreground/80">
                <span>
                  {item.turnNumber} of {item.totalTurns}
                </span>
                {item.timestamp ? <span>{item.timestamp}</span> : null}
              </div>
            </PopoverContent>
          </Popover>
        );
      })}
    </nav>
  );
});

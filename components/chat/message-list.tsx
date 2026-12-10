"use client";

import type { ChatStatus, UIMessage } from "ai";
import {
  AlertCircle,
  ArrowRight,
  Boxes,
  ChevronDown,
  CornerDownRight,
  Flame,
  Quote,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/config/constants";
import type { ParsedAttachedFile } from "@/lib/chat/attached-files";
import {
  clearScrollPosition,
  getScrollPosition,
  saveScrollPosition,
} from "@/lib/chat/qol-storage";
import type { SerializedChapter, SerializedConceptNode } from "@/types/chat";
import type { SerializedModel } from "@/types/ollama";
import { CognitiveNavigator } from "./cognitive-navigator";
import { MessageBubble, type MessageDisplayMeta } from "./message-bubble";
import { StreamingIndicator } from "./streaming-indicator";
import { TimelineRail } from "./timeline-rail";

const STARTER_PROMPTS = [
  "Explain how local quantization (Q4_K_M vs Q8_0) affects reasoning quality.",
  "Write a clean TypeScript helper to retry an async fetch with exponential backoff.",
  "Review the trade-offs between SQLite WAL mode and Postgres for single-user apps.",
];

interface MessageListProps {
  conversationId?: string | null;
  messages: UIMessage[];
  status: ChatStatus;
  isRecoveringStream?: boolean;
  chatError?: string | null;
  selectedModel: string;
  availableModels: SerializedModel[];
  messageMetaById: Record<string, MessageDisplayMeta>;
  chapters?: SerializedChapter[];
  conceptNodes?: SerializedConceptNode[];
  suggestionLeadIn?: string;
  suggestions?: string[];
  onSelectPrompt: (prompt: string) => void;
  onSelectSuggestion?: (prompt: string) => void;
  onQuoteText?: (quotedMarkdown: string) => void;
  onRetry?: (messageId?: string) => void;
  onRegenerate?: (messageId: string, modelOverride?: string) => void;
  regenerateModels?: string[];
  onEditPrompt?: (messageId: string, text: string, index: number) => void;
  onSwitchBranch?: (targetMessageId: string) => void;
  onContinue?: (messageId: string) => void;
  onFork?: (messageId: string) => void;
  onOpenFilePreview?: (file: ParsedAttachedFile) => void;
}

function getMessageIdFromNode(node: Node | null): string | null {
  if (!node) return null;
  const el = node instanceof Element ? node : node.parentElement;
  return el?.closest("[data-message-id]")?.getAttribute("data-message-id") ?? null;
}

export const MessageList = memo(function MessageList({
  conversationId,
  messages,
  status,
  isRecoveringStream = false,
  chatError,
  selectedModel,
  availableModels,
  messageMetaById,
  chapters = [],
  conceptNodes = [],
  suggestionLeadIn,
  suggestions = [],
  onSelectPrompt,
  onSelectSuggestion,
  onQuoteText,
  onRetry,
  onRegenerate,
  regenerateModels,
  onEditPrompt,
  onSwitchBranch,
  onContinue,
  onFork,
  onOpenFilePreview,
}: MessageListProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentStackRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const previousScrollTopRef = useRef(0);
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const INITIAL_TAIL_COUNT = 8;
  const [showAllMessages, setShowAllMessages] = useState(() => {
    if (messages.length <= INITIAL_TAIL_COUNT) return true;
    if (conversationId && typeof window !== "undefined") {
      return getScrollPosition(conversationId) !== null;
    }
    return false;
  });

  useEffect(() => {
    if (showAllMessages) return;
    const rafId = requestAnimationFrame(() => {
      startTransition(() => {
        setShowAllMessages(true);
      });
    });
    return () => cancelAnimationFrame(rafId);
  }, [showAllMessages]);
  const [quoteSelection, setQuoteSelection] = useState<{
    text: string;
    top: number;
    left: number;
  } | null>(null);

  const isBusy =
    status === "submitted" || status === "streaming" || isRecoveringStream;
  const lastMessage = messages[messages.length - 1];
  const lastUserIndex = messages.findLastIndex((m) => m.role === "user");
  const waitingForFirstAssistantChunk =
    status === "submitted" && lastMessage?.role === "user";

  const clearPendingScrollSave = useCallback(() => {
    if (scrollSaveTimerRef.current) {
      clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = null;
    }
  }, []);

  function handleScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
    const currentScrollTop = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - currentScrollTop - el.clientHeight;
    const scrolledUp = currentScrollTop < previousScrollTopRef.current - 2;
    previousScrollTopRef.current = currentScrollTop;

    if (scrolledUp) {
      stickToBottomRef.current = false;
    } else if (distanceFromBottom < 80) {
      stickToBottomRef.current = true;
    }

    setShowScrollToBottom(!stickToBottomRef.current && distanceFromBottom > 120);
    setQuoteSelection(null);

    if (conversationId) {
      clearPendingScrollSave();
      const targetConvId = conversationId;
      scrollSaveTimerRef.current = setTimeout(() => {
        scrollSaveTimerRef.current = null;
        const container = scrollContainerRef.current;
        if (!container) return;
        const remaining =
          container.scrollHeight - container.scrollTop - container.clientHeight;
        if (remaining < 80) {
          clearScrollPosition(targetConvId);
        } else {
          saveScrollPosition(targetConvId, container.scrollTop);
        }
      }, 300);
    }
  }

  function scrollToBottom() {
    const el = scrollContainerRef.current;
    if (!el) return;
    clearPendingScrollSave();
    if (conversationId) {
      clearScrollPosition(conversationId);
    }
    stickToBottomRef.current = true;
    setShowScrollToBottom(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  const jumpToMessage = useCallback((messageId: string) => {
    const container = scrollContainerRef.current;
    if (!container) return;

    stickToBottomRef.current = false;
    const escapedId = CSS.escape(messageId);
    const selector = `[data-message-id="${escapedId}"]`;
    const target = container.querySelector<HTMLElement>(selector);
    if (!target) return;

    target.scrollIntoView({ behavior: "smooth", block: "start" });

    // Two-pass follow-up: contentVisibility: "auto" can shift layout once off-screen
    // nodes materialize, so re-align on the next animation frame.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const refreshed = container.querySelector<HTMLElement>(selector);
        refreshed?.scrollIntoView({ behavior: "auto", block: "start" });
      });
    });
  }, []);

  useEffect(() => {
    return () => {
      clearPendingScrollSave();
    };
  }, [conversationId, clearPendingScrollSave]);

  // Restore saved scroll position before auto-scroll effects run so
  // ResizeObserver and [messages, status] do not snap back to the bottom.
  useEffect(() => {
    if (!conversationId) {
      stickToBottomRef.current = true;
      return;
    }

    const saved = getScrollPosition(conversationId);
    if (saved === null) {
      stickToBottomRef.current = true;
      return;
    }

    stickToBottomRef.current = false;
    let rafId = 0;
    rafId = requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (!el) return;
      const distanceFromBottom = el.scrollHeight - saved - el.clientHeight;
      if (saved >= el.scrollHeight || distanceFromBottom < 80) {
        clearScrollPosition(conversationId);
        stickToBottomRef.current = true;
        el.scrollTo({ top: el.scrollHeight, behavior: "instant" });
        previousScrollTopRef.current = el.scrollTop;
        setShowScrollToBottom(false);
        return;
      }

      el.scrollTop = saved;
      previousScrollTopRef.current = el.scrollTop;
      setShowScrollToBottom(
        el.scrollHeight - el.scrollTop - el.clientHeight > 120
      );
    });

    return () => cancelAnimationFrame(rafId);
  }, [conversationId]);

  useEffect(() => {
    if (status === "submitted") {
      stickToBottomRef.current = true;
      clearPendingScrollSave();
      if (conversationId) {
        clearScrollPosition(conversationId);
      }
    }
  }, [status, conversationId, clearPendingScrollSave]);

  const updateQuoteFromSelection = useCallback(() => {
    if (!onQuoteText) {
      setQuoteSelection(null);
      return;
    }
    requestAnimationFrame(() => {
      const sel = window.getSelection();
      const wrapper = wrapperRef.current;
      if (!sel || sel.isCollapsed || !wrapper || sel.rangeCount === 0) {
        setQuoteSelection(null);
        return;
      }

      const selectedText = sel.toString().trim();
      if (!selectedText) {
        setQuoteSelection(null);
        return;
      }

      const range = sel.getRangeAt(0);
      const startMsgId = getMessageIdFromNode(range.startContainer);
      const endMsgId = getMessageIdFromNode(range.endContainer);
      if (!startMsgId || !endMsgId || startMsgId !== endMsgId) {
        setQuoteSelection(null);
        return;
      }

      const rect = range.getBoundingClientRect();
      const wrapperRect = wrapper.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setQuoteSelection(null);
        return;
      }

      const rawLeft = rect.left - wrapperRect.left + rect.width / 2;
      const clampedLeft = Math.max(
        56,
        Math.min(wrapperRect.width - 56, rawLeft)
      );
      const aboveTop = rect.top - wrapperRect.top - 40;
      const top =
        aboveTop >= 8 ? aboveTop : rect.bottom - wrapperRect.top + 8;

      setQuoteSelection({
        text: selectedText,
        top,
        left: clampedLeft,
      });
    });
  }, [onQuoteText]);

  useEffect(() => {
    function handleSelectionChange() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setQuoteSelection(null);
      }
    }
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
    };
  }, []);

  function handleQuoteClick() {
    if (!quoteSelection || !onQuoteText) return;
    const quoted = quoteSelection.text
      .split(/\r?\n/)
      .map((line) => `> ${line}`)
      .join("\n");
    onQuoteText(`${quoted}\n\n`);
    window.getSelection()?.removeAllRanges();
    setQuoteSelection(null);
  }

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "instant" });
    previousScrollTopRef.current = el.scrollTop;
  }, [messages, status]);

  useEffect(() => {
    const stackEl = contentStackRef.current;
    const scrollEl = scrollContainerRef.current;
    if (!stackEl || !scrollEl || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(() => {
      if (!stickToBottomRef.current) return;
      scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: "instant" });
      previousScrollTopRef.current = scrollEl.scrollTop;
    });

    observer.observe(stackEl);
    return () => observer.disconnect();
  }, [messages.length]);

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 pt-10 pb-36">
        <div className="w-full max-w-xl space-y-6 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-border bg-card shadow-xs">
            <Flame className="size-6 text-primary" />
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight">
              {APP_NAME}
            </h2>
            <p className="text-sm text-muted-foreground">
              Local-first workspace for Ollama. Your conversations and settings
              stay on disk.
            </p>
            <div className="pt-1">
              <Badge variant="secondary" className="font-mono text-xs">
                {selectedModel || "No model selected"}
              </Badge>
            </div>
          </div>

          {availableModels.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-5 text-left">
              <div className="flex items-start gap-3">
                <Boxes className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                <div className="space-y-2">
                  <p className="text-sm font-medium">
                    No models installed
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Pull one to get started, or ensure Ollama is running.
                  </p>
                  <Link href="/models">
                    <Button size="sm" variant="outline" className="mt-1 gap-1.5">
                      Go to Models
                      <ArrowRight className="size-3.5" />
                    </Button>
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid gap-2 text-left">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onSelectPrompt(prompt)}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left text-xs text-foreground transition-colors hover:bg-accent"
                >
                  <span className="flex items-center gap-2.5">
                    <Sparkles className="size-3.5 shrink-0 text-muted-foreground" />
                    <span>{prompt}</span>
                  </span>
                  <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div ref={wrapperRef} className="relative flex min-h-0 flex-1 flex-col">
      <TimelineRail
        messages={messages}
        chapters={chapters}
        messageMetaById={messageMetaById}
        scrollContainerRef={scrollContainerRef}
        onJumpToMessage={jumpToMessage}
      />
      <CognitiveNavigator
        messages={messages}
        nodes={conceptNodes}
        scrollContainerRef={scrollContainerRef}
        contentStackRef={contentStackRef}
        onJumpToMessage={jumpToMessage}
      />
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onMouseUp={updateQuoteFromSelection}
        onTouchEnd={updateQuoteFromSelection}
        className="flex-1 overflow-y-auto px-4 pt-6 pb-36"
      >
        <div
          ref={contentStackRef}
          className="relative mx-auto flex w-full max-w-4xl flex-col gap-6 md:pr-16"
        >
        {(() => {
          const startIndex = showAllMessages
            ? 0
            : Math.max(0, messages.length - INITIAL_TAIL_COUNT);
          const visibleMessages =
            startIndex === 0 ? messages : messages.slice(startIndex);
          return visibleMessages.map((message, offset) => {
            const index = startIndex + offset;
            const isLastAssistant =
              index === messages.length - 1 &&
              message.role === "assistant" &&
              isBusy;
            return (
            <div
              key={message.id}
              className="animate-in fade-in-0 slide-in-from-bottom-1 duration-150"
              style={{
                contentVisibility: "auto",
                containIntrinsicSize: "auto 120px",
              }}
            >
              <MessageBubble
                message={message}
                meta={messageMetaById[message.id]}
                isStreaming={isLastAssistant}
                isBusy={isBusy}
                isLatestUserMessage={index === lastUserIndex}
                isLatestMessage={index === messages.length - 1}
                index={index}
                onRetry={onRetry}
                onRegenerate={onRegenerate}
                regenerateModels={regenerateModels}
                onEditPrompt={onEditPrompt}
                onSwitchBranch={onSwitchBranch}
                onContinue={onContinue}
                onFork={onFork}
                onOpenFilePreview={onOpenFilePreview}
              />
            </div>
          );
        });
        })()}

        {waitingForFirstAssistantChunk ? (
          <div className="pl-10">
            <StreamingIndicator />
          </div>
        ) : null}

        {status === "error" && lastMessage?.role === "user" ? (
          <div className="ml-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <span className="flex items-center gap-2">
              <AlertCircle className="size-3.5 shrink-0" />
              <span>{chatError || "Generation failed."}</span>
            </span>
            {onRetry ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onRetry()}
                className="gap-1 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <RotateCcw className="size-3" />
                Retry
              </Button>
            ) : null}
          </div>
        ) : null}

        {status === "ready" &&
        !isBusy &&
        suggestions.length > 0 &&
        onSelectSuggestion &&
        lastMessage?.role === "assistant" ? (
          <div className="space-y-2.5 pt-2">
            {suggestionLeadIn ? (
              <p className="text-xs font-medium text-muted-foreground">
                {suggestionLeadIn}
              </p>
            ) : null}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => onSelectSuggestion(suggestion)}
                  className="group/card flex min-h-[4.5rem] flex-col justify-between gap-2 rounded-xl border border-border/80 bg-card/70 p-3 text-left text-xs leading-snug text-foreground/90 transition-colors hover:border-primary/40 hover:bg-accent hover:text-foreground"
                >
                  <span>{suggestion}</span>
                  <CornerDownRight className="size-3.5 text-muted-foreground transition-transform group-hover/card:translate-x-0.5 group-hover/card:text-foreground" />
                </button>
              ))}
            </div>
          </div>
        ) : null}
        </div>
      </div>

      {quoteSelection ? (
        <div
          className="pointer-events-none absolute z-50 -translate-x-1/2"
          style={{ top: quoteSelection.top, left: quoteSelection.left }}
        >
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleQuoteClick}
            className="pointer-events-auto gap-1.5 rounded-full border border-border bg-popover/95 px-3 py-1 text-xs font-medium text-popover-foreground shadow-md backdrop-blur-xs hover:bg-accent"
          >
            <Quote className="size-3" />
            Quote
          </Button>
        </div>
      ) : null}

      {showScrollToBottom ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-32 z-20 px-4">
          <div className="mx-auto flex w-full max-w-4xl justify-end">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={scrollToBottom}
              aria-label="Scroll to bottom"
              title="Scroll to bottom"
              className="pointer-events-auto size-8 rounded-full border-border bg-card/95 text-muted-foreground shadow-md backdrop-blur-xs hover:bg-accent hover:text-foreground"
            >
              <ChevronDown className="size-4" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
});

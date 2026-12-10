"use client";

import type { ChatStatus, UIMessage } from "ai";
import {
  AlertCircle,
  ArrowRight,
  Boxes,
  ChevronDown,
  Flame,
  Copy,
  Quote as QuoteIcon,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/config/constants";
import type { PreviewAttachment } from "@/lib/chat/attached-files";
import type { SerializedModel } from "@/types/ollama";
import { MessageBubble, type MessageDisplayMeta } from "./message-bubble";
import { StreamingIndicator } from "./streaming-indicator";

const STARTER_PROMPTS = [
  "Explain how local quantization (Q4_K_M vs Q8_0) affects reasoning quality.",
  "Write a clean TypeScript helper to retry an async fetch with exponential backoff.",
  "Review the trade-offs between SQLite WAL mode and Postgres for single-user apps.",
];

interface MessageListProps {
  messages: UIMessage[];
  status: ChatStatus;
  isRecoveringStream?: boolean;
  chatError?: string | null;
  selectedModel: string;
  availableModels: SerializedModel[];
  messageMetaById: Record<string, MessageDisplayMeta>;
  onSelectPrompt: (prompt: string) => void;
  onQuoteSelection: (text: string) => void;
  onRetry?: (messageId?: string) => void;
  onRegenerate?: (messageId: string) => void;
  onEditPrompt?: (messageId: string, text: string, index: number) => void;
  onSwitchBranch?: (targetMessageId: string) => void;
  onContinue?: (messageId: string) => void;
  onOpenFilePreview?: (file: PreviewAttachment) => void;
}

export function MessageList({
  messages,
  status,
  isRecoveringStream = false,
  chatError,
  selectedModel,
  availableModels,
  messageMetaById,
  onSelectPrompt,
  onQuoteSelection,
  onRetry,
  onRegenerate,
  onEditPrompt,
  onSwitchBranch,
  onContinue,
  onOpenFilePreview,
}: MessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [selectionAction, setSelectionAction] = useState<{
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

  function updateSelectionAction() {
    const container = scrollContainerRef.current;
    const selection = window.getSelection();
    const text = selection?.toString().trim();
    if (!container || !selection || !text || selection.rangeCount === 0) {
      setSelectionAction(null);
      return;
    }

    const range = selection.getRangeAt(0);
    const anchor =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    if (range.collapsed || !anchor || !container.contains(anchor)) {
      setSelectionAction(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setSelectionAction(null);
      return;
    }

    const center = rect.left + rect.width / 2;
    const top = rect.top >= 56 ? rect.top - 48 : rect.bottom + 8;
    setSelectionAction({
      text,
      top: Math.max(8, top),
      left: Math.max(120, Math.min(window.innerWidth - 120, center)),
    });
  }

  function clearSelectionAction() {
    setSelectionAction(null);
    window.getSelection()?.removeAllRanges();
  }

  function handleQuoteSelection() {
    if (!selectionAction) return;
    onQuoteSelection(selectionAction.text);
    clearSelectionAction();
  }

  function handleCopySelection() {
    if (!selectionAction) return;
    void navigator.clipboard.writeText(selectionAction.text).catch(() => {});
    clearSelectionAction();
  }

  useEffect(() => {
    if (!selectionAction) return;
    const selectedText = selectionAction.text;

    function handleQuoteShortcut(event: KeyboardEvent) {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        (event.key === "." || event.code === "Period")
      ) {
        event.preventDefault();
        onQuoteSelection(selectedText);
        setSelectionAction(null);
        window.getSelection()?.removeAllRanges();
      }
    }

    window.addEventListener("keydown", handleQuoteShortcut);
    return () => window.removeEventListener("keydown", handleQuoteShortcut);
  }, [selectionAction, onQuoteSelection]);

  function handleScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
    setSelectionAction(null);
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 80;
    setShowScrollToBottom(distanceFromBottom > 120);
  }

  function scrollToBottom() {
    const el = scrollContainerRef.current;
    if (!el) return;
    stickToBottomRef.current = true;
    setShowScrollToBottom(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "instant" });
  }, [messages, status]);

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
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onMouseUp={updateSelectionAction}
        onKeyUp={updateSelectionAction}
        className="flex-1 overflow-y-auto px-4 pt-6 pb-36"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        {messages.map((message, index) => {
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
                onEditPrompt={onEditPrompt}
                onSwitchBranch={onSwitchBranch}
                onContinue={onContinue}
                onOpenFilePreview={onOpenFilePreview}
              />
            </div>
          );
        })}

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
        </div>
      </div>

      {selectionAction ? (
        <div
          role="toolbar"
          aria-label="Selected text actions"
          className="fixed z-50 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg"
          style={{ top: selectionAction.top, left: selectionAction.left }}
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleQuoteSelection}
            className="h-8 gap-2 px-2.5 text-xs"
          >
            <QuoteIcon className="size-3.5" />
            Quote
            <kbd className="ml-1 rounded border border-border/70 px-1 py-0.5 text-[9px] text-muted-foreground">
              Ctrl Shift .
            </kbd>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleCopySelection}
            className="h-8 gap-2 px-2.5 text-xs"
          >
            <Copy className="size-3.5" />
            Copy
          </Button>
        </div>
      ) : null}

      {showScrollToBottom ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-32 z-20 px-4">
          <div className="mx-auto flex w-full max-w-3xl justify-end">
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
}

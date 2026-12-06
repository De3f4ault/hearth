"use client";

import type { ChatStatus, UIMessage } from "ai";
import {
  AlertCircle,
  ArrowRight,
  Boxes,
  ChevronDown,
  Flame,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/config/constants";
import type { ParsedAttachedFile } from "@/lib/chat/attached-files";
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
  onRetry?: (messageId?: string) => void;
  onRegenerate?: (messageId: string) => void;
  onEditPrompt?: (messageId: string, text: string, index: number) => void;
  onSwitchBranch?: (targetMessageId: string) => void;
  onContinue?: (messageId: string) => void;
  onOpenFilePreview?: (file: ParsedAttachedFile) => void;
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

  const isBusy =
    status === "submitted" || status === "streaming" || isRecoveringStream;
  const lastMessage = messages[messages.length - 1];
  const lastUserIndex = messages.findLastIndex((m) => m.role === "user");
  const waitingForFirstAssistantChunk =
    status === "submitted" && lastMessage?.role === "user";

  function handleScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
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

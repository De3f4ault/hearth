"use client";

import { isReasoningUIPart, type UIMessage } from "ai";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Database,
  FileText,
  GitFork,
  Loader2,
  OctagonX,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Volume2,
} from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useProviderUsage } from "@/hooks/use-provider-usage";
import type { MessageTtsStatus } from "@/hooks/use-message-tts";
import { useThrottledValue } from "@/hooks/use-throttled-value";
import { extractMessageParts } from "@/lib/ai/stream";
import {
  formatAttachmentSize,
  parseUserMessageAttachments,
  type AttachedImagePreview,
  type PreviewAttachment,
} from "@/lib/chat/attached-files";
import type { MessageStatus } from "@/lib/generated/prisma/enums";
import { cn } from "@/lib/utils";
import type { ChatMessageMetadata, ConversationBranchInfo } from "@/types/chat";
import { MarkdownRenderer } from "./markdown-renderer";
import { StreamingIndicator } from "./streaming-indicator";
import { ThinkingBlock } from "./thinking-block";

const STALE_STREAMING_MS = 60_000;

type PromptDisplaySegment =
  | { kind: "text"; content: string }
  | { kind: "quote"; content: string };

function getPromptDisplaySegments(promptText: string): PromptDisplaySegment[] {
  const segments: PromptDisplaySegment[] = [];
  let lines: string[] = [];
  let currentIsQuote: boolean | null = null;

  function flushLines() {
    if (lines.length === 0 || currentIsQuote === null) return;
    const content = lines.join("\n");
    segments.push(
      currentIsQuote
        ? {
            kind: "quote",
            content: content
              .split("\n")
              .map((line) => line.replace(/^> ?/, ""))
              .join("\n"),
          }
        : { kind: "text", content }
    );
    lines = [];
  }

  for (const line of promptText.split("\n")) {
    const isQuote = /^> ?/.test(line);
    if (currentIsQuote !== null && isQuote !== currentIsQuote) {
      flushLines();
    }
    currentIsQuote = isQuote;
    lines.push(line);
  }
  flushLines();

  return segments;
}

export interface MessageDisplayMeta extends ChatMessageMetadata {
  updatedAt?: string;
}

interface BranchSwitcherProps {
  branchInfo: ConversationBranchInfo;
  disabled: boolean;
  onSwitch: (targetMessageId: string) => void;
}

function BranchSwitcher({
  branchInfo,
  disabled,
  onSwitch,
}: BranchSwitcherProps) {
  const { siblingIds, activeIndex, totalSiblings } = branchInfo;
  if (totalSiblings <= 1) return null;

  const canPrev = activeIndex > 0;
  const canNext = activeIndex < totalSiblings - 1;

  return (
    <div className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        disabled={disabled || !canPrev}
        onClick={() => onSwitch(siblingIds[activeIndex - 1])}
        aria-label="Previous version"
      >
        <ChevronLeft className="size-3" />
      </Button>
      <span className="min-w-7 text-center font-mono tabular-nums">
        {activeIndex + 1} / {totalSiblings}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        disabled={disabled || !canNext}
        onClick={() => onSwitch(siblingIds[activeIndex + 1])}
        aria-label="Next version"
      >
        <ChevronRight className="size-3" />
      </Button>
    </div>
  );
}

interface MessageBubbleProps {
  message: UIMessage;
  meta?: MessageDisplayMeta;
  isStreaming?: boolean;
  isBusy?: boolean;
  isLatestUserMessage?: boolean;
  isLatestMessage?: boolean;
  index?: number;
  ttsStatus?: MessageTtsStatus;
  onToggleTts?: (messageId: string) => void;
  onRetry?: (messageId: string) => void;
  onRegenerate?: (messageId: string, modelOverride?: string) => void;
  regenerateModels?: string[];
  onEditPrompt?: (messageId: string, text: string, index: number) => void;
  onSwitchBranch?: (targetMessageId: string) => void;
  onContinue?: (messageId: string) => void;
  onFork?: (messageId: string) => void;
  onOpenFilePreview?: (file: PreviewAttachment) => void;
  onOpenImageLightbox?: (images: AttachedImagePreview[], index: number) => void;
}

function MessageBubbleInner({
  message,
  meta,
  isStreaming = false,
  isBusy = false,
  isLatestUserMessage = false,
  isLatestMessage = false,
  index = 0,
  ttsStatus = "idle",
  onToggleTts,
  onRetry,
  onRegenerate,
  regenerateModels = [],
  onEditPrompt,
  onSwitchBranch,
  onContinue,
  onFork,
  onOpenFilePreview,
  onOpenImageLightbox,
}: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const [isPromptExpanded, setIsPromptExpanded] = useState(false);
  const promptContainerRef = useRef<HTMLDivElement | null>(null);
  const { usage } = useProviderUsage();

  useEffect(() => {
    if (!isLatestUserMessage) {
      setIsPromptExpanded(false);
    }
  }, [isLatestUserMessage]);

  useEffect(() => {
    if (!isPromptExpanded) return;
    const el = promptContainerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    let wasVisible = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) {
          wasVisible = true;
        } else if (wasVisible) {
          setIsPromptExpanded(false);
        }
      },
      { threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isPromptExpanded]);
  const { text, reasoning } = extractMessageParts(message.parts);
  const throttledText = useThrottledValue(text, 75, isStreaming);
  const hasReasoningParts = message.parts.some(isReasoningUIPart);
  const hasReasoning =
    hasReasoningParts && (reasoning.trim().length > 0 || isStreaming);
  const hasActiveReasoningStream = message.parts.some(
    (part) => isReasoningUIPart(part) && part.state === "streaming"
  );
  const isReasoningStreaming =
    hasReasoning && (hasActiveReasoningStream || (isStreaming && !text));
  const isUser = message.role === "user";

  // Client-side stale STREAMING heuristic (no DB write; server sweep is in instrumentation/layout):
  const effectiveStatus: MessageStatus | undefined =
    meta?.status === "STREAMING" &&
    !isStreaming &&
    meta.updatedAt &&
    Date.now() - new Date(meta.updatedAt).getTime() > STALE_STREAMING_MS
      ? "ABORTED"
      : meta?.status;

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function copyMessage() {
    if (!text) return;
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 1500);
  }

  if (isUser) {
    const imageParts = message.parts.filter(
      (part): part is { type: "file"; mediaType: string; url: string; filename?: string } =>
        part.type === "file" &&
        "mediaType" in part &&
        typeof part.mediaType === "string" &&
        part.mediaType.startsWith("image/") &&
        "url" in part &&
        typeof part.url === "string"
    );

    const imagePreviews: AttachedImagePreview[] = imageParts.map((part) => ({
      kind: "image",
      filename: part.filename ?? "Uploaded image",
      mediaType: part.mediaType,
      url: part.url,
    }));

    const { attachments, promptText } = parseUserMessageAttachments(text);
    const promptSegments = getPromptDisplaySegments(promptText);
    const isLongPrompt =
      promptText.length > 280 || promptText.split("\n").length > 4;

    return (
      <div
        data-message-id={message.id}
        className="group flex flex-col items-end gap-1.5"
      >
        {imagePreviews.length > 0 ? (
          <ScrollArea className="max-w-[85%] sm:max-w-[75%]">
            <div className="flex w-max flex-nowrap items-center justify-end gap-2 pb-2">
              {imagePreviews.map((img, idx) => (
                <button
                  key={`${img.filename}-${idx}`}
                  type="button"
                  onClick={() =>
                    onOpenImageLightbox
                      ? onOpenImageLightbox(imagePreviews, idx)
                      : onOpenFilePreview?.(img)
                  }
                  aria-label={`Preview ${img.filename}`}
                  title="Click to preview image"
                  className="group/image shrink-0 cursor-zoom-in rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={img.filename}
                    className="size-20 rounded-xl border border-border/60 object-cover shadow-xs transition-opacity group-hover/image:opacity-85 sm:size-24"
                  />
                </button>
              ))}
            </div>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
        ) : null}

        {attachments.length > 0 ? (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-2 sm:max-w-[75%]">
            {attachments.map((att, idx) => (
              <button
                key={`${att.filename}-${idx}`}
                type="button"
                onClick={() => onOpenFilePreview?.(att)}
                title="Open in side viewer"
                className="inline-flex min-h-14 max-w-56 items-center gap-2 rounded-xl border border-border/70 bg-card/80 px-3 py-2 text-left text-xs transition-colors hover:bg-accent"
              >
                <FileText className="size-4 shrink-0 text-sky-400" />
                <div className="min-w-0">
                  <p className="max-w-44 truncate font-medium leading-tight text-foreground">
                    {att.filename}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {att.lang.toUpperCase()} ·{" "}
                    {formatAttachmentSize(att.sizeBytes)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        ) : null}

        {promptText ? (
          <div
            ref={promptContainerRef}
            className="relative max-w-[85%] rounded-2xl bg-muted px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground sm:max-w-[75%]"
          >
            <div
              className={cn(
                isLongPrompt && !isPromptExpanded && "line-clamp-4 pr-6"
              )}
            >
              {promptSegments.map((segment, segmentIndex) =>
                segment.kind === "quote" ? (
                  <blockquote
                    key={`quote-${segmentIndex}`}
                    className="my-1 border-l-2 border-muted-foreground/40 pl-3 text-foreground/90"
                  >
                    {segment.content}
                  </blockquote>
                ) : (
                  <span key={`text-${segmentIndex}`}>
                    {segment.content}
                  </span>
                )
              )}
            </div>
            {isLongPrompt ? (
              <button
                type="button"
                onClick={() => setIsPromptExpanded((prev) => !prev)}
                aria-label={
                  isPromptExpanded ? "Collapse text" : "Expand text"
                }
                title={isPromptExpanded ? "Collapse text" : "Expand text"}
                className="mt-1 ml-auto flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground"
              >
                {isPromptExpanded ? (
                  <ChevronUp className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
          {meta?.branchInfo && onSwitchBranch ? (
            <BranchSwitcher
              branchInfo={meta.branchInfo}
              disabled={isBusy}
              onSwitch={onSwitchBranch}
            />
          ) : null}

          <div className="flex items-center gap-0.5 opacity-100 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => void copyMessage()}
              aria-label="Copy prompt"
            >
              {copied ? (
                <Check className="size-3" />
              ) : (
                <Copy className="size-3" />
              )}
            </Button>
            {onEditPrompt ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={isBusy}
                onClick={() => onEditPrompt(message.id, text, index)}
                aria-label="Edit prompt"
              >
                <Pencil className="size-3" />
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const isError = effectiveStatus === "ERROR";
  const isAborted = effectiveStatus === "ABORTED";

  return (
    <div data-message-id={message.id} className="group">
      <div
        className={cn(
          "min-w-0 flex-1 space-y-2 rounded-xl px-1 py-0.5",
          isError &&
            "rounded-lg border border-destructive/40 bg-destructive/5 p-3"
        )}
      >
        {hasReasoning ? (
          <ThinkingBlock
            reasoning={reasoning}
            durationMs={meta?.reasoningDurationMs}
            isReasoningStreaming={isReasoningStreaming}
            hasText={text.length > 0}
            isAborted={isAborted}
          />
        ) : null}

        {text ? (
          <MarkdownRenderer content={throttledText} isStreaming={isStreaming} />
        ) : hasReasoning ? null : isStreaming ? (
          <StreamingIndicator />
        ) : isError ? null : (
          <p className="text-sm italic text-muted-foreground">
            (Empty response)
          </p>
        )}

        {isError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
            <span className="flex items-center gap-2">
              <AlertCircle className="size-3.5 shrink-0" />
              <span>{meta?.errorMessage || "Generation failed."}</span>
            </span>
            {onRetry && !isStreaming ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onRetry(message.id)}
                className="gap-1 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <RotateCcw className="size-3" />
                Retry
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-muted-foreground">
          {meta?.model ? <span>{meta.model}</span> : null}

          {isAborted ? (
            <Badge
              variant="outline"
              className="h-5 gap-1 px-1.5 text-[10px] font-normal text-amber-600 dark:text-amber-400"
            >
              <OctagonX className="size-2.5" />
              {meta?.stopReason ? `Stopped · ${meta.stopReason}` : "Stopped"}
            </Badge>
          ) : null}

          {isError ? (
            <Badge
              variant="destructive"
              className="h-5 gap-1 px-1.5 text-[10px] font-normal"
            >
              Error
            </Badge>
          ) : null}

          {meta?.promptTokens !== null &&
          meta?.promptTokens !== undefined &&
          meta?.completionTokens !== null &&
          meta?.completionTokens !== undefined ? (
            <span>
              {meta.promptTokens} in · {meta.completionTokens} out
            </span>
          ) : null}

          {meta?.branchInfo && onSwitchBranch ? (
            <BranchSwitcher
              branchInfo={meta.branchInfo}
              disabled={isBusy}
              onSwitch={onSwitchBranch}
            />
          ) : null}

          {text && !isStreaming ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => void copyMessage()}
              className="opacity-100 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:opacity-100"
              aria-label="Copy message"
            >
              {copied ? (
                <Check className="size-3" />
              ) : (
                <Copy className="size-3" />
              )}
            </Button>
          ) : null}

          {!isStreaming &&
          effectiveStatus === "COMPLETE" &&
          text.trim().length > 0 &&
          onToggleTts ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={ttsStatus === "loading"}
              onClick={() => onToggleTts(message.id)}
              className={cn(
                "transition-opacity",
                ttsStatus === "idle"
                  ? "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:opacity-100"
                  : "opacity-100 text-foreground"
              )}
              aria-label={
                ttsStatus === "loading"
                  ? "Synthesizing audio"
                  : ttsStatus === "playing"
                    ? "Pause read aloud"
                    : ttsStatus === "paused"
                      ? "Resume read aloud"
                      : "Read message aloud"
              }
              title={
                ttsStatus === "loading"
                  ? "Synthesizing…"
                  : ttsStatus === "playing"
                    ? "Pause"
                    : ttsStatus === "paused"
                      ? "Resume"
                      : "Read aloud"
              }
            >
              {ttsStatus === "loading" ? (
                <Loader2 className="size-3 animate-spin" />
              ) : ttsStatus === "playing" ? (
                <Pause className="size-3" />
              ) : ttsStatus === "paused" ? (
                <Play className="size-3 fill-current" />
              ) : (
                <Volume2 className="size-3" />
              )}
            </Button>
          ) : null}

          {isLatestMessage &&
          !isStreaming &&
          (isAborted || meta?.finishReason === "length") &&
          onContinue ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={isBusy}
              onClick={() => onContinue(message.id)}
              aria-label="Continue generation"
              className="h-6 gap-1 rounded-full px-2.5 text-[11px]"
            >
              <Play className="size-2.5 fill-current" />
              <span>Continue</span>
            </Button>
          ) : null}

          {!isError && !isStreaming && onRegenerate ? (
            <div className="inline-flex items-center">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={isBusy}
                onClick={() => onRegenerate(message.id)}
                className="opacity-100 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:opacity-100"
                aria-label="Regenerate response"
              >
                <RotateCcw className="size-3" />
              </Button>
              {regenerateModels.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    disabled={isBusy}
                    className="inline-flex size-5 items-center justify-center rounded text-muted-foreground opacity-100 transition-opacity hover:bg-accent hover:text-foreground focus:outline-none disabled:pointer-events-none disabled:opacity-50 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:opacity-100"
                    aria-label="Regenerate with another model"
                    title="Regenerate with model"
                  >
                    <ChevronDown className="size-3" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    side="top"
                    className="min-w-48 rounded-xl p-1 text-xs"
                  >
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                        Regenerate with…
                      </DropdownMenuLabel>
                      <DropdownMenuItem onClick={() => onRegenerate(message.id)}>
                        Current Model
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {regenerateModels.slice(0, 3).map((modelName) => (
                        <DropdownMenuItem
                          key={modelName}
                          onClick={() => onRegenerate(message.id, modelName)}
                          className="font-mono text-[11px]"
                        >
                          <span className="truncate">{modelName}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          ) : null}

          {!isStreaming && onFork ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={isBusy}
              onClick={() => onFork(message.id)}
              className="opacity-100 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:opacity-100"
              aria-label="Fork from here"
              title="Fork conversation from this message"
            >
              <GitFork className="size-3" />
            </Button>
          ) : null}

          {!isStreaming ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="inline-flex size-6 items-center justify-center rounded text-muted-foreground opacity-100 transition-opacity hover:bg-accent hover:text-foreground focus:outline-none [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:opacity-100"
                aria-label="Message usage details"
                title="Token & quota usage"
              >
                <Database className="size-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                side="top"
                className="w-64 rounded-xl p-3 text-xs"
              >
                <p className="mb-2 font-medium text-foreground">
                  Usage &amp; Quota
                </p>
                <div className="space-y-1.5 text-muted-foreground">
                  <div className="flex justify-between">
                    <span>Model</span>
                    <span className="max-w-36 truncate font-mono text-foreground">
                      {meta?.model ?? "Unknown"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Input tokens</span>
                    <span className="font-mono text-foreground tabular-nums">
                      {meta?.promptTokens ?? "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Output tokens</span>
                    <span className="font-mono text-foreground tabular-nums">
                      {meta?.completionTokens ?? "—"}
                    </span>
                  </div>
                  {meta?.promptTokens != null &&
                  meta?.completionTokens != null ? (
                    <div className="flex justify-between border-t border-border/60 pt-1">
                      <span>Total</span>
                      <span className="font-mono font-medium text-foreground tabular-nums">
                        {meta.promptTokens + meta.completionTokens}
                      </span>
                    </div>
                  ) : null}
                  {(() => {
                    const groq = usage.find((u) => u.provider === "groq");
                    const openrouter = usage.find(
                      (u) => u.provider === "openrouter"
                    );
                    if (!groq && !openrouter) return null;
                    return (
                      <div className="mt-2 space-y-1 border-t border-border/60 pt-2 text-[11px]">
                        {groq && groq.remainingRequests !== null ? (
                          <div className="flex justify-between">
                            <span>Groq quota</span>
                            <span className="font-mono text-foreground">
                              ~{groq.remainingRequests} req left
                            </span>
                          </div>
                        ) : null}
                        {openrouter && openrouter.limitRemaining !== null ? (
                          <div className="flex justify-between">
                            <span>OpenRouter</span>
                            <span className="font-mono text-foreground">
                              ${openrouter.limitRemaining.toFixed(2)} left
                            </span>
                          </div>
                        ) : null}
                      </div>
                    );
                  })()}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function arePropsEqual(
  prev: MessageBubbleProps,
  next: MessageBubbleProps
): boolean {
  return (
    prev.message.id === next.message.id &&
    prev.message.parts === next.message.parts &&
    prev.meta === next.meta &&
    prev.isStreaming === next.isStreaming &&
    prev.isBusy === next.isBusy &&
    prev.isLatestUserMessage === next.isLatestUserMessage &&
    prev.isLatestMessage === next.isLatestMessage &&
    prev.ttsStatus === next.ttsStatus &&
    prev.onToggleTts === next.onToggleTts &&
    prev.onRetry === next.onRetry &&
    prev.onRegenerate === next.onRegenerate &&
    prev.regenerateModels === next.regenerateModels &&
    prev.onEditPrompt === next.onEditPrompt &&
    prev.onSwitchBranch === next.onSwitchBranch &&
    prev.onContinue === next.onContinue &&
    prev.onFork === next.onFork &&
    prev.onOpenFilePreview === next.onOpenFilePreview &&
    prev.onOpenImageLightbox === next.onOpenImageLightbox
  );
}

export const MessageBubble = memo(MessageBubbleInner, arePropsEqual);

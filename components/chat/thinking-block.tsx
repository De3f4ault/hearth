"use client";

import { Brain, ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { MarkdownRenderer } from "./markdown-renderer";

export function cleanReasoningText(raw: string): string {
  return raw
    .replace(/^<think>\s*/i, "")
    .replace(/<\/think>\s*$/i, "")
    .trim();
}

export function formatThinkingDuration(
  ms: number | null | undefined
): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return "Thought process";
  }
  if (ms < 1000) {
    return "Thought for <1s";
  }
  if (ms < 60_000) {
    return `Thought for ${Math.round(ms / 1000)}s`;
  }
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  if (seconds === 60) {
    return `Thought for ${minutes + 1}m 0s`;
  }
  return `Thought for ${minutes}m ${seconds}s`;
}

interface ThinkingBlockProps {
  reasoning: string;
  durationMs?: number | null;
  isReasoningStreaming: boolean;
  hasText: boolean;
  isAborted: boolean;
}

export function ThinkingBlock({
  reasoning,
  durationMs,
  isReasoningStreaming,
  hasText,
  isAborted,
}: ThinkingBlockProps) {
  const cleaned = cleanReasoningText(reasoning);

  const [isOpen, setIsOpen] = useState(
    () => isReasoningStreaming || (isAborted && !hasText)
  );
  const [clientDurationMs, setClientDurationMs] = useState<number | null>(null);

  const startedAtRef = useRef<number | null>(
    isReasoningStreaming ? Date.now() : null
  );
  const wasStreamingRef = useRef(isReasoningStreaming);
  const userOpenedRef = useRef(false);
  const autoCollapsedRef = useRef(false);

  useEffect(() => {
    if (isReasoningStreaming && startedAtRef.current === null) {
      startedAtRef.current = Date.now();
    }

    if (wasStreamingRef.current && !isReasoningStreaming) {
      if (startedAtRef.current !== null) {
        setClientDurationMs(Date.now() - startedAtRef.current);
        startedAtRef.current = null;
      }

      if (hasText && !userOpenedRef.current && !autoCollapsedRef.current) {
        autoCollapsedRef.current = true;
        setIsOpen(false);
      } else if (isAborted && !hasText) {
        setIsOpen(true);
      }
    } else if (
      !isReasoningStreaming &&
      hasText &&
      !userOpenedRef.current &&
      !autoCollapsedRef.current &&
      durationMs === undefined
    ) {
      // Handles the case where text starts before the effect observed the initial streaming edge.
      if (startedAtRef.current !== null) {
        setClientDurationMs(Date.now() - startedAtRef.current);
        startedAtRef.current = null;
      }
      autoCollapsedRef.current = true;
      setIsOpen(false);
    }

    wasStreamingRef.current = isReasoningStreaming;
  }, [isReasoningStreaming, hasText, isAborted, durationMs]);

  function handleToggle() {
    const next = !isOpen;
    if (isReasoningStreaming) {
      userOpenedRef.current = next;
    }
    setIsOpen(next);
  }

  const effectiveDurationMs =
    durationMs !== null && durationMs !== undefined
      ? durationMs
      : clientDurationMs;

  const baseLabel = isReasoningStreaming
    ? "Thinking…"
    : formatThinkingDuration(effectiveDurationMs);
  const headerLabel =
    !isReasoningStreaming && isAborted && !hasText
      ? `${baseLabel} (partial)`
      : baseLabel;

  if (cleaned.length === 0 && !isReasoningStreaming) {
    return null;
  }

  return (
    <div className="my-0.5">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isOpen}
        className={cn(
          "inline-flex items-center gap-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground select-none",
          isReasoningStreaming && "animate-pulse"
        )}
      >
        <Brain className="size-3.5 shrink-0" />
        <span>{headerLabel}</span>
        {isOpen ? (
          <ChevronDown className="size-3.5 shrink-0" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0" />
        )}
      </button>

      {isOpen && cleaned.length > 0 ? (
        <div className="mt-1.5 mb-2 border-l-2 border-border/70 pl-3">
          <MarkdownRenderer
            content={cleaned}
            isStreaming={isReasoningStreaming}
            dimmed
          />
        </div>
      ) : null}
    </div>
  );
}

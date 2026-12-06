"use client";

import { createContext, memo, useContext, useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { CodeBlock, type CodeBlockProps } from "./code-block";

interface MarkdownRenderContextValue {
  isStreaming: boolean;
  unclosedMermaidCode: string | null;
  dimmed: boolean;
}

const MarkdownRenderContext = createContext<MarkdownRenderContextValue>({
  isStreaming: false,
  unclosedMermaidCode: null,
  dimmed: false,
});

function ContextAwareCodeBlock(props: CodeBlockProps) {
  const ctx = useContext(MarkdownRenderContext);
  return (
    <CodeBlock
      {...props}
      isStreaming={ctx.isStreaming}
      unclosedMermaidCode={ctx.unclosedMermaidCode}
      dimmed={ctx.dimmed}
    />
  );
}

const MARKDOWN_COMPONENTS: Components = {
  code: ContextAwareCodeBlock,
};

/**
 * Detects if a streaming markdown string ends inside an unclosed ```mermaid
 * fenced block, returning its inner text so MermaidBlock can hold off rendering
 * until the closing ``` arrives.
 */
function getTrailingUnclosedMermaidCode(markdown: string): string | null {
  const fenceRegex = /(^|\n)```([^\n]*)\n/g;
  const matches = [...markdown.matchAll(fenceRegex)];
  if (matches.length % 2 === 0) {
    return null;
  }

  const last = matches[matches.length - 1];
  const lang = (last[2] ?? "").trim().toLowerCase();
  if (lang !== "mermaid") {
    return null;
  }

  const startIndex = (last.index ?? 0) + last[0].length;
  return markdown.slice(startIndex);
}

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
  dimmed?: boolean;
}

function MarkdownRendererInner({
  content,
  isStreaming = false,
  dimmed = false,
}: MarkdownRendererProps) {
  const unclosedMermaidCode = isStreaming
    ? getTrailingUnclosedMermaidCode(content)
    : null;

  const ctxValue = useMemo<MarkdownRenderContextValue>(
    () => ({ isStreaming, unclosedMermaidCode, dimmed }),
    [isStreaming, unclosedMermaidCode, dimmed]
  );

  return (
    <div
      className={cn(
        "prose prose-sm prose-neutral max-w-none dark:prose-invert prose-pre:m-0 prose-pre:bg-transparent prose-pre:p-0",
        dimmed &&
          "text-[13px] leading-relaxed text-muted-foreground/85 prose-p:my-1.5 prose-p:text-muted-foreground/85 prose-li:text-muted-foreground/85 prose-strong:text-muted-foreground prose-code:text-muted-foreground prose-headings:text-muted-foreground"
      )}
    >
      <MarkdownRenderContext.Provider value={ctxValue}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={MARKDOWN_COMPONENTS}
        >
          {content}
        </ReactMarkdown>
      </MarkdownRenderContext.Provider>
    </div>
  );
}

export const MarkdownRenderer = memo(MarkdownRendererInner);

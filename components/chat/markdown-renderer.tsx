"use client";

import {
  createContext,
  memo,
  useContext,
  useMemo,
  type ComponentPropsWithoutRef,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { rehypeKatexCached } from "@/lib/chat/rehype-katex-cached";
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

type KatexSpanProps = ComponentPropsWithoutRef<"span"> & {
  "data-katex-html"?: string;
  "data-katex-display"?: string;
};

function KatexSpan({
  "data-katex-html": katexHtml,
  "data-katex-display": katexDisplay,
  ...props
}: KatexSpanProps) {
  if (typeof katexHtml === "string") {
    return (
      <span
        {...props}
        className={
          katexDisplay === "true" ? "block w-full overflow-x-auto" : undefined
        }
        dangerouslySetInnerHTML={{ __html: katexHtml }}
      />
    );
  }
  return <span {...props} />;
}

const MARKDOWN_COMPONENTS: Components = {
  code: ContextAwareCodeBlock,
  span: KatexSpan,
};

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [rehypeKatexCached];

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

/**
 * Splits a streaming markdown string if it ends inside an unclosed `$$` or `$`
 * math expression so KaTeX is not invoked on partial tokens.
 * Ignores escaped dollars (`\$`), fenced code blocks (``` / ~~~), and inline code (`...`).
 */
export function splitTrailingUnclosedMath(markdown: string): {
  stableMarkdown: string;
  unclosedMathTail: string | null;
} {
  let i = 0;
  const len = markdown.length;
  let openDisplayStart: number | null = null;
  let openInlineStart: number | null = null;

  while (i < len) {
    const ch = markdown[i];

    // Skip escaped characters (e.g. \$)
    if (ch === "\\") {
      i += 2;
      continue;
    }

    // Fenced code block at start of line (``` or ~~~)
    if (
      (i === 0 || markdown[i - 1] === "\n") &&
      (markdown.startsWith("```", i) || markdown.startsWith("~~~", i))
    ) {
      const fence = markdown.slice(i, i + 3);
      const lineEnd = markdown.indexOf("\n", i + 3);
      if (lineEnd === -1) {
        return { stableMarkdown: markdown, unclosedMathTail: null };
      }
      const closeIdx = markdown.indexOf(`\n${fence}`, lineEnd);
      if (closeIdx === -1) {
        return { stableMarkdown: markdown, unclosedMathTail: null };
      }
      const afterClose = markdown.indexOf("\n", closeIdx + 4);
      i = afterClose === -1 ? len : afterClose + 1;
      continue;
    }

    // Inline code span (`...` or ``...``) when not inside math
    if (ch === "`" && openDisplayStart === null && openInlineStart === null) {
      let tickCount = 1;
      while (i + tickCount < len && markdown[i + tickCount] === "`") {
        tickCount += 1;
      }
      const closer = "`".repeat(tickCount);
      const closeIdx = markdown.indexOf(closer, i + tickCount);
      if (closeIdx === -1) {
        return { stableMarkdown: markdown, unclosedMathTail: null };
      }
      i = closeIdx + tickCount;
      continue;
    }

    // Inline math cannot span blank lines
    if (ch === "\n" && markdown[i + 1] === "\n" && openInlineStart !== null) {
      openInlineStart = null;
      i += 2;
      continue;
    }

    if (ch === "$") {
      if (markdown[i + 1] === "$") {
        if (openDisplayStart === null) {
          openDisplayStart = i;
          openInlineStart = null;
        } else {
          openDisplayStart = null;
        }
        i += 2;
        continue;
      }

      if (openDisplayStart === null) {
        openInlineStart = openInlineStart === null ? i : null;
      }
      i += 1;
      continue;
    }

    i += 1;
  }

  const splitIndex = openDisplayStart ?? openInlineStart;
  if (splitIndex === null) {
    return { stableMarkdown: markdown, unclosedMathTail: null };
  }

  return {
    stableMarkdown: markdown.slice(0, splitIndex),
    unclosedMathTail: markdown.slice(splitIndex),
  };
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

  const { stableMarkdown, unclosedMathTail } = isStreaming
    ? splitTrailingUnclosedMath(content)
    : { stableMarkdown: content, unclosedMathTail: null };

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
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          components={MARKDOWN_COMPONENTS}
        >
          {stableMarkdown}
        </ReactMarkdown>
      </MarkdownRenderContext.Provider>
      {unclosedMathTail ? (
        <span className="font-mono text-xs whitespace-pre-wrap text-muted-foreground">
          {unclosedMathTail}
        </span>
      ) : null}
    </div>
  );
}

export const MarkdownRenderer = memo(MarkdownRendererInner);

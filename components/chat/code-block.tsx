"use client";

import { Check, Copy } from "lucide-react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import {
  oneDark,
  oneLight,
} from "react-syntax-highlighter/dist/esm/styles/prism";
import { cn } from "@/lib/utils";

const SyntaxHighlighter = dynamic(
  () => import("react-syntax-highlighter").then((m) => m.PrismAsyncLight),
  { ssr: false }
);

const MermaidBlock = dynamic(
  () => import("./mermaid-block").then((m) => m.MermaidBlock),
  { ssr: false }
);

export interface CodeBlockProps extends ComponentPropsWithoutRef<"code"> {
  isStreaming?: boolean;
  unclosedMermaidCode?: string | null;
  dimmed?: boolean;
}

export function CodeBlock({
  className,
  children,
  isStreaming = false,
  unclosedMermaidCode = null,
  dimmed = false,
  ...props
}: CodeBlockProps) {
  const { resolvedTheme } = useTheme();
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  const raw = String(children ?? "").replace(/\n$/, "");
  const isBlock = Boolean(className?.includes("language-")) || raw.includes("\n");

  if (!isBlock) {
    return (
      <code
        className={cn(
          "rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]",
          className
        )}
        {...props}
      >
        {children}
      </code>
    );
  }

  const languageMatch = className?.match(/language-([^\s]+)/);
  const language = languageMatch?.[1] ?? "text";

  if (language.toLowerCase() === "mermaid") {
    const isUnclosed =
      Boolean(isStreaming) &&
      unclosedMermaidCode !== null &&
      raw === unclosedMermaidCode.replace(/\n$/, "");
    return (
      <MermaidBlock
        code={raw}
        isStreaming={isStreaming}
        isUnclosed={isUnclosed}
        dimmed={dimmed}
      />
    );
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(raw).catch(() => {});
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 1500);
  }

  const style = resolvedTheme === "dark" ? oneDark : oneLight;

  return (
    <div
      className={cn(
        "group/code relative my-3 overflow-hidden rounded-lg border border-border bg-muted/60",
        dimmed && "opacity-80"
      )}
    >
      <div className="flex items-center justify-between border-b border-border bg-muted/80 px-3 py-1 text-[11px] text-muted-foreground">
        <span className="font-mono">{language}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-background hover:text-foreground"
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <div className="overflow-x-auto">
        <SyntaxHighlighter
          language={language}
          style={style}
          PreTag="div"
          customStyle={{
            margin: 0,
            padding: "0.75rem",
            background: "transparent",
            fontSize: "0.75rem",
            lineHeight: "1.6",
          }}
          codeTagProps={{
            style: {
              background: "transparent",
              fontFamily: "var(--font-mono)",
            },
          }}
        >
          {raw}
        </SyntaxHighlighter>
      </div>
    </div>
  );
}

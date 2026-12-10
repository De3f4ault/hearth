"use client";

import { Check, Code2, Copy, Eye, FileImage, FileText, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import {
  oneDark,
  oneLight,
} from "react-syntax-highlighter/dist/esm/styles/prism";
import { Button } from "@/components/ui/button";
import {
  formatAttachmentSize,
  type PreviewAttachment,
} from "@/lib/chat/attached-files";
import { cn } from "@/lib/utils";
import { MarkdownRenderer } from "./markdown-renderer";

const SyntaxHighlighter = dynamic(
  () => import("react-syntax-highlighter").then((m) => m.PrismAsyncLight),
  { ssr: false }
);

interface FilePreviewPanelProps {
  file: PreviewAttachment;
  onClose: () => void;
}

const MIN_WIDTH = 320;
const MAX_WIDTH = 760;
const DEFAULT_WIDTH = 460;

function isMarkdownCandidate(
  file: Exclude<PreviewAttachment, { kind: "image" }>
): boolean {
  const lower = file.filename.toLowerCase();
  if (
    lower.endsWith(".md") ||
    lower.endsWith(".markdown") ||
    file.lang === "markdown" ||
    file.lang === "md"
  ) {
    return true;
  }
  if (file.kind === "pasted") {
    return /(^|\n)(#{1,6}\s|[-*]\s|\*\*|```)/.test(file.content);
  }
  return false;
}

export function FilePreviewPanel({ file, onClose }: FilePreviewPanelProps) {
  const isImage = file.kind === "image";
  const markdownCapable = !isImage && isMarkdownCandidate(file);
  const { resolvedTheme } = useTheme();
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const [copied, setCopied] = useState(false);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const isResizingRef = useRef(false);

  useEffect(() => {
    function handleMouseMove(e: MouseEvent) {
      if (!isResizingRef.current) return;
      const nextWidth = Math.min(
        MAX_WIDTH,
        Math.max(MIN_WIDTH, window.innerWidth - e.clientX)
      );
      setWidth(nextWidth);
    }

    function handleMouseUp() {
      if (!isResizingRef.current) return;
      isResizingRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  function startResize() {
    isResizingRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function handleCopy() {
    if (file.kind === "image") return;
    await navigator.clipboard.writeText(file.content);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 1500);
  }

  const syntaxTheme = resolvedTheme === "light" ? oneLight : oneDark;

  return (
    <aside
      style={{ width }}
      className="animate-in fade-in-0 slide-in-from-right-4 duration-150 relative flex h-full max-w-full shrink-0 flex-col border-l border-border/40 bg-background"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize side viewer"
        onMouseDown={startResize}
        className="group absolute inset-y-0 -left-1 z-20 flex w-2 cursor-col-resize items-center justify-center"
      >
        <div className="h-8 w-1 rounded-full bg-border/60 transition-colors group-hover:bg-foreground/40" />
      </div>

      <div className="flex items-center justify-between gap-2 border-b border-border/40 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {isImage ? (
            <FileImage className="size-4 shrink-0 text-sky-400" />
          ) : (
            <FileText className="size-4 shrink-0 text-sky-400" />
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{file.filename}</p>
            <p className="text-[11px] text-muted-foreground">
              {isImage
                ? file.mediaType
                : `${file.lang.toUpperCase()} · ${formatAttachmentSize(file.sizeBytes)}`}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!isImage ? (
            <>
              <div className="flex items-center rounded-lg border border-border/40 bg-muted/30 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setViewMode("rendered")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition-colors",
                    viewMode === "rendered"
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  title="Rendered view"
                >
                  <Eye className="size-3" />
                  <span>{markdownCapable ? "Preview" : "Code"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("raw")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition-colors",
                    viewMode === "raw"
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  title="Raw text"
                >
                  <Code2 className="size-3" />
                  <span>Raw</span>
                </button>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => void handleCopy()}
                aria-label="Copy file content"
                title="Copy content"
              >
                {copied ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </Button>
            </>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            aria-label="Close side viewer"
            title="Close"
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {isImage ? (
          <div className="flex min-h-full items-center justify-center rounded-xl bg-muted/20 p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={file.url}
              alt={file.filename}
              className="max-h-[calc(100vh-8rem)] max-w-full rounded-lg object-contain"
            />
          </div>
        ) : viewMode === "raw" ? (
          <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-foreground">
            {file.content}
          </pre>
        ) : markdownCapable ? (
          <MarkdownRenderer content={file.content} />
        ) : (
          <SyntaxHighlighter
            language={file.lang || "text"}
            style={syntaxTheme}
            wrapLongLines
            customStyle={{
              margin: 0,
              padding: 0,
              background: "transparent",
              fontSize: "0.78rem",
              lineHeight: "1.6",
            }}
            codeTagProps={{
              style: { background: "transparent" },
            }}
          >
            {file.content}
          </SyntaxHighlighter>
        )}
      </div>
    </aside>
  );
}

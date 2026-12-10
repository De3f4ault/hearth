"use client";

import { AlertCircle, Check, Code2, Copy, Eye } from "lucide-react";
import { useTheme } from "next-themes";
import { memo, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface MermaidBlockProps {
  code: string;
  isStreaming?: boolean;
  isUnclosed?: boolean;
  dimmed?: boolean;
}

const MAX_MERMAID_CACHE = 50;
const svgCache = new Map<string, string>();

function getCachedSvg(key: string): string | undefined {
  const hit = svgCache.get(key);
  if (hit !== undefined) {
    // Refresh recency for LRU eviction
    svgCache.delete(key);
    svgCache.set(key, hit);
  }
  return hit;
}

function cacheSvg(key: string, svg: string) {
  if (svgCache.has(key)) {
    svgCache.delete(key);
  } else if (svgCache.size >= MAX_MERMAID_CACHE) {
    const firstKey = svgCache.keys().next().value;
    if (firstKey) svgCache.delete(firstKey);
  }
  svgCache.set(key, svg);
}

// Mermaid v12 uses shared global state and injects temporary DOM nodes during
// render(), so concurrent calls from multiple MermaidBlocks can collide and
// leak stray SVG fragments into document.body. Serialize all renders through a
// module-level promise queue with a unique ID and offscreen container per call.
let renderQueue: Promise<void> = Promise.resolve();
let renderSeq = 0;

function enqueueMermaidRender<T>(task: () => Promise<T>): Promise<T> {
  const next = renderQueue.then(task, task);
  renderQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function MermaidBlockInner({
  code,
  isStreaming = false,
  isUnclosed = false,
  dimmed = false,
}: MermaidBlockProps) {
  const { resolvedTheme } = useTheme();
  const rawReactId = useId();
  const renderId = `mermaid-${rawReactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const cacheKey = `${resolvedTheme ?? "dark"}:${code}`;

  const [svg, setSvg] = useState<string | null>(
    () => getCachedSvg(cacheKey) ?? null
  );
  const [renderError, setRenderError] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);

  const waitingForFenceClose = Boolean(isStreaming && isUnclosed);

  useEffect(() => {
    if (!code.trim() || waitingForFenceClose) {
      return;
    }

    const cached = getCachedSvg(cacheKey);
    if (cached) {
      setSvg(cached);
      setRenderError(null);
      return;
    }

    let cancelled = false;

    async function renderDiagram() {
      const uniqueId = `${renderId}-${++renderSeq}`;
      try {
        const renderedSvg = await enqueueMermaidRender(async () => {
          if (cancelled) return null;
          const mermaid = (await import("mermaid")).default;
          mermaid.initialize({
            startOnLoad: false,
            theme: resolvedTheme === "dark" ? "dark" : "default",
            securityLevel: "strict",
          });

          const container = document.createElement("div");
          container.style.position = "fixed";
          container.style.left = "-99999px";
          container.style.top = "0";
          container.style.width = "1200px";
          container.style.height = "800px";
          container.style.opacity = "0";
          container.style.pointerEvents = "none";
          document.body.appendChild(container);

          try {
            const { svg: out } = await mermaid.render(
              uniqueId,
              code,
              container
            );
            return out;
          } finally {
            container.remove();
            document.getElementById(uniqueId)?.remove();
            document.getElementById(`d${uniqueId}`)?.remove();
          }
        });

        if (!cancelled && renderedSvg) {
          cacheSvg(cacheKey, renderedSvg);
          setSvg(renderedSvg);
          setRenderError(null);
        }
      } catch (err) {
        document.getElementById(uniqueId)?.remove();
        document.getElementById(`d${uniqueId}`)?.remove();

        if (!cancelled) {
          setSvg(null);
          setRenderError(
            err instanceof Error ? err.message : "Invalid Mermaid diagram"
          );
        }
      }
    }

    void renderDiagram();

    return () => {
      cancelled = true;
    };
  }, [code, cacheKey, waitingForFenceClose, resolvedTheme, renderId]);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function handleCopy() {
    await navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 1500);
  }

  return (
    <div
      className={cn(
        "my-3 overflow-hidden rounded-lg border border-border bg-muted/60",
        dimmed && "opacity-85"
      )}
    >
      <div className="flex items-center justify-between border-b border-border bg-muted/80 px-3 py-1 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="font-mono">mermaid</span>
          {waitingForFenceClose ? (
            <span className="animate-pulse text-[10px]">
              Rendering diagram…
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          {svg && !waitingForFenceClose ? (
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-background hover:text-foreground"
            >
              {showCode ? (
                <>
                  <Eye className="size-3" />
                  <span>Diagram</span>
                </>
              ) : (
                <>
                  <Code2 className="size-3" />
                  <span>Code</span>
                </>
              )}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-background hover:text-foreground"
          >
            {copied ? (
              <Check className="size-3" />
            ) : (
              <Copy className="size-3" />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      {waitingForFenceClose || showCode || renderError || !svg ? (
        <div className="space-y-2 p-3">
          <pre className="overflow-x-auto font-mono text-xs leading-relaxed">
            <code>{code}</code>
          </pre>
          {renderError && !waitingForFenceClose ? (
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <AlertCircle className="size-3 shrink-0 text-amber-500" />
              <span className="truncate">
                Diagram syntax error: {renderError}
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <div
          className="flex justify-center overflow-x-auto bg-background/50 p-4 [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      )}
    </div>
  );
}

export const MermaidBlock = memo(MermaidBlockInner);

"use client";

import type { UIMessage } from "ai";
import { ArrowDownRight, ArrowLeft, CornerDownRight, GitBranch } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MoveConceptDialog } from "@/components/chat/move-concept-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { ConceptRelation } from "@/lib/generated/prisma/enums";
import { cn } from "@/lib/utils";
import type { SerializedConceptNode } from "@/types/chat";

const RAIL_WIDTH = 64;
const LANE_BASE_X = 8;
const LANE_STEP_X = 16;
const MAX_LANE = 3;
const PAD_Y = 14;
const MIN_NODE_GAP_Y = 12;
const MIN_COMPRESSED_GAP_Y = 4;
const LANE_3_DENSE_THRESHOLD = 12;
const LANE_3_KEEP_FULL_COUNT = 5;
const SCROLL_DEBOUNCE_MS = 100;
const HOVER_CLOSE_DELAY_MS = 130;

export interface CognitiveNavigatorProps {
  messages: UIMessage[];
  nodes: SerializedConceptNode[];
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  contentStackRef: React.RefObject<HTMLDivElement | null>;
  onJumpToMessage: (messageId: string) => void;
  onConceptMoved?: () => void;
}

interface PlottedNode {
  node: SerializedConceptNode;
  lane: number;
  ratio: number;
  x: number;
  y: number;
  isCollapsedContinuation: boolean;
  isCompressed: boolean;
  runLength: number;
  displayMessageId: string;
}

function getXForLane(laneIndex: number): number {
  const clamped = Math.min(MAX_LANE, Math.max(0, laneIndex));
  return LANE_BASE_X + clamped * LANE_STEP_X; // 12, 32, 52, 72
}

function getRelationMeta(relation: ConceptRelation): {
  label: string;
  className: string;
} {
  switch (relation) {
    case "anchor":
      return {
        label: "Main thread",
        className: "border-primary/40 bg-primary/15 text-primary",
      };
    case "prerequisite_dive":
      return {
        label: "Prerequisite drill",
        className: "border-amber-500/40 bg-amber-500/15 text-amber-400",
      };
    case "continue_branch":
      return {
        label: "Continued",
        className: "border-border bg-muted/60 text-muted-foreground",
      };
    case "sibling_topic":
      return {
        label: "Sibling branch",
        className: "border-sky-500/40 bg-sky-500/15 text-sky-400",
      };
    case "return_to_main":
      return {
        label: "Returned to main",
        className: "border-emerald-500/40 bg-emerald-500/15 text-emerald-400",
      };
  }
}

function formatConceptTitle(name: string): string {
  return name.replace(/-/g, " ");
}

function arePlottedNodesEqual(a: PlottedNode[], b: PlottedNode[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.node.messageId !== y.node.messageId ||
      x.x !== y.x ||
      Math.abs(x.y - y.y) > 0.5 ||
      x.lane !== y.lane ||
      x.runLength !== y.runLength ||
      x.isCollapsedContinuation !== y.isCollapsedContinuation ||
      x.isCompressed !== y.isCompressed
    ) {
      return false;
    }
  }
  return true;
}

function getOffsetTopWithinStack(el: HTMLElement, stackEl: HTMLElement): number {
  let top = 0;
  let curr: HTMLElement | null = el;
  while (curr && curr !== stackEl) {
    top += curr.offsetTop;
    curr = curr.offsetParent instanceof HTMLElement ? curr.offsetParent : null;
  }
  return top;
}

function findActiveNodeByScrollRatio(
  scrollRatio: number,
  plotted: PlottedNode[]
): string | null {
  if (plotted.length === 0) return null;

  let best: PlottedNode | null = null;
  let bestDistance = Infinity;
  for (const item of plotted) {
    const distance = Math.abs(item.ratio - scrollRatio);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = item;
    }
  }
  return best?.displayMessageId ?? null;
}

export const CognitiveNavigator = memo(function CognitiveNavigator({
  messages,
  nodes,
  scrollContainerRef,
  contentStackRef,
  onJumpToMessage,
  onConceptMoved,
}: CognitiveNavigatorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [railHeight, setRailHeight] = useState(0);
  const [plotted, setPlotted] = useState<PlottedNode[]>([]);
  const [hoveredMessageId, setHoveredMessageId] = useState<string | null>(null);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState<SerializedConceptNode | null>(
    null
  );
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const measurePositions = useCallback(() => {
    const containerEl = containerRef.current;
    const stackEl = contentStackRef.current;
    if (!containerEl || !stackEl || nodes.length < 2) {
      setPlotted((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    const measuredRailHeight = containerEl.clientHeight;
    setRailHeight((prev) =>
      Math.abs(prev - measuredRailHeight) > 1 ? measuredRailHeight : prev
    );
    if (measuredRailHeight <= PAD_Y * 2) return;

    const totalStackHeight = Math.max(1, stackEl.scrollHeight);
    const usableRailHeight = measuredRailHeight - PAD_Y * 2;

    const domById = new Map<string, HTMLElement>();
    const messageEls = stackEl.querySelectorAll<HTMLElement>("[data-message-id]");
    for (const el of messageEls) {
      const id = el.getAttribute("data-message-id");
      if (id) domById.set(id, el);
    }

    const lane3Nodes = nodes.filter(
      (n) => Math.min(MAX_LANE, Math.max(0, n.laneIndex)) === MAX_LANE
    );
    const isDenseLane3 = lane3Nodes.length > LANE_3_DENSE_THRESHOLD;
    // Compression depends strictly on the structural node list (never on hover/scroll state)
    // so a node never visually collapses while the user is mid-hover on it.
    const compressedLane3Ids = new Set(
      isDenseLane3
        ? lane3Nodes.slice(0, -LANE_3_KEEP_FULL_COUNT).map((n) => n.messageId)
        : []
    );

    const rawList: Array<{
      node: SerializedConceptNode;
      lane: number;
      ratio: number;
      x: number;
      y: number;
      isCollapsedContinuation: boolean;
      isCompressed: boolean;
    }> = [];

    for (const node of nodes) {
      const el = domById.get(node.messageId);
      if (!el) continue;

      const lane = Math.min(MAX_LANE, Math.max(0, node.laneIndex));
      const isCompressed = compressedLane3Ids.has(node.messageId);
      const absoluteYInStack =
        getOffsetTopWithinStack(el, stackEl) + el.offsetHeight / 2;
      const ratio = Math.min(1, Math.max(0, absoluteYInStack / totalStackHeight));
      let y = PAD_Y + ratio * usableRailHeight;

      const prev = rawList.length > 0 ? rawList[rawList.length - 1] : null;
      const isCollapsedContinuation = Boolean(
        prev &&
          prev.node.conceptId === node.conceptId &&
          prev.lane === lane &&
          node.relation !== "return_to_main"
      );

      if (prev && !isCollapsedContinuation) {
        // Ensure non-collapsed dots never overlap vertically (tighter gap for compressed Lane 3 micro-dots)
        const minGap = isCompressed ? MIN_COMPRESSED_GAP_Y : MIN_NODE_GAP_Y;
        y = Math.max(y, prev.y + minGap);
      }
      y = Math.min(measuredRailHeight - PAD_Y, y);

      rawList.push({
        node,
        lane,
        ratio,
        x: getXForLane(lane),
        y,
        isCollapsedContinuation,
        isCompressed,
      });
    }

    const nextPlotted: PlottedNode[] = rawList.map((item) => ({
      ...item,
      runLength: 1,
      displayMessageId: item.node.messageId,
    }));

    // Propagate runLength (×N) and displayMessageId back to the first node of each run.
    let runHeadIdx = 0;
    for (let i = 0; i < nextPlotted.length; i++) {
      if (nextPlotted[i].isCollapsedContinuation) {
        nextPlotted[runHeadIdx].runLength += 1;
        nextPlotted[i].displayMessageId =
          nextPlotted[runHeadIdx].node.messageId;
      } else {
        runHeadIdx = i;
      }
    }

    setPlotted((prev) => (arePlottedNodesEqual(prev, nextPlotted) ? prev : nextPlotted));
  }, [contentStackRef, nodes]);

  useLayoutEffect(() => {
    let rafId = 0;
    const scheduleMeasure = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        measurePositions();
      });
    };

    measurePositions();

    const stackEl = contentStackRef.current;
    const containerEl = containerRef.current;
    if (typeof ResizeObserver === "undefined") {
      return () => {
        if (rafId) cancelAnimationFrame(rafId);
      };
    }

    const observer = new ResizeObserver(scheduleMeasure);
    if (stackEl) observer.observe(stackEl);
    if (containerEl) observer.observe(containerEl);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [contentStackRef, measurePositions, messages.length]);

  const updateActiveNode = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || plotted.length === 0) return;

    const maxScroll = container.scrollHeight - container.clientHeight;
    const scrollRatio =
      maxScroll <= 0 ? 0 : Math.min(1, Math.max(0, container.scrollTop / maxScroll));

    const nearest = findActiveNodeByScrollRatio(scrollRatio, plotted);
    if (nearest) {
      setActiveMessageId((prev) => (prev === nearest ? prev : nearest));
    }
  }, [plotted, scrollContainerRef]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || plotted.length === 0) return;

    updateActiveNode();

    let timer: ReturnType<typeof setTimeout> | null = null;
    function handleScroll() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        updateActiveNode();
      }, SCROLL_DEBOUNCE_MS);
    }

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      container.removeEventListener("scroll", handleScroll);
      if (timer) clearTimeout(timer);
    };
  }, [plotted.length, scrollContainerRef, updateActiveNode]);

  useEffect(() => {
    return () => {
      if (hoverCloseTimerRef.current) {
        clearTimeout(hoverCloseTimerRef.current);
      }
    };
  }, []);

  const svgPaths = useMemo(() => {
    if (plotted.length < 2) return [];

    const paths: Array<{ key: string; d: string; className: string }> = [];
    const activeLanes = new Map<number, { lastY: number }>();

    for (let i = 0; i < plotted.length; i++) {
      const curr = plotted[i];
      const lane = curr.lane;

      if (i === 0) {
        if (lane > 0) {
          activeLanes.set(lane, { lastY: curr.y });
        }
        continue;
      }

      const prev = plotted[i - 1];

      // 1. Merge back: close any open side lanes deeper than `lane`
      if (curr.node.relation === "return_to_main" || lane < prev.lane) {
        for (const [openLane, state] of Array.from(activeLanes.entries())) {
          if (openLane > lane) {
            const fromX = getXForLane(openLane);
            const midY = (state.lastY + curr.y) / 2;
            paths.push({
              key: `merge-${openLane}-${curr.node.messageId}`,
              d: `M ${fromX} ${state.lastY} C ${fromX} ${midY}, ${curr.x} ${midY}, ${curr.x} ${curr.y}`,
              className: "text-emerald-400/80",
            });
            activeLanes.delete(openLane);
          }
        }
        continue;
      }

      // 2. Branch out: start a new side lane from the previous node's position
      if (lane > 0 && !activeLanes.has(lane)) {
        const midY = (prev.y + curr.y) / 2;
        paths.push({
          key: `branch-${lane}-${curr.node.messageId}`,
          d: `M ${prev.x} ${prev.y} C ${prev.x} ${midY}, ${curr.x} ${midY}, ${curr.x} ${curr.y}`,
          className: "text-amber-400/80",
        });
        activeLanes.set(lane, { lastY: curr.y });
        continue;
      }

      // 3. Continue straight down an already-open side lane
      if (lane > 0 && activeLanes.has(lane)) {
        const state = activeLanes.get(lane)!;
        paths.push({
          key: `lane-${lane}-${curr.node.messageId}`,
          d: `M ${curr.x} ${state.lastY} L ${curr.x} ${curr.y}`,
          className: "text-amber-400/80",
        });
        state.lastY = curr.y;
      }
    }

    return paths;
  }, [plotted]);

  if (nodes.length < 2) {
    return null;
  }

  function openHover(id: string) {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    setHoveredMessageId(id);
  }

  function scheduleHoverClose(id: string) {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
    }
    hoverCloseTimerRef.current = setTimeout(() => {
      setHoveredMessageId((curr) => (curr === id ? null : curr));
    }, HOVER_CLOSE_DELAY_MS);
  }

  const firstY = plotted[0]?.y ?? PAD_Y;
  const lastY = plotted[plotted.length - 1]?.y ?? Math.max(PAD_Y, railHeight - PAD_Y);

  return (
    <nav
      aria-label="Cognitive concept navigator"
      className="pointer-events-auto absolute top-1/2 right-3 z-20 hidden h-[70vh] w-16 -translate-y-1/2 flex-col md:flex"
    >
      <div ref={containerRef} className="relative h-full w-full">
        {railHeight > PAD_Y * 2 && plotted.length > 0 ? (
          <svg
            width={RAIL_WIDTH}
            height={railHeight}
            viewBox={`0 0 ${RAIL_WIDTH} ${railHeight}`}
            className="pointer-events-none absolute inset-0"
            aria-hidden="true"
          >
            {/* Persistent Lane 0 main-trunk spine */}
            <line
              x1={LANE_BASE_X}
              y1={firstY}
              x2={LANE_BASE_X}
              y2={lastY}
              stroke="currentColor"
              strokeWidth={1.5}
              strokeOpacity={0.22}
              strokeDasharray="3 3"
              className="text-primary"
            />

            {/* Parallel side-lane tracks + branch/merge cubic Bézier curves */}
            {svgPaths.map((p) => (
              <path
                key={p.key}
                d={p.d}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                className={p.className}
              />
            ))}
          </svg>
        ) : null}

        {plotted.map((item) => {
          if (item.isCollapsedContinuation) return null;

          const { node, x, y, runLength } = item;
          const isActive = activeMessageId === node.messageId;
          const isPopoverOpen = hoveredMessageId === node.messageId;
          const relMeta = getRelationMeta(node.relation);

          return (
            <Popover
              key={node.messageId}
              open={isPopoverOpen}
              onOpenChange={(open) => {
                if (!open && hoveredMessageId === node.messageId) {
                  setHoveredMessageId(null);
                }
              }}
            >
              <PopoverTrigger
                onMouseEnter={() => openHover(node.messageId)}
                onMouseLeave={() => scheduleHoverClose(node.messageId)}
                onClick={() => onJumpToMessage(node.messageId)}
                aria-label={`${formatConceptTitle(node.conceptName)} (${relMeta.label})`}
                style={{ left: `${x}px`, top: `${y}px` }}
                className="group absolute flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center focus-visible:outline-none"
              >
                {item.isCompressed ? (
                  <span
                    className={cn(
                      "block rounded-full bg-amber-400/70 transition-all duration-150",
                      isActive || isPopoverOpen
                        ? "size-2 bg-amber-400 ring-2 ring-amber-400/30"
                        : "size-1 group-hover:size-2 group-hover:bg-amber-400"
                    )}
                  />
                ) : node.relation === "anchor" ? (
                  <span
                    className={cn(
                      "block rounded-full bg-primary transition-all duration-150",
                      isActive || isPopoverOpen
                        ? "size-3 shadow-[0_0_8px_var(--color-primary)] ring-2 ring-primary/35"
                        : "size-2.5 group-hover:size-3"
                    )}
                  />
                ) : node.relation === "prerequisite_dive" ? (
                  <span
                    className={cn(
                      "block rounded-full border-2 border-amber-400 bg-background transition-all duration-150",
                      isActive || isPopoverOpen
                        ? "size-3 shadow-[0_0_8px_rgba(251,191,36,0.45)] ring-2 ring-amber-400/30"
                        : "size-2.5 group-hover:size-3"
                    )}
                  />
                ) : node.relation === "sibling_topic" ? (
                  <span
                    className={cn(
                      "block rounded-full border-2 border-sky-400 bg-background transition-all duration-150",
                      isActive || isPopoverOpen
                        ? "size-3 shadow-[0_0_8px_rgba(56,189,248,0.45)] ring-2 ring-sky-400/30"
                        : "size-2.5 group-hover:size-3"
                    )}
                  />
                ) : node.relation === "continue_branch" ? (
                  <span
                    className={cn(
                      "block rounded-full bg-muted-foreground/75 transition-all duration-150",
                      isActive || isPopoverOpen
                        ? "size-2.5 bg-foreground ring-2 ring-foreground/25"
                        : "size-2 group-hover:size-2.5"
                    )}
                  />
                ) : (
                  <span className="relative flex items-center justify-center">
                    <span
                      className={cn(
                        "block rounded-full bg-emerald-400 transition-all duration-150",
                        isActive || isPopoverOpen
                          ? "size-3 shadow-[0_0_8px_rgba(52,211,153,0.45)] ring-2 ring-emerald-400/30"
                          : "size-2.5 group-hover:size-3"
                      )}
                    />
                    <ArrowLeft className="pointer-events-none absolute -left-2.5 size-2.5 text-emerald-400/90" />
                  </span>
                )}

                {runLength > 1 ? (
                  <span className="pointer-events-none absolute -right-3 -top-1 rounded bg-background/95 px-0.5 font-mono text-[9px] leading-none text-muted-foreground">
                    ×{runLength}
                  </span>
                ) : null}
              </PopoverTrigger>

              <PopoverContent
                side="left"
                align="center"
                sideOffset={10}
                onMouseEnter={() => openHover(node.messageId)}
                onMouseLeave={() => scheduleHoverClose(node.messageId)}
                className="w-80 space-y-2 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold capitalize leading-snug text-foreground">
                    {formatConceptTitle(node.conceptName)}
                  </p>
                  <Badge
                    variant="outline"
                    className={cn("shrink-0 text-[10px] font-medium", relMeta.className)}
                  >
                    {node.relation === "prerequisite_dive" ? (
                      <ArrowDownRight className="mr-0.5 size-2.5" />
                    ) : node.relation === "return_to_main" ? (
                      <ArrowLeft className="mr-0.5 size-2.5" />
                    ) : null}
                    {relMeta.label}
                  </Badge>
                </div>

                {node.summary ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {node.summary}
                  </p>
                ) : null}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono text-[10px] text-muted-foreground/75">
                    lane {item.lane} · drift {node.driftScore.toFixed(1)}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        setHoveredMessageId(null);
                        setMoveTarget(node);
                      }}
                      className="gap-1 text-[11px]"
                    >
                      <GitBranch className="size-3" />
                      Move
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      onClick={() => {
                        setHoveredMessageId(null);
                        onJumpToMessage(node.messageId);
                      }}
                      className="gap-1 text-[11px]"
                    >
                      <CornerDownRight className="size-3" />
                      Jump
                    </Button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          );
        })}
      </div>
      <MoveConceptDialog
        open={moveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setMoveTarget(null);
        }}
        target={moveTarget}
        allNodes={nodes}
        onMoved={onConceptMoved}
      />
    </nav>
  );
});

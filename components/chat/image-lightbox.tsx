"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogClose,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AttachedImagePreview } from "@/lib/chat/attached-files";
import { cn } from "@/lib/utils";

interface ImageLightboxProps {
  images: AttachedImagePreview[];
  initialIndex: number;
  onClose: () => void;
}

export function ImageLightbox({
  images,
  initialIndex,
  onClose,
}: ImageLightboxProps) {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(images.length - 1, 0))
  );
  const [zoomed, setZoomed] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    ox: number;
    oy: number;
  } | null>(null);
  const didDragRef = useRef(false);

  const hasMultiple = images.length > 1;
  const current = images[index];

  const resetView = useCallback(() => {
    setZoomed(false);
    setOffset({ x: 0, y: 0 });
    setIsDragging(false);
    dragStartRef.current = null;
    didDragRef.current = false;
  }, []);

  const goPrev = useCallback(() => {
    if (!hasMultiple) return;
    resetView();
    setIndex((prev) => (prev - 1 + images.length) % images.length);
  }, [hasMultiple, images.length, resetView]);

  const goNext = useCallback(() => {
    if (!hasMultiple) return;
    resetView();
    setIndex((prev) => (prev + 1) % images.length);
  }, [hasMultiple, images.length, resetView]);

  // Only ArrowLeft/ArrowRight are bolted on; Escape, scroll-lock, portal & focus trap come from Dialog.
  useEffect(() => {
    if (!hasMultiple) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goNext, goPrev, hasMultiple]);

  useEffect(() => {
    if (!zoomed) return;

    function handleMouseMove(e: MouseEvent) {
      if (!dragStartRef.current) return;
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        didDragRef.current = true;
      }
      setOffset({
        x: dragStartRef.current.ox + dx,
        y: dragStartRef.current.oy + dy,
      });
    }

    function handleMouseUp() {
      if (!dragStartRef.current) return;
      dragStartRef.current = null;
      setIsDragging(false);
    }

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [zoomed]);

  if (!current) return null;

  function handleDownload() {
    const a = document.createElement("a");
    a.href = current.url;
    a.download = current.filename || "image";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function handleImageMouseDown(e: React.MouseEvent<HTMLImageElement>) {
    if (!zoomed) return;
    e.preventDefault();
    didDragRef.current = false;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
  }

  function handleImageClick(e: React.MouseEvent<HTMLImageElement>) {
    e.stopPropagation();
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    if (zoomed) {
      resetView();
    } else {
      setZoomed(true);
      setOffset({ x: 0, y: 0 });
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay className="bg-black/80 backdrop-blur-sm duration-150" />
        <DialogPrimitive.Popup
          onClick={onClose}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center outline-none select-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        >
          <DialogTitle className="sr-only">{current.filename}</DialogTitle>

          {/* Top-right controls (Claude style: Download + Close) */}
          <div
            className="absolute top-4 right-4 z-20 flex items-center gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={handleDownload}
              aria-label={`Download ${current.filename}`}
              title="Download"
              className="inline-flex size-9 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              <Download className="size-4.5" />
            </button>
            <DialogClose
              aria-label="Close image preview"
              title="Close (Esc)"
              className="inline-flex size-9 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              <X className="size-5" />
            </DialogClose>
          </div>

          {/* Previous / Next buttons when multiple images exist */}
          {hasMultiple ? (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                aria-label="Previous image"
                title="Previous image (Left arrow)"
                className="absolute left-4 z-20 inline-flex size-10 items-center justify-center rounded-full bg-black/40 text-white/80 backdrop-blur-xs transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                <ChevronLeft className="size-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                aria-label="Next image"
                title="Next image (Right arrow)"
                className="absolute right-4 z-20 inline-flex size-10 items-center justify-center rounded-full bg-black/40 text-white/80 backdrop-blur-xs transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                <ChevronRight className="size-5" />
              </button>
            </>
          ) : null}

          {/* Image stage (zoom + pan bolted onto Dialog) */}
          <div className="flex h-full w-full items-center justify-center overflow-hidden p-6 sm:p-12">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={current.url}
              alt={current.filename}
              draggable={false}
              onMouseDown={handleImageMouseDown}
              onClick={handleImageClick}
              style={
                zoomed
                  ? {
                      transform: `translate(${offset.x}px, ${offset.y}px) scale(2)`,
                    }
                  : undefined
              }
              className={cn(
                "max-h-[82vh] max-w-[90vw] rounded-lg object-contain shadow-2xl transition-transform duration-150 ease-out",
                zoomed
                  ? isDragging
                    ? "cursor-grabbing transition-none"
                    : "cursor-grab"
                  : "cursor-zoom-in"
              )}
            />
          </div>

          {/* Bottom-center filename label (+ counter when multiple) */}
          <div
            className="absolute bottom-5 left-1/2 z-20 flex max-w-[85vw] -translate-x-1/2 items-center gap-2 rounded-full bg-black/55 px-3.5 py-1.5 text-xs text-white/90 backdrop-blur-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="truncate font-medium">{current.filename}</span>
            {hasMultiple ? (
              <span className="shrink-0 font-mono text-[11px] text-white/60 tabular-nums">
                {index + 1} / {images.length}
              </span>
            ) : null}
          </div>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  );
}

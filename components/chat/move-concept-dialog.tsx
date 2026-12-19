"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { authFetch } from "@/lib/api-client";
import type { ApiResponse } from "@/types/api";
import type { SerializedConceptNode } from "@/types/chat";

const ROOT_VALUE = "__root__";
const MAX_SHOWN_DESCENDANTS = 5;

interface RebaseAffectedConcept {
  id: string;
  name: string;
  oldDepth: number;
  newDepth: number;
}

interface RebasePreviewResponse {
  concept: {
    id: string;
    name: string;
    oldDepth: number;
    newDepth: number;
  };
  newParentId: string | null;
  delta: number;
  affectedDescendants: RebaseAffectedConcept[];
}

export interface MoveConceptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: SerializedConceptNode | null;
  allNodes: SerializedConceptNode[];
  onMoved?: () => void;
}

function formatName(name: string): string {
  return name.replace(/-/g, " ");
}

export function MoveConceptDialog({
  open,
  onOpenChange,
  target,
  allNodes,
  onMoved,
}: MoveConceptDialogProps) {
  const [selectedParent, setSelectedParent] = useState<string>(ROOT_VALUE);
  const [preview, setPreview] = useState<RebasePreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [saving, setSaving] = useState(false);

  const uniqueConcepts = useMemo(() => {
    const byId = new Map<string, SerializedConceptNode>();
    for (const node of allNodes) {
      if (!byId.has(node.conceptId)) {
        byId.set(node.conceptId, node);
      }
    }
    return Array.from(byId.values()).sort((a, b) => {
      if (a.laneIndex !== b.laneIndex) return a.laneIndex - b.laneIndex;
      return a.conceptName.localeCompare(b.conceptName);
    });
  }, [allNodes]);

  const currentParentValue = target?.parentConceptId ?? ROOT_VALUE;
  const candidateParentId =
    selectedParent === ROOT_VALUE ? null : selectedParent;
  const isUnchanged = selectedParent === currentParentValue;

  useEffect(() => {
    if (!open || !target) return;
    setSelectedParent(target.parentConceptId ?? ROOT_VALUE);
    setPreview(null);
    setPreviewError(null);
    setLoadingPreview(false);
  }, [open, target]);

  useEffect(() => {
    if (!open || !target || isUnchanged) {
      setPreview(null);
      setPreviewError(null);
      setLoadingPreview(false);
      return;
    }

    const controller = new AbortController();
    const param = candidateParentId === null ? "null" : candidateParentId;
    setLoadingPreview(true);
    setPreviewError(null);

    authFetch(
      `/api/concepts/${encodeURIComponent(target.conceptId)}?parentConceptId=${encodeURIComponent(param)}`,
      { cache: "no-store", signal: controller.signal }
    )
      .then(async (res) => {
        const body = (await res.json()) as ApiResponse<RebasePreviewResponse>;
        if (!res.ok || !body.ok) {
          throw new Error(
            !body.ok ? body.error.message : `HTTP ${res.status}`
          );
        }
        setPreview(body.data);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setPreview(null);
        setPreviewError(
          err instanceof Error ? err.message : "Failed to preview move."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingPreview(false);
        }
      });

    return () => controller.abort();
  }, [open, target, isUnchanged, candidateParentId]);

  async function handleConfirm() {
    if (!target || isUnchanged || !preview || previewError || saving) return;
    setSaving(true);
    try {
      const res = await authFetch(
        `/api/concepts/${encodeURIComponent(target.conceptId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ parentConceptId: candidateParentId }),
        }
      );
      const body = (await res.json()) as ApiResponse<{
        concept: { id: string; name: string; depth: number };
        affectedDescendants: RebaseAffectedConcept[];
      }>;
      if (!res.ok || !body.ok) {
        throw new Error(
          !body.ok ? body.error.message : `HTTP ${res.status}`
        );
      }

      const movedDesc = body.data.affectedDescendants.length;
      toast.success(
        movedDesc > 0
          ? `Moved "${formatName(target.conceptName)}" and ${movedDesc} descendant${movedDesc === 1 ? "" : "s"}.`
          : `Moved "${formatName(target.conceptName)}" to depth ${body.data.concept.depth}.`
      );
      onMoved?.();
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to move concept."
      );
    } finally {
      setSaving(false);
    }
  }

  const shownDescendants =
    preview?.affectedDescendants.slice(0, MAX_SHOWN_DESCENDANTS) ?? [];
  const hiddenCount =
    (preview?.affectedDescendants.length ?? 0) - shownDescendants.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move Concept</DialogTitle>
          <DialogDescription>
            Re-parent{" "}
            <span className="font-medium capitalize text-foreground">
              {target ? formatName(target.conceptName) : "concept"}
            </span>{" "}
            and recompute depth for its descendants.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="move-concept-parent">New parent</Label>
            <select
              id="move-concept-parent"
              value={selectedParent}
              onChange={(e) => setSelectedParent(e.target.value)}
              disabled={saving}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value={ROOT_VALUE}>Root (no parent · lane 0)</option>
              {uniqueConcepts.map((c) => {
                const isSelf = c.conceptId === target?.conceptId;
                return (
                  <option
                    key={c.conceptId}
                    value={c.conceptId}
                    disabled={isSelf}
                  >
                    {formatName(c.conceptName)} (lane {c.laneIndex})
                    {isSelf ? " — current" : ""}
                  </option>
                );
              })}
            </select>
          </div>

          {loadingPreview ? (
            <p className="text-xs text-muted-foreground">
              Calculating lane impact…
            </p>
          ) : previewError ? (
            <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {previewError}
            </p>
          ) : preview ? (
            <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium capitalize text-foreground">
                  {formatName(preview.concept.name)}
                </span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  depth {preview.concept.oldDepth} → {preview.concept.newDepth}
                </Badge>
              </div>
              {preview.affectedDescendants.length === 0 ? (
                <p className="text-muted-foreground">
                  No descendant concepts are affected.
                </p>
              ) : (
                <div className="space-y-1">
                  <p className="text-muted-foreground">
                    {preview.affectedDescendants.length} descendant
                    {preview.affectedDescendants.length === 1 ? "" : "s"} will
                    shift:
                  </p>
                  <ul className="space-y-0.5 pl-3">
                    {shownDescendants.map((d) => (
                      <li
                        key={d.id}
                        className="flex items-center justify-between text-muted-foreground"
                      >
                        <span className="truncate capitalize">
                          {formatName(d.name)}
                        </span>
                        <span className="ml-2 shrink-0 font-mono text-[10px]">
                          {d.oldDepth} → {d.newDepth}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {hiddenCount > 0 ? (
                    <p className="pl-3 text-[11px] text-muted-foreground/80">
                      …and {hiddenCount} more
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          ) : isUnchanged ? (
            <p className="text-xs text-muted-foreground">
              Choose a different parent to preview the move.
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={
              isUnchanged || loadingPreview || Boolean(previewError) || !preview || saving
            }
          >
            {saving ? "Moving…" : "Move"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

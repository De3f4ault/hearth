"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { ApiResponse } from "@/types/api";
import type { SerializedModel } from "@/types/ollama";

interface DeleteModelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  model: SerializedModel;
  isDefault: boolean;
  /** Called when the deleted model was the default — clears defaultModel. */
  onClearDefault: () => Promise<void>;
  /** Triggers SWR revalidation in the parent after a successful delete. */
  onRefresh: () => void;
}

/**
 * AlertDialog for destructive model deletion.
 * Close-on-success pattern: spinner shown during DELETE, stays open on error.
 * If the deleted model was the default, also clears defaultModel in settings.
 */
export function DeleteModelDialog({
  open,
  onOpenChange,
  model,
  isDefault,
  onClearDefault,
  onRefresh,
}: DeleteModelDialogProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleConfirm() {
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(
        `/api/models/${encodeURIComponent(model.name)}`,
        { method: "DELETE" }
      );
      const body = (await res.json()) as ApiResponse<unknown>;
      if (!res.ok || !body.ok) {
        const msg = !body.ok
          ? body.error.message
          : `Delete failed (HTTP ${res.status})`;
        setDeleteError(msg);
        return;
      }

      // If this model was the default, clear it in settings.
      if (isDefault) {
        await onClearDefault();
      }

      onRefresh();
      onOpenChange(false);
      toast.success(`Deleted ${model.name}`);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Failed to delete model"
      );
    } finally {
      setIsDeleting(false);
    }
  }

  function handleOpenChange(next: boolean) {
    if (isDeleting) return;
    if (!next) setDeleteError(null);
    onOpenChange(next);
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete model?</AlertDialogTitle>
          <AlertDialogDescription>
            Delete <strong>{model.name}</strong>? This removes the model from
            Ollama and cannot be undone. You can re-pull it later.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {deleteError && (
          <p className="text-sm text-destructive" role="alert">
            {deleteError}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={isDeleting}
            onClick={async (e) => {
              // Prevent AlertDialog's default close — we close manually on success.
              e.preventDefault();
              await handleConfirm();
            }}
          >
            {isDeleting ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Deleting…
              </>
            ) : (
              "Delete"
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

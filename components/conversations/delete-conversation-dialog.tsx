"use client";

import { Loader2 } from "lucide-react";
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

interface DeleteConversationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationTitle: string;
  /** Called when the user confirms deletion. Must be async — the dialog stays
   *  open until this resolves so the spinner is shown during the DELETE. */
  onConfirm: () => Promise<void>;
  isDeleting: boolean;
  /** Inline error shown below the description when DELETE fails. The dialog
   *  stays open so the user can retry or cancel. */
  deleteError: string | null;
}

/**
 * AlertDialog for destructive conversation deletion.
 * Close-on-success pattern: spinner shown during DELETE, stays open on error,
 * closes automatically when onConfirm resolves without throwing.
 */
export function DeleteConversationDialog({
  open,
  onOpenChange,
  conversationTitle,
  onConfirm,
  isDeleting,
  deleteError,
}: DeleteConversationDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete conversation?</AlertDialogTitle>
          <AlertDialogDescription>
            Delete &quot;{conversationTitle}&quot;? This permanently deletes the
            conversation and all its messages from disk.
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
              await onConfirm();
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

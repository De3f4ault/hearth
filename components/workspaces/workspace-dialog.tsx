"use client";

import { useEffect, useState, type FormEvent } from "react";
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
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useWorkspaces } from "@/hooks/use-workspaces";
import type { SerializedWorkspace } from "@/lib/db/workspaces";
import type { ApiResponse } from "@/types/api";

interface WorkspaceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: SerializedWorkspace | null;
  onSaved?: (workspace: SerializedWorkspace) => void;
  onDeleted?: (workspaceId: string) => void;
}

export function WorkspaceDialog({
  open,
  onOpenChange,
  workspace,
  onSaved,
  onDeleted,
}: WorkspaceDialogProps) {
  const { mutateWorkspaces } = useWorkspaces();
  const [name, setName] = useState("");
  const [defaultModel, setDefaultModel] = useState("");
  const [instructions, setInstructions] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(workspace?.name ?? "");
    setDefaultModel(workspace?.defaultModel ?? "");
    setInstructions(workspace?.instructions ?? "");
  }, [open, workspace]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || saving) return;

    setSaving(true);
    try {
      const endpoint = workspace
        ? `/api/workspaces/${workspace.id}`
        : "/api/workspaces";
      const res = await fetch(endpoint, {
        method: workspace ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          defaultModel: defaultModel.trim() || null,
          instructions: instructions.trim() || null,
        }),
      });
      const body = (await res.json()) as ApiResponse<{
        workspace: SerializedWorkspace;
      }>;
      if (!res.ok || !body.ok) {
        throw new Error(
          !body.ok ? body.error.message : `HTTP ${res.status}`
        );
      }

      await mutateWorkspaces();
      onSaved?.(body.data.workspace);
      onOpenChange(false);
      toast.success(workspace ? "Workspace updated." : "Workspace created.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save workspace."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!workspace || saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}`, {
        method: "DELETE",
      });
      const body = (await res.json()) as ApiResponse<{ deleted: string }>;
      if (!res.ok || !body.ok) {
        throw new Error(
          !body.ok ? body.error.message : `HTTP ${res.status}`
        );
      }

      await mutateWorkspaces();
      onDeleted?.(workspace.id);
      setDeleteOpen(false);
      onOpenChange(false);
      toast.success("Workspace deleted. Its conversations remain in All chats.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete workspace."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {workspace ? "Workspace settings" : "Create workspace"}
            </DialogTitle>
            <DialogDescription>
              Keep related conversations together and set defaults for new chats.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="workspace-name">Name</Label>
              <Input
                id="workspace-name"
                autoFocus
                maxLength={100}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Research"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="workspace-default-model">
                Default model <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="workspace-default-model"
                value={defaultModel}
                onChange={(event) => setDefaultModel(event.target.value)}
                placeholder="Use the app default"
              />
              <p className="text-xs text-muted-foreground">
                Enter a model name. New chats use this before the app default.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="workspace-instructions">
                Workspace instructions <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <textarea
                id="workspace-instructions"
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                rows={5}
                className="w-full resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                placeholder="Add context that should apply to chats in this workspace."
              />
              <p className="text-xs text-muted-foreground">
                These instructions are combined with each conversation&apos;s own prompt.
              </p>
            </div>

            <DialogFooter className="sm:justify-between">
              {workspace ? (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={saving}
                  onClick={() => setDeleteOpen(true)}
                >
                  Delete workspace
                </Button>
              ) : (
                <span />
              )}
              <Button type="submit" size="sm" disabled={saving || !name.trim()}>
                {saving ? "Saving…" : workspace ? "Save changes" : "Create"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {workspace?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The workspace will be removed. Its conversations will remain and
              appear in All chats.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={() => void handleDelete()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete workspace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

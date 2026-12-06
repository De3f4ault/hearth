"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useActivePulls } from "@/components/providers/active-pulls-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { SerializedModel } from "@/types/ollama";

interface PullModelDialogProps {
  models: SerializedModel[];
  onDone?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Dialog to enqueue a background model pull via ActivePullsProvider.
 * Immediately closes upon submission so downloads continue seamlessly
 * in the background regardless of dialog or route state.
 */
export function PullModelDialog({
  models,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: PullModelDialogProps) {
  const { startPull, isPullingModel } = useActivePulls();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = controlledOnOpenChange ?? setUncontrolledOpen;
  const [modelName, setModelName] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const installedNames = new Set(models.map((m) => m.name));

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      setValidationError(null);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = modelName.trim();
    if (!trimmed) {
      setValidationError("Enter a model name (e.g. llama3.2 or qwen3:8b).");
      return;
    }

    if (isPullingModel(trimmed)) {
      toast.info(`${trimmed} is already downloading`);
      setOpen(false);
      setModelName("");
      return;
    }

    if (installedNames.has(trimmed)) {
      toast.info(`Updating ${trimmed}…`);
    } else {
      toast.info(`Started downloading ${trimmed}`);
    }

    startPull(trimmed);
    setModelName("");
    setValidationError(null);
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          <Button
            size="sm"
            variant="secondary"
            className="rounded-full bg-muted/70 hover:bg-muted"
          />
        }
      >
        <Download className="size-3.5" />
        Pull Model
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pull a model</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Input
              placeholder="e.g. llama3.2, qwen3:8b, mistral"
              value={modelName}
              onChange={(e) => {
                setModelName(e.target.value);
                if (validationError) setValidationError(null);
              }}
              autoFocus
              aria-label="Model name"
            />
            {validationError && (
              <p className="text-xs text-destructive">{validationError}</p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm">
              <Download className="size-3.5" />
              Pull
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

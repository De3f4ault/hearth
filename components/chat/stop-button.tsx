"use client";

import { Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface StopButtonProps {
  onStop: () => void;
  disabled?: boolean;
}

export function StopButton({ onStop, disabled = false }: StopButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="destructive"
            size="icon"
            onClick={onStop}
            disabled={disabled}
            aria-label="Stop generation"
          />
        }
      >
        <Square className="size-3.5 fill-current" />
      </TooltipTrigger>
      <TooltipContent side="top">Stop generation</TooltipContent>
    </Tooltip>
  );
}

"use client";

import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Error boundary for the models route segment. */
export default function ModelsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-4 text-center">
      <AlertCircle className="size-8 text-destructive" />
      <div className="space-y-1">
        <p className="text-sm font-medium">Failed to load models</p>
        <p className="text-xs text-muted-foreground">{error.message}</p>
      </div>
      <Button size="sm" variant="outline" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}

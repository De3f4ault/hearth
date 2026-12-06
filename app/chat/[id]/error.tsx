"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function ConversationError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[ConversationError]", error);
  }, [error]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <AlertTriangle className="size-5" />
      </div>
      <div className="space-y-1">
        <h2 className="text-base font-semibold">
          Failed to load conversation
        </h2>
        <p className="max-w-md text-sm text-muted-foreground">
          {error.message || "Could not load conversation history."}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" onClick={reset}>
          Retry
        </Button>
        <Link href="/chat" className={cn(buttonVariants({ variant: "default" }))}>
          New Chat
        </Link>
      </div>
    </div>
  );
}

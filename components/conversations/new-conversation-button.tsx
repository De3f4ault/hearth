"use client";

import Link from "next/link";
import { SquarePen } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface NewConversationButtonProps {
  onClick?: () => void;
  className?: string;
}

export function NewConversationButton({
  onClick,
  className,
}: NewConversationButtonProps) {
  return (
    <Link
      href="/chat"
      onClick={onClick}
      className={cn(
        buttonVariants({ variant: "secondary", size: "default" }),
        "w-full justify-center gap-2 rounded-full bg-muted/70 font-medium hover:bg-muted",
        className
      )}
    >
      <SquarePen className="size-4 shrink-0" />
      <span>New Chat</span>
    </Link>
  );
}

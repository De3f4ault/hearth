import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Rendered by Next.js when notFound() is thrown from /chat/[id]/page.tsx.
 * Lives inside the /chat/[id] segment so AppShell (with the sidebar) stays
 * mounted — the user can still navigate to other conversations.
 */
export default function ConversationNotFound() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="space-y-1.5">
        <h2 className="text-lg font-semibold">Conversation not found</h2>
        <p className="text-sm text-muted-foreground">
          This conversation may have been deleted or the link is invalid.
        </p>
      </div>
      <Link
        href="/chat"
        className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
      >
        Back to New Chat
      </Link>
    </div>
  );
}

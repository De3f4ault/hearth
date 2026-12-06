import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">404</h1>
        <p className="text-sm text-muted-foreground">
          The page or conversation you requested could not be found.
        </p>
      </div>
      <Link href="/chat" className={cn(buttonVariants({ variant: "default" }))}>
        Back to Chat
      </Link>
    </div>
  );
}

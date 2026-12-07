"use client";

import { AlertTriangle, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

interface SecurityBannerProps {
  authEnabled: boolean;
  dismissed: boolean;
  onDismiss: () => void;
}

export function SecurityBanner({
  authEnabled,
  dismissed,
  onDismiss,
}: SecurityBannerProps) {
  const pathname = usePathname();

  if (authEnabled) {
    return null;
  }

  // Always remind the user on security-relevant routes even if previously dismissed.
  const isSensitiveRoute =
    pathname.startsWith("/settings") || pathname.startsWith("/models");

  if (dismissed && !isSensitiveRoute) {
    return null;
  }

  return (
    <div
      role="status"
      className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 sm:px-4"
    >
      <div className="flex min-w-0 items-center gap-2">
        <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <p className="truncate sm:whitespace-normal">
          <strong>Hearth is currently unprotected.</strong> Anyone on your
          network can access your chats.{" "}
          <Link
            href="/setup"
            className="font-medium underline underline-offset-2 hover:opacity-80"
          >
            Set a password →
          </Link>
        </p>
      </div>

      {!isSensitiveRoute ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss security warning"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-amber-800/80 transition-colors hover:bg-amber-500/20 hover:text-amber-950 dark:text-amber-300 dark:hover:text-amber-100"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

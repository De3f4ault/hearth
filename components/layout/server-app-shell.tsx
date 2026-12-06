import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { listConversations } from "@/lib/db/conversations";
import { getAllSettings } from "@/lib/db/settings";

/**
 * Server component that fetches initial sidebar data and renders AppShell.
 * Used by chat/layout.tsx, models/layout.tsx, and settings/layout.tsx so all
 * routes share the same shell without duplicating data-fetching logic.
 */
export async function ServerAppShell({ children }: { children: ReactNode }) {
  const [conversations, initialSettings] = await Promise.all([
    listConversations(),
    getAllSettings(),
  ]);

  return (
    <AppShell
      initialConversations={conversations}
      initialSettings={initialSettings}
    >
      {children}
    </AppShell>
  );
}

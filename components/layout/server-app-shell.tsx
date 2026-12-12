import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { requirePageSession } from "@/lib/auth/server";
import { listConversations } from "@/lib/db/conversations";
import { getAllSettingsForRender } from "@/lib/db/settings";

/**
 * Server component that enforces session auth, fetches initial sidebar data,
 * and renders AppShell. Used by chat/layout.tsx, models/layout.tsx, and
 * settings/layout.tsx so all routes share the same shell and auth guard.
 */
export async function ServerAppShell({ children }: { children: ReactNode }) {
  const session = await requirePageSession();

  const [conversations, initialSettings] = await Promise.all([
    listConversations(),
    getAllSettingsForRender(),
  ]);

  return (
    <AppShell
      initialConversations={conversations}
      initialSettings={initialSettings}
      authEnabled={session.authEnabled}
    >
      {children}
    </AppShell>
  );
}

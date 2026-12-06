import type { ReactNode } from "react";
import { ServerAppShell } from "@/components/layout/server-app-shell";
import { sweepStaleStreams } from "@/lib/db/messages";

export const dynamic = "force-dynamic";

export default async function ChatLayout({
  children,
}: {
  children: ReactNode;
}) {
  await sweepStaleStreams().catch(() => {});
  return <ServerAppShell>{children}</ServerAppShell>;
}

import type { ReactNode } from "react";
import { ServerAppShell } from "@/components/layout/server-app-shell";

export const dynamic = "force-dynamic";

export default async function ModelsLayout({
  children,
}: {
  children: ReactNode;
}) {
  return <ServerAppShell>{children}</ServerAppShell>;
}

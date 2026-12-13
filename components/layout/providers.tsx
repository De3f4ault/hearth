"use client";

import type { ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { SWRConfig } from "swr";
import { ActiveGenerationsProvider } from "@/components/providers/active-generations-provider";
import { ActivePullsProvider } from "@/components/providers/active-pulls-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { redirectToLoginIfUnauthorized } from "@/lib/api-client";

interface ProvidersProps {
  children: ReactNode;
  defaultTheme?: "system" | "light" | "dark";
}

export function Providers({
  children,
  defaultTheme = "system",
}: ProvidersProps) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme={defaultTheme}
      enableSystem
      disableTransitionOnChange
    >
      <SWRConfig
        value={{
          onError: (err) => {
            const status =
              err && typeof err === "object" && "status" in err
                ? Number((err as { status?: unknown }).status)
                : NaN;
            redirectToLoginIfUnauthorized(status);
          },
        }}
      >
        <TooltipProvider delay={200}>
          <ActiveGenerationsProvider>
            <ActivePullsProvider>{children}</ActivePullsProvider>
          </ActiveGenerationsProvider>
          <Toaster position="bottom-right" richColors closeButton />
        </TooltipProvider>
      </SWRConfig>
    </ThemeProvider>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Sidebar } from "@/components/conversations/sidebar";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { useSettings } from "@/hooks/use-settings";
import { applyAppearanceSettings } from "@/lib/appearance";
import type { SettingsSectionId } from "@/components/settings/settings-form";
import type { SettingsMap } from "@/lib/validation/settings";
import type { SerializedConversation } from "@/types/chat";
import { Topbar } from "./topbar";

interface AppShellProps {
  initialConversations: SerializedConversation[];
  initialSettings: SettingsMap;
  children: ReactNode;
}

export function AppShell({
  initialConversations,
  initialSettings,
  children,
}: AppShellProps) {
  const router = useRouter();
  const { settings, updateSettings } = useSettings(initialSettings);
  const sidebarCollapsed = settings.sidebarCollapsed;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] =
    useState<SettingsSectionId>("general");

  useEffect(() => {
    applyAppearanceSettings(settings);
  }, [settings]);

  function openSettings(section: SettingsSectionId) {
    setSettingsSection(section);
    setSettingsOpen(true);
  }

  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return;

      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        const input = document.getElementById(
          "sidebar-conversation-search"
        ) as HTMLInputElement | null;
        if (input) {
          input.focus();
          input.select();
        } else if (sidebarCollapsed) {
          void updateSettings({ sidebarCollapsed: false }).then(() => {
            requestAnimationFrame(() => {
              document.getElementById("sidebar-conversation-search")?.focus();
            });
          });
        }
        return;
      }

      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        router.push("/chat");
      }
    }

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [router, sidebarCollapsed, updateSettings]);

  async function toggleDesktopSidebar() {
    const res = await updateSettings({
      sidebarCollapsed: !sidebarCollapsed,
    });
    if (!res.ok) {
      toast.error(res.error);
    }
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background">
      {!sidebarCollapsed && (
        <div className="hidden h-full border-r border-sidebar-border md:block">
          <Sidebar
            initialConversations={initialConversations}
            onCollapse={() => void toggleDesktopSidebar()}
            onOpenSettings={openSettings}
          />
        </div>
      )}

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[268px] p-0" showCloseButton={false}>
          <Sidebar
            initialConversations={initialConversations}
            onNavigate={() => setMobileOpen(false)}
            onOpenSettings={openSettings}
          />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          sidebarCollapsed={sidebarCollapsed}
          onToggleDesktopSidebar={() => void toggleDesktopSidebar()}
          onOpenMobileSidebar={() => setMobileOpen(true)}
        />
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
      </div>
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialSettings={initialSettings}
        initialModels={[]}
        initialDefaultModel={initialSettings.defaultModel}
        section={settingsSection}
        onSectionChange={setSettingsSection}
      />
    </div>
  );
}

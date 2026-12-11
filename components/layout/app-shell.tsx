"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { SecurityBanner } from "@/components/auth/security-banner";
import { CommandPalette } from "@/components/layout/command-palette";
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
  authEnabled: boolean;
  children: ReactNode;
}

export function AppShell({
  initialConversations,
  initialSettings,
  authEnabled,
  children,
}: AppShellProps) {
  const router = useRouter();
  const { settings, updateSettings } = useSettings(initialSettings);
  const sidebarCollapsed = settings.sidebarCollapsed;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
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
    document.documentElement.dataset.fontSize = settings.fontSize;
  }, [settings.fontSize]);

  useEffect(() => {
    function focusConversationSearch() {
      const triggerSearch = () => {
        window.dispatchEvent(new CustomEvent("hearth:focus-search"));
      };

      if (window.innerWidth < 768) {
        setMobileOpen(true);
        requestAnimationFrame(triggerSearch);
      } else if (sidebarCollapsed) {
        void updateSettings({ sidebarCollapsed: false }).then(() => {
          requestAnimationFrame(triggerSearch);
        });
      } else {
        triggerSearch();
      }
    }

    function handleGlobalKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        window.dispatchEvent(new CustomEvent("hearth:stop-generation"));
        return;
      }

      if (!(e.metaKey || e.ctrlKey)) return;

      const lowerKey = e.key.toLowerCase();

      if (lowerKey === "n" || (e.key === "Enter" && !e.shiftKey && document.activeElement?.tagName !== "TEXTAREA")) {
        e.preventDefault();
        router.push("/chat");
        return;
      }

      if (lowerKey === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      if (lowerKey === "f" && e.shiftKey) {
        e.preventDefault();
        focusConversationSearch();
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
        <SheetContent
          side="left"
          overlayClassName="bg-black/75"
          className="w-[85vw] max-w-[340px] p-0 sm:w-[340px]"
          showCloseButton={false}
        >
          <Sidebar
            initialConversations={initialConversations}
            onNavigate={() => setMobileOpen(false)}
            onOpenSettings={openSettings}
          />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <SecurityBanner
          authEnabled={authEnabled}
          dismissed={settings.securityBannerDismissed}
          onDismiss={() => void updateSettings({ securityBannerDismissed: true })}
        />
        <Topbar
          sidebarCollapsed={sidebarCollapsed}
          onToggleDesktopSidebar={() => void toggleDesktopSidebar()}
          onOpenMobileSidebar={() => setMobileOpen(true)}
          authEnabled={authEnabled}
        />
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
      </div>
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        authEnabled={authEnabled}
      />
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

"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { cn } from "cn";
import { SecurityBanner } from "@/components/auth/security-banner";
import { CommandPalette } from "@/components/layout/command-palette";
import { Sidebar } from "@/components/conversations/sidebar";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { useSettings } from "@/hooks/use-settings";
import { applyAppearanceSettings } from "@/lib/appearance";
import type { SettingsSectionId } from "@/components/settings/settings-form";
import type { SettingsMap } from "@/lib/validation/settings";
import type { SerializedConversation } from "@/types/chat";
import { Topbar } from "./topbar";

const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 420;
const MOBILE_SWIPE_THRESHOLD_PX = 28;
const MOBILE_VERTICAL_LOCK_PX = 14;

function clampSidebarWidth(width: number): number {
  return Math.round(
    Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width))
  );
}

function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    const tag = el.tagName;
    if (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      (el as HTMLElement).isContentEditable
    ) {
      return true;
    }
    const style = window.getComputedStyle(el);
    if (
      (style.overflowX === "auto" || style.overflowX === "scroll") &&
      el.scrollWidth > el.clientWidth + 1
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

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
  const [sidebarWidth, setSidebarWidth] = useState(settings.sidebarWidth);
  const sidebarWidthRef = useRef(settings.sidebarWidth);
  const initialResizeWidthRef = useRef(settings.sidebarWidth);
  const isResizingSidebarRef = useRef(false);
  const resizePointerIdRef = useRef<number | null>(null);
  const updateSettingsRef = useRef(updateSettings);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] =
    useState<SettingsSectionId>("general");

  useLayoutEffect(() => {
    applyAppearanceSettings(settings);
    document.documentElement.dataset.fontSize = settings.fontSize;
  }, [settings]);

  useEffect(() => {
    updateSettingsRef.current = updateSettings;
  }, [updateSettings]);

  useEffect(() => {
    if (isResizingSidebarRef.current) return;
    sidebarWidthRef.current = settings.sidebarWidth;
    setSidebarWidth(settings.sidebarWidth);
  }, [settings.sidebarWidth]);

  function openSettings(section: SettingsSectionId) {
    setSettingsSection(section);
    setSettingsOpen(true);
  }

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

  useEffect(() => {
    let startX = 0;
    let startY = 0;
    let tracking = false;

    function resetSwipe() {
      tracking = false;
    }

    function handleTouchStart(e: TouchEvent) {
      if (window.innerWidth >= 768 || e.touches.length !== 1) {
        tracking = false;
        return;
      }
      if (paletteOpen || settingsOpen) {
        tracking = false;
        return;
      }
      if (shouldIgnoreSwipeTarget(e.target)) {
        tracking = false;
        return;
      }
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      tracking = true;
    }

    function handleTouchMove(e: TouchEvent) {
      if (!tracking || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (absDy > MOBILE_VERTICAL_LOCK_PX && absDy >= absDx) {
        tracking = false;
        return;
      }

      if (absDx < MOBILE_SWIPE_THRESHOLD_PX || absDx <= absDy * 1.4) {
        return;
      }

      if (!mobileOpen && dx >= MOBILE_SWIPE_THRESHOLD_PX) {
        tracking = false;
        setMobileOpen(true);
      } else if (mobileOpen && dx <= -MOBILE_SWIPE_THRESHOLD_PX) {
        tracking = false;
        setMobileOpen(false);
      }
    }

    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", resetSwipe, { passive: true });
    window.addEventListener("touchcancel", resetSwipe, { passive: true });

    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", resetSwipe);
      window.removeEventListener("touchcancel", resetSwipe);
    };
  }, [mobileOpen, paletteOpen, settingsOpen]);

  async function toggleDesktopSidebar() {
    const res = await updateSettings({
      sidebarCollapsed: !sidebarCollapsed,
    });
    if (!res.ok) {
      toast.error(res.error);
    }
  }

  function startSidebarResize(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    isResizingSidebarRef.current = true;
    resizePointerIdRef.current = event.pointerId;
    initialResizeWidthRef.current = settings.sidebarWidth;
    event.currentTarget.setPointerCapture(event.pointerId);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }

  function updateSidebarWidthFromPointer(clientX: number) {
    const nextWidth = clampSidebarWidth(clientX);
    sidebarWidthRef.current = nextWidth;
    setSidebarWidth(nextWidth);
  }

  function handleSidebarResizePointerMove(
    event: React.PointerEvent<HTMLDivElement>
  ) {
    if (
      !isResizingSidebarRef.current ||
      event.pointerId !== resizePointerIdRef.current
    ) {
      return;
    }

    updateSidebarWidthFromPointer(event.clientX);
  }

  function finishSidebarResize(event: React.PointerEvent<HTMLDivElement>) {
    if (
      !isResizingSidebarRef.current ||
      event.pointerId !== resizePointerIdRef.current
    ) {
      return;
    }

    if (event.type === "pointerup") {
      updateSidebarWidthFromPointer(event.clientX);
    }

    isResizingSidebarRef.current = false;
    resizePointerIdRef.current = null;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const nextWidth = sidebarWidthRef.current;
    const previousWidth = initialResizeWidthRef.current;
    if (nextWidth === previousWidth) return;

    void updateSettingsRef.current({ sidebarWidth: nextWidth }).then((result) => {
      if (result.ok) return;
      sidebarWidthRef.current = previousWidth;
      setSidebarWidth(previousWidth);
      toast.error(result.error);
    });
  }

  function handleSidebarResizeKeyDown(
    event: React.KeyboardEvent<HTMLDivElement>
  ) {
    let nextWidth: number;
    if (event.key === "ArrowLeft") {
      nextWidth = clampSidebarWidth(sidebarWidth - (event.shiftKey ? 32 : 16));
    } else if (event.key === "ArrowRight") {
      nextWidth = clampSidebarWidth(sidebarWidth + (event.shiftKey ? 32 : 16));
    } else if (event.key === "Home") {
      nextWidth = SIDEBAR_MIN_WIDTH;
    } else if (event.key === "End") {
      nextWidth = SIDEBAR_MAX_WIDTH;
    } else {
      return;
    }

    event.preventDefault();
    const previousWidth = settings.sidebarWidth;
    sidebarWidthRef.current = nextWidth;
    setSidebarWidth(nextWidth);
    void updateSettingsRef.current({ sidebarWidth: nextWidth }).then((result) => {
      if (result.ok) return;
      sidebarWidthRef.current = previousWidth;
      setSidebarWidth(previousWidth);
      toast.error(result.error);
    });
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background">
      {!sidebarCollapsed && (
        <div
          style={{ width: sidebarWidth }}
          className="relative hidden h-full shrink-0 border-r border-sidebar-border md:block"
        >
          <Sidebar
            initialConversations={initialConversations}
            onCollapse={() => void toggleDesktopSidebar()}
            onOpenSettings={openSettings}
          />
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuemin={SIDEBAR_MIN_WIDTH}
            aria-valuemax={SIDEBAR_MAX_WIDTH}
            aria-valuenow={sidebarWidth}
            aria-valuetext={`${sidebarWidth} pixels`}
            tabIndex={0}
            onPointerDown={startSidebarResize}
            onPointerMove={handleSidebarResizePointerMove}
            onPointerUp={finishSidebarResize}
            onPointerCancel={finishSidebarResize}
            onLostPointerCapture={finishSidebarResize}
            onKeyDown={handleSidebarResizeKeyDown}
            className="group/resize absolute inset-y-0 right-[-4px] z-30 flex w-2 touch-none cursor-col-resize items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="h-10 w-1 rounded-full bg-border/60 opacity-0 transition-opacity group-hover/resize:opacity-100 group-focus-visible/resize:opacity-100" />
          </div>
        </div>
      )}

      <aside
        aria-label="Conversations sidebar"
        aria-hidden={!mobileOpen}
        className={cn(
          "fixed inset-y-0 left-0 z-30 w-[70vw] max-w-[270px] border-r border-sidebar-border bg-sidebar transition-transform duration-200 ease-out md:hidden",
          mobileOpen ? "translate-x-0" : "-translate-x-full pointer-events-none"
        )}
      >
        <Sidebar
          initialConversations={initialConversations}
          onNavigate={() => setMobileOpen(false)}
          onOpenSettings={openSettings}
        />
      </aside>

      <div
        className={cn(
          "relative flex min-w-0 flex-1 flex-col transition-transform duration-200 ease-out md:translate-x-0",
          mobileOpen && "translate-x-[min(70vw,270px)]"
        )}
      >
        {mobileOpen && (
          <div
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
            className="absolute inset-0 z-40 md:hidden"
          />
        )}
        <SecurityBanner
          authEnabled={authEnabled}
          dismissed={settings.securityBannerDismissed}
          onDismiss={() => void updateSettings({ securityBannerDismissed: true })}
        />
        <Topbar
          sidebarCollapsed={sidebarCollapsed}
          onToggleDesktopSidebar={() => void toggleDesktopSidebar()}
          onOpenMobileSidebar={() => setMobileOpen((prev) => !prev)}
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

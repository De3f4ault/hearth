"use client";

import {
  Boxes,
  Palette,
  Settings,
  SlidersHorizontal,
  Volume2,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import type { SettingsMap } from "@/lib/validation/settings";
import type { SerializedModel } from "@/types/ollama";
import { ModelsView } from "../models/models-view";
import { SettingsForm, type SettingsSectionId } from "./settings-form";

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSettings: SettingsMap;
  initialModels: SerializedModel[];
  initialDefaultModel: string | null;
  section: SettingsSectionId;
  onSectionChange: (section: SettingsSectionId) => void;
}

const SECTIONS: {
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    id: "general",
    label: "General",
    description: "Chat defaults and behavior",
    icon: Settings,
  },
  {
    id: "models",
    label: "Models & Providers",
    description: "Choose and manage models",
    icon: Boxes,
  },
  {
    id: "appearance",
    label: "Appearance",
    description: "Theme and layout",
    icon: Palette,
  },
  {
    id: "voices",
    label: "Voices",
    description: "Read-aloud voice & samples",
    icon: Volume2,
  },
  {
    id: "advanced",
    label: "Advanced",
    description: "Performance and reset",
    icon: SlidersHorizontal,
  },
];

export function SettingsDialog({
  open,
  onOpenChange,
  initialSettings,
  initialModels,
  initialDefaultModel,
  section,
  onSectionChange,
}: SettingsDialogProps) {
  const activeSection = SECTIONS.find((item) => item.id === section)!;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(760px,calc(100dvh-1rem))] w-[calc(100%-1rem)] max-w-[920px] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:h-[min(760px,calc(100dvh-2rem))] sm:w-[calc(100%-2rem)] sm:max-w-[920px]"
      >
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label="Settings categories"
            className="shrink-0 border-b border-border bg-muted/20 px-3 pt-3 pb-2.5 sm:w-56 sm:border-r sm:border-b-0 sm:p-4"
          >
            <div className="mb-2.5 flex items-center justify-between px-1 sm:hidden">
              <span className="text-sm font-semibold tracking-tight text-foreground">
                Settings
              </span>
              <DialogClose
                aria-label="Close settings"
                className="group inline-flex size-8 items-center justify-center rounded-full border border-border/80 bg-background/85 text-muted-foreground shadow-2xs transition-all hover:border-border hover:bg-accent hover:text-accent-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4 transition-transform duration-200 group-hover:rotate-90" />
              </DialogClose>
            </div>
            <div className="mb-3 hidden sm:block">
              <p className="px-2 text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Preferences
              </p>
            </div>
            <div className="flex gap-1 overflow-x-auto sm:flex-col">
              {SECTIONS.map((item) => {
                const Icon = item.icon;
                const selected = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={selected ? "page" : undefined}
                    onClick={() => onSectionChange(item.id)}
                    className={cn(
                      "flex min-w-max items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition-colors sm:w-full",
                      selected
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-7 sm:py-5">
              <div className="min-w-0">
                <DialogTitle className="text-base font-semibold">
                  {activeSection.label}
                </DialogTitle>
                <DialogDescription className="mt-1 text-xs">
                  {activeSection.description}
                </DialogDescription>
              </div>
              <DialogClose
                aria-label="Close settings"
                className="group hidden size-8 shrink-0 items-center justify-center rounded-full border border-border/80 bg-muted/50 text-muted-foreground shadow-2xs transition-all hover:border-border hover:bg-accent hover:text-accent-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
              >
                <X className="size-4 transition-transform duration-200 group-hover:rotate-90" />
              </DialogClose>
            </header>

            <div
              key={section}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {section === "models" ? (
                <div className="pb-6">
                  <SettingsForm
                    initialSettings={initialSettings}
                    initialModels={initialModels}
                    section="models"
                    embedded
                  />
                  <div className="px-5 sm:px-7">
                    <Separator className="mb-5" />
                    <div className="mb-4">
                      <h2 className="text-sm font-semibold">Model library</h2>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Install, refresh, and manage local and cloud models.
                      </p>
                    </div>
                    <ModelsView
                      initialModels={initialModels}
                      initialDefaultModel={initialDefaultModel}
                      embedded
                    />
                  </div>
                </div>
              ) : (
                <SettingsForm
                  initialSettings={initialSettings}
                  initialModels={initialModels}
                  section={section}
                  embedded
                />
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

import type { SettingsMap } from "@/lib/validation/settings";

type AppearanceSettings = Pick<
  SettingsMap,
  "colorPalette" | "uiFont" | "codeFont"
>;

export function applyAppearanceSettings(settings: AppearanceSettings): void {
  const root = document.documentElement;
  root.dataset.colorPalette = settings.colorPalette;
  root.dataset.uiFont = settings.uiFont;
  root.dataset.codeFont = settings.codeFont;
}

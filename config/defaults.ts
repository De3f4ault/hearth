import { DEFAULT_OLLAMA_BASE_URL } from "./constants";
import { DEFAULT_TTS_VOICE } from "@/lib/tts/voices";
import type { SettingsMap } from "@/lib/validation/settings";

export const DEFAULT_SETTINGS: SettingsMap = {
  ollamaBaseUrl: DEFAULT_OLLAMA_BASE_URL,
  defaultModel: null,
  defaultTemperature: 0.7,
  defaultTopP: 0.9,
  defaultNumCtx: 4096,
  defaultRepeatPenalty: 1.1,
  defaultNumPredict: null,
  defaultKeepAlive: "5m",
  theme: "system",
  fontSize: "md",
  colorPalette: "neutral",
  uiFont: "inter",
  codeFont: "jetbrains-mono",
  sidebarCollapsed: false,
  sidebarWidth: 268,
  sessionVersion: 0,
  securityBannerDismissed: false,
  showSuggestions: true,
  ttsVoice: DEFAULT_TTS_VOICE,
};

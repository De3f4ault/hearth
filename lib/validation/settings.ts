import { z } from "zod";
import { TTS_VOICE_IDS } from "@/lib/tts/voices";

export const SETTINGS_SCHEMAS = {
  ollamaBaseUrl: z
    .string()
    .trim()
    .url("Must be a valid URL")
    .refine((val) => /^https?:\/\//i.test(val), {
      message: "Must start with http:// or https://",
    }),
  defaultModel: z.string().trim().min(1).nullable(),
  defaultTemperature: z.number().min(0).max(2),
  defaultTopP: z.number().min(0).max(1),
  defaultNumCtx: z.number().int().min(512).max(131072),
  defaultRepeatPenalty: z.number().min(0.5).max(2.0),
  defaultNumPredict: z.number().int().min(1).max(131072).nullable(),
  defaultKeepAlive: z.union([
    z.string().trim().min(1),
    z.number().int().min(-1),
  ]),
  theme: z.enum(["system", "light", "dark"]),
  fontSize: z.enum(["sm", "md", "lg"]),
  colorPalette: z.enum(["neutral", "slate", "warm"]),
  uiFont: z.enum(["system", "inter", "roboto", "noto-sans"]),
  codeFont: z.enum(["system", "jetbrains-mono", "fira-code"]),
  sidebarCollapsed: z.boolean(),
  sidebarWidth: z.number().int().min(220).max(420),
  sessionVersion: z.number().int().min(0),
  securityBannerDismissed: z.boolean(),
  showSuggestions: z.boolean(),
  ttsVoice: z.enum(TTS_VOICE_IDS),
} as const;

export type SettingKey = keyof typeof SETTINGS_SCHEMAS;

export type SettingsMap = {
  [K in SettingKey]: z.infer<(typeof SETTINGS_SCHEMAS)[K]>;
};

const SETTINGS_VALIDATORS: { [K in SettingKey]: z.ZodType<SettingsMap[K]> } =
  SETTINGS_SCHEMAS;

export const SETTING_KEYS = Object.keys(SETTINGS_SCHEMAS) as SettingKey[];

export const patchSettingsSchema = z
  .object({
    ollamaBaseUrl: SETTINGS_SCHEMAS.ollamaBaseUrl,
    defaultModel: SETTINGS_SCHEMAS.defaultModel,
    defaultTemperature: SETTINGS_SCHEMAS.defaultTemperature,
    defaultTopP: SETTINGS_SCHEMAS.defaultTopP,
    defaultNumCtx: SETTINGS_SCHEMAS.defaultNumCtx,
    defaultRepeatPenalty: SETTINGS_SCHEMAS.defaultRepeatPenalty,
    defaultNumPredict: SETTINGS_SCHEMAS.defaultNumPredict,
    defaultKeepAlive: SETTINGS_SCHEMAS.defaultKeepAlive,
    theme: SETTINGS_SCHEMAS.theme,
    fontSize: SETTINGS_SCHEMAS.fontSize,
    colorPalette: SETTINGS_SCHEMAS.colorPalette,
    uiFont: SETTINGS_SCHEMAS.uiFont,
    codeFont: SETTINGS_SCHEMAS.codeFont,
    sidebarCollapsed: SETTINGS_SCHEMAS.sidebarCollapsed,
    sidebarWidth: SETTINGS_SCHEMAS.sidebarWidth,
    securityBannerDismissed: SETTINGS_SCHEMAS.securityBannerDismissed,
    showSuggestions: SETTINGS_SCHEMAS.showSuggestions,
    ttsVoice: SETTINGS_SCHEMAS.ttsVoice,
  })
  .partial()
  .strict();

export type PatchSettingsInput = z.infer<typeof patchSettingsSchema>;

export type ParsedSettingResult<T> =
  | { ok: true; value: T }
  | { ok: false };

export function validateSettingValue<K extends SettingKey>(
  key: K,
  value: unknown
): ParsedSettingResult<SettingsMap[K]> {
  const result = SETTINGS_VALIDATORS[key].safeParse(value);
  return result.success ? { ok: true, value: result.data } : { ok: false };
}

export function parseStoredSetting<K extends SettingKey>(
  key: K,
  rawJson: string
): ParsedSettingResult<SettingsMap[K]> {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    return validateSettingValue(key, parsed);
  } catch {
    return { ok: false };
  }
}

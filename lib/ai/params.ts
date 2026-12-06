import { conversationParametersSchema } from "@/lib/validation/chat";
import type { SettingsMap } from "@/lib/validation/settings";
import type { ConversationParameters } from "@/types/chat";

export interface ModelCallParams {
  temperature: number;
  topP: number;
  numCtx: number;
  repeatPenalty: number;
  numPredict: number | null;
  keepAlive: string | number;
}

export function parseConversationParameters(
  rawJson: string | null
): ConversationParameters | null {
  if (!rawJson) return null;
  try {
    const raw: unknown = JSON.parse(rawJson);
    const parsed = conversationParametersSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function mergeModelParams(
  settings: SettingsMap,
  conversationParams: ConversationParameters | string | null,
  overrides?: Partial<ModelCallParams>
): ModelCallParams {
  const convParams =
    typeof conversationParams === "string" || conversationParams === null
      ? (parseConversationParameters(conversationParams) ?? {})
      : conversationParams;

  return {
    temperature:
      overrides?.temperature ??
      convParams.temperature ??
      settings.defaultTemperature,
    topP: overrides?.topP ?? convParams.topP ?? settings.defaultTopP,
    numCtx: overrides?.numCtx ?? convParams.numCtx ?? settings.defaultNumCtx,
    repeatPenalty:
      overrides?.repeatPenalty ??
      convParams.repeatPenalty ??
      settings.defaultRepeatPenalty,
    numPredict:
      overrides?.numPredict !== undefined
        ? overrides.numPredict
        : convParams.numPredict !== undefined
          ? convParams.numPredict
          : settings.defaultNumPredict,
    keepAlive:
      overrides?.keepAlive ??
      convParams.keepAlive ??
      settings.defaultKeepAlive,
  };
}

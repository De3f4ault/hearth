import { generateText, type LanguageModel } from "ai";
import { getProvider } from "@/lib/ai/registry";
import { getSetting } from "@/lib/db/settings";

export const LIGHTWEIGHT_CLOUD_TIMEOUT_MS = 8000;

export interface LightweightCandidate {
  label: string;
  isLocal: boolean;
  getModel: () => LanguageModel | Promise<LanguageModel>;
}

export interface LightweightChainOptions {
  fallbackModelId?: string;
  localNumPredict?: number;
}

/**
 * Builds the ordered fallback chain of lightweight models for background tasks
 * (suggestions, conversation titles, chapter titles):
 * Google (gemini-2.5-flash-lite) -> Groq (llama-3.1-8b-instant) ->
 * OpenRouter (openai/gpt-4o-mini) -> Ollama (local fallback).
 */
export async function buildLightweightChain(
  options: LightweightChainOptions = {}
): Promise<LightweightCandidate[]> {
  const { fallbackModelId, localNumPredict = 200 } = options;
  const chain: LightweightCandidate[] = [];

  const google = getProvider("google");
  if (await google.isConfigured()) {
    chain.push({
      label: "google/gemini-2.5-flash-lite",
      isLocal: false,
      getModel: () => google.getLanguageModel("gemini-2.5-flash-lite"),
    });
  }

  const groq = getProvider("groq");
  if (await groq.isConfigured()) {
    chain.push({
      label: "groq/llama-3.1-8b-instant",
      isLocal: false,
      getModel: () => groq.getLanguageModel("llama-3.1-8b-instant"),
    });
  }

  const openrouter = getProvider("openrouter");
  if (await openrouter.isConfigured()) {
    chain.push({
      label: "openrouter/openai/gpt-4o-mini",
      isLocal: false,
      getModel: () => openrouter.getLanguageModel("openai/gpt-4o-mini"),
    });
  }

  const ollama = getProvider("ollama");
  try {
    const installed = await ollama.fetchModels();
    const installedNames = new Set(installed.map((m) => m.name));
    const defaultLocal = await getSetting("defaultModel");
    const chosenLocal =
      (fallbackModelId && installedNames.has(fallbackModelId)
        ? fallbackModelId
        : null) ??
      (defaultLocal && installedNames.has(defaultLocal)
        ? defaultLocal
        : null) ??
      installed[0]?.name ??
      null;

    if (chosenLocal) {
      chain.push({
        label: `ollama/${chosenLocal}`,
        isLocal: true,
        getModel: () =>
          ollama.getLanguageModel(chosenLocal, {
            think: false,
            numPredict: localNumPredict,
          }),
      });
    }
  } catch {
    // Ollama not running or unreachable; omit local fallback.
  }

  return chain;
}

export interface RunLightweightTextOptions extends LightweightChainOptions {
  system: string;
  prompt: string;
  temperature?: number;
  maxOutputTokens?: number;
}

/**
 * Executes a non-streaming text generation across `buildLightweightChain`,
 * returning the first non-empty response or `null` if all providers fail.
 */
export async function runLightweightText(
  options: RunLightweightTextOptions
): Promise<string | null> {
  const {
    system,
    prompt,
    temperature = 0.3,
    maxOutputTokens = 128,
    fallbackModelId,
    localNumPredict,
  } = options;

  const chain = await buildLightweightChain({
    fallbackModelId,
    localNumPredict,
  });

  for (const candidate of chain) {
    try {
      const model = await candidate.getModel();
      const { text } = await generateText({
        model,
        temperature,
        ...(candidate.isLocal
          ? {}
          : {
              maxOutputTokens,
              abortSignal: AbortSignal.timeout(LIGHTWEIGHT_CLOUD_TIMEOUT_MS),
            }),
        system,
        prompt,
      });

      if (text.trim().length > 0) {
        return text;
      }
    } catch {
      // Provider failed (offline, timeout, rate limit) -> try next in chain.
      continue;
    }
  }

  return null;
}

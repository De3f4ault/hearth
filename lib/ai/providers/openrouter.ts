import { createOpenAI } from "@ai-sdk/openai";
import type { ProviderAdapter, ProviderModelMeta } from "../types";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

const OPENROUTER_MODELS: ProviderModelMeta[] = [
  {
    name: "nvidia/nemotron-3-ultra-550b-a55b:free",
    provider: "openrouter",
    family: "nemotron",
    parameterSize: "550B",
    capabilities: ["tools"],
  },
  {
    name: "openai/gpt-4o-mini",
    provider: "openrouter",
    family: "gpt-4o",
    capabilities: ["tools"],
  },
];

export const openrouterAdapter: ProviderAdapter = {
  id: "openrouter",
  name: "OpenRouter",
  isLocal: false,
  isConfigured: () => Boolean(process.env.OPENROUTER_API_KEY?.trim()),
  getLanguageModel(modelId) {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("OPENROUTER_API_KEY is not configured");
    }
    const openrouter = createOpenAI({
      baseURL: OPENROUTER_BASE_URL,
      apiKey,
    });
    return openrouter.chat(modelId);
  },
  async fetchModels() {
    if (!this.isConfigured()) return [];
    return OPENROUTER_MODELS;
  },
};

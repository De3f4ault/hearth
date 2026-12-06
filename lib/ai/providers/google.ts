import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { ProviderAdapter, ProviderModelMeta } from "../types";

const GOOGLE_MODELS: ProviderModelMeta[] = [
  {
    name: "gemini-3-flash-preview",
    provider: "google",
    family: "gemini",
    capabilities: ["tools"],
  },
];

export const googleAdapter: ProviderAdapter = {
  id: "google",
  name: "Google Gemini",
  isLocal: false,
  isConfigured: () => Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()),
  getLanguageModel(modelId) {
    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("GOOGLE_GENERATIVE_AI_API_KEY is not configured");
    }
    const google = createGoogleGenerativeAI({ apiKey });
    return google(modelId);
  },
  async fetchModels() {
    if (!this.isConfigured()) return [];
    return GOOGLE_MODELS;
  },
};

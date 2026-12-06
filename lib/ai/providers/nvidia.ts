import { createOpenAI } from "@ai-sdk/openai";
import type { ProviderAdapter, ProviderModelMeta } from "../types";

const NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1";

const NVIDIA_MODELS: ProviderModelMeta[] = [
  {
    name: "nvidia/nemotron-3-ultra-550b-a55b",
    provider: "nvidia",
    family: "nemotron",
    parameterSize: "550B",
    capabilities: ["tools"],
  },
  {
    name: "nvidia/nemotron-3.5-embed-8b",
    provider: "nvidia",
    family: "nemotron",
    parameterSize: "8B",
    capabilities: [],
  },
];

export const nvidiaAdapter: ProviderAdapter = {
  id: "nvidia",
  name: "NVIDIA NIM",
  isLocal: false,
  isConfigured: () => Boolean(process.env.NVIDIA_API_KEY?.trim()),
  getLanguageModel(modelId) {
    const apiKey = process.env.NVIDIA_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("NVIDIA_API_KEY is not configured");
    }
    const nvidia = createOpenAI({
      baseURL: NVIDIA_BASE_URL,
      apiKey,
    });
    return nvidia.chat(modelId);
  },
  async fetchModels() {
    if (!this.isConfigured()) return [];
    return NVIDIA_MODELS;
  },
};

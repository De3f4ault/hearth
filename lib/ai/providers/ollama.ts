import { createOllamaProvider } from "@/lib/ollama/client";
import { fetchOllamaTags } from "@/lib/ollama/models";
import type {
  LanguageModelOptions,
  ProviderAdapter,
  ProviderModelMeta,
} from "../types";

export const ollamaAdapter: ProviderAdapter = {
  id: "ollama",
  name: "Ollama (Local)",
  isLocal: true,
  isConfigured: () => true,
  async getLanguageModel(modelId: string, options?: LanguageModelOptions) {
    const provider = await createOllamaProvider();
    return provider(modelId, {
      ...(options?.keepAlive !== undefined
        ? { keep_alive: options.keepAlive }
        : {}),
      options: {
        ...(options?.numCtx !== undefined ? { num_ctx: options.numCtx } : {}),
        ...(options?.repeatPenalty !== undefined
          ? { repeat_penalty: options.repeatPenalty }
          : {}),
        ...(options?.numPredict !== undefined && options.numPredict !== null
          ? { num_predict: options.numPredict }
          : {}),
      },
      ...(options?.think !== undefined ? { think: options.think } : {}),
    });
  },
  async fetchModels(): Promise<ProviderModelMeta[]> {
    const tags = await fetchOllamaTags();
    return tags.map((m) => ({
      name: m.name,
      provider: "ollama",
      family: m.details?.family,
      parameterSize: m.details?.parameter_size,
      quantizationLevel: m.details?.quantization_level,
      size: m.size ?? null,
      capabilities: m.capabilities ?? [],
    }));
  },
};

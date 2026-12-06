import type { LanguageModel } from "ai";

export type ProviderId =
  | "ollama"
  | "groq"
  | "nvidia"
  | "openrouter"
  | "google";

export interface ProviderModelMeta {
  name: string;
  provider: ProviderId;
  family?: string;
  parameterSize?: string;
  quantizationLevel?: string;
  size?: number | null;
  capabilities?: string[];
}

export interface LanguageModelOptions {
  /** Ollama-only. Ignored by cloud providers. */
  keepAlive?: string | number;
  /** Ollama-only. Cloud providers use model defaults. */
  numCtx?: number;
  /** Ollama-only. Ignored by cloud providers. */
  repeatPenalty?: number;
  /** Mapped to maxOutputTokens on cloud providers, num_predict on Ollama. */
  numPredict?: number | null;
  /** Mapped to reasoning.effort on cloud providers when supported, think on Ollama. */
  think?: boolean;
}

export interface ProviderAdapter {
  id: ProviderId;
  name: string;
  isLocal: boolean;
  isConfigured: () => boolean | Promise<boolean>;
  getLanguageModel: (
    modelId: string,
    options?: LanguageModelOptions
  ) => Promise<LanguageModel> | LanguageModel;
  fetchModels: () => Promise<ProviderModelMeta[]>;
}

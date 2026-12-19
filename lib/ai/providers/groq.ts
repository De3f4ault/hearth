import { createGroq } from "@ai-sdk/groq";
import { prisma } from "@/lib/db/prisma";
import type { ProviderAdapter, ProviderModelMeta } from "../types";

const GROQ_MODELS: ProviderModelMeta[] = [
  {
    name: "openai/gpt-oss-120b",
    provider: "groq",
    family: "gpt-oss",
    parameterSize: "120B",
    capabilities: ["tools"],
  },
  {
    name: "openai/gpt-oss-20b",
    provider: "groq",
    family: "gpt-oss",
    parameterSize: "20B",
    capabilities: ["tools"],
  },
  {
    name: "qwen/qwen3.8-27b",
    provider: "groq",
    family: "qwen",
    parameterSize: "27B",
    capabilities: ["tools"],
  },
];

async function trackingFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const res = await globalThis.fetch(input, init);
  try {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/chat/completions")) {
      const remReqRaw = res.headers.get("x-ratelimit-remaining-requests");
      const remTokRaw = res.headers.get("x-ratelimit-remaining-tokens");
      const remainingRequests =
        remReqRaw !== null && Number.isFinite(Number(remReqRaw))
          ? Math.trunc(Number(remReqRaw))
          : null;
      const remainingTokens =
        remTokRaw !== null && Number.isFinite(Number(remTokRaw))
          ? Math.trunc(Number(remTokRaw))
          : null;

      if (remainingRequests !== null || remainingTokens !== null) {
        void prisma.providerUsage
          .upsert({
            where: { provider: "groq" },
            create: {
              provider: "groq",
              remainingRequests,
              remainingTokens,
            },
            update: {
              ...(remainingRequests !== null ? { remainingRequests } : {}),
              ...(remainingTokens !== null ? { remainingTokens } : {}),
            },
          })
          .catch(() => {});
      }
    }
  } catch {
    // Analytics only — never interrupt chat completion.
  }
  return res;
}

const groqApiKey = process.env.GROQ_API_KEY?.trim();
const groqProvider = groqApiKey
  ? createGroq({ apiKey: groqApiKey, fetch: trackingFetch })
  : null;

export const groqAdapter: ProviderAdapter = {
  id: "groq",
  name: "Groq",
  isLocal: false,
  isConfigured: () => Boolean(process.env.GROQ_API_KEY?.trim()),
  getLanguageModel(modelId) {
    if (!groqProvider) {
      throw new Error("GROQ_API_KEY is not configured");
    }
    return groqProvider(modelId);
  },
  async fetchModels() {
    if (!this.isConfigured()) return [];
    return GROQ_MODELS;
  },
};

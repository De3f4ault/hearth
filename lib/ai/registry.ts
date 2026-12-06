import { googleAdapter } from "./providers/google";
import { groqAdapter } from "./providers/groq";
import { nvidiaAdapter } from "./providers/nvidia";
import { ollamaAdapter } from "./providers/ollama";
import { openrouterAdapter } from "./providers/openrouter";
import type { ProviderAdapter, ProviderId } from "./types";

export const PROVIDERS: ProviderAdapter[] = [
  ollamaAdapter,
  groqAdapter,
  nvidiaAdapter,
  openrouterAdapter,
  googleAdapter,
];

const providerMap = new Map<string, ProviderAdapter>(
  PROVIDERS.map((p) => [p.id, p])
);

export function getProvider(id: string): ProviderAdapter {
  const adapter = providerMap.get(id);
  if (!adapter) {
    throw new Error(`Unknown AI provider: "${id}"`);
  }
  return adapter;
}

export function isProviderId(id: string): id is ProviderId {
  return providerMap.has(id);
}

export function getProviderStatuses(): Array<{
  id: ProviderId;
  name: string;
  isLocal: boolean;
  configured: boolean;
}> {
  return PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    isLocal: p.isLocal,
    configured: Boolean(p.isConfigured()),
  }));
}

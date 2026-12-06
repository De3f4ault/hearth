import { OLLAMA_HEALTH_TIMEOUT_MS } from "@/config/constants";
import { ollamaVersionSchema } from "@/lib/validation/models";
import type { OllamaHealthStatus } from "@/types/ollama";
import { getOllamaBaseUrl, ollamaFetch } from "./client";
import { translateOllamaError } from "./errors";

export async function checkOllamaHealth(): Promise<OllamaHealthStatus> {
  const start = performance.now();
  let baseUrl = "";

  try {
    baseUrl = await getOllamaBaseUrl();
    const { response } = await ollamaFetch("/api/version", {
      method: "GET",
      timeoutMs: OLLAMA_HEALTH_TIMEOUT_MS,
    });

    const latencyMs = Math.round(performance.now() - start);

    if (!response.ok) {
      return {
        ok: false,
        baseUrl,
        latencyMs,
        error: `Ollama responded with HTTP ${response.status}`,
      };
    }

    const json: unknown = await response.json();
    const parsed = ollamaVersionSchema.safeParse(json);

    return {
      ok: true,
      baseUrl,
      latencyMs,
      version: parsed.success ? parsed.data.version : undefined,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const { error } = translateOllamaError(err, {
      baseUrl,
      operation: "health",
    });

    return {
      ok: false,
      baseUrl,
      latencyMs,
      error: error.message,
    };
  }
}

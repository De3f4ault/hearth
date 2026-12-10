import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { stopAllActiveStreams } from "@/lib/ai/active-streams";
import { getOllamaBaseUrl, ollamaFetch } from "@/lib/ollama/client";
import {
  OllamaHttpError,
  readOllamaErrorMessage,
  translateOllamaError,
} from "@/lib/ollama/errors";

export const dynamic = "force-dynamic";

const UNLOAD_TIMEOUT_MS = 10000;

const psSchema = z.object({
  models: z
    .array(
      z.object({
        name: z.string(),
      })
    )
    .default([]),
});

export async function POST() {
  const authError = await requireSession();
  if (authError) return authError;

  let baseUrl = "";
  try {
    stopAllActiveStreams("Models unloaded");
    baseUrl = await getOllamaBaseUrl();
    const { response: psRes } = await ollamaFetch("/api/ps", {
      method: "GET",
      timeoutMs: UNLOAD_TIMEOUT_MS,
    });

    if (!psRes.ok) {
      const msg = await readOllamaErrorMessage(psRes);
      throw new OllamaHttpError(psRes.status, msg);
    }

    const psJson: unknown = await psRes.json();
    const { models } = psSchema.parse(psJson);

    if (models.length === 0) {
      return apiOk({ unloaded: [] as string[] });
    }

    await Promise.all(
      models.map(async (m) => {
        const { response } = await ollamaFetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: m.name, keep_alive: 0 }),
          timeoutMs: UNLOAD_TIMEOUT_MS,
        });
        if (!response.ok) {
          const msg = await readOllamaErrorMessage(response);
          throw new OllamaHttpError(response.status, msg);
        }
      })
    );

    return apiOk({ unloaded: models.map((m) => m.name) });
  } catch (err) {
    const { status, error } = translateOllamaError(err, {
      baseUrl,
      operation: "models",
    });
    return apiFail(error, status);
  }
}

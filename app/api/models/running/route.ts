import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { getOllamaBaseUrl, ollamaFetch } from "@/lib/ollama/client";
import {
  OllamaHttpError,
  readOllamaErrorMessage,
  translateOllamaError,
} from "@/lib/ollama/errors";

export const dynamic = "force-dynamic";

const PS_TIMEOUT_MS = 5000;

const ollamaPsModelSchema = z.object({
  name: z.string(),
  model: z.string().optional(),
  size: z.number().nonnegative().default(0),
  size_vram: z.number().nonnegative().default(0),
  expires_at: z.string().optional(),
  details: z
    .object({
      parameter_size: z.string().optional(),
      quantization_level: z.string().optional(),
      family: z.string().optional(),
    })
    .optional(),
});

const ollamaPsResponseSchema = z.object({
  models: z.array(ollamaPsModelSchema).default([]),
});

export interface RunningModelInfo {
  name: string;
  sizeBytes: number;
  vramBytes: number;
  ramBytes: number;
  expiresAt: string | null;
  parameterSize: string | null;
  quantizationLevel: string | null;
}

export async function GET() {
  const authError = await requireSession();
  if (authError) return authError;

  let baseUrl = "";
  try {
    baseUrl = await getOllamaBaseUrl();
    const { response } = await ollamaFetch("/api/ps", {
      method: "GET",
      timeoutMs: PS_TIMEOUT_MS,
    });

    if (!response.ok) {
      const msg = await readOllamaErrorMessage(response);
      throw new OllamaHttpError(response.status, msg);
    }

    const json: unknown = await response.json();
    const parsed = ollamaPsResponseSchema.parse(json);

    const models: RunningModelInfo[] = parsed.models.map((m) => {
      const sizeBytes = Math.max(0, m.size);
      const vramBytes = Math.min(sizeBytes, Math.max(0, m.size_vram));
      return {
        name: m.name,
        sizeBytes,
        vramBytes,
        ramBytes: Math.max(0, sizeBytes - vramBytes),
        expiresAt: m.expires_at ?? null,
        parameterSize: m.details?.parameter_size ?? null,
        quantizationLevel: m.details?.quantization_level ?? null,
      };
    });

    const totalSizeBytes = models.reduce((acc, m) => acc + m.sizeBytes, 0);
    const totalVramBytes = models.reduce((acc, m) => acc + m.vramBytes, 0);
    const totalRamBytes = models.reduce((acc, m) => acc + m.ramBytes, 0);

    return apiOk({
      models,
      totalSizeBytes,
      totalVramBytes,
      totalRamBytes,
    });
  } catch (err) {
    const { status, error } = translateOllamaError(err, {
      baseUrl,
      operation: "models",
    });
    return apiFail(error, status);
  }
}

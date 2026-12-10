import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { listCachedModels, syncCloudModelsToCache } from "@/lib/db/models";
import { getOllamaBaseUrl } from "@/lib/ollama/client";
import { translateOllamaError } from "@/lib/ollama/errors";
import { listAndSyncModels } from "@/lib/ollama/models";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authError = await requireSession();
  if (authError) return authError;

  const cachedOnly = req.nextUrl.searchParams.get("cached") === "true";

  if (cachedOnly) {
    try {
      const models = await listCachedModels();
      return apiOk({ models, synced: false });
    } catch (err) {
      return apiFail(
        {
          code: "INTERNAL_ERROR",
          message:
            err instanceof Error
              ? err.message
              : "Failed to read cached models",
        },
        500
      );
    }
  }

  let baseUrl: string | undefined;
  try {
    baseUrl = await getOllamaBaseUrl();
    await listAndSyncModels();
    const models = await syncCloudModelsToCache();
    return apiOk({ models, synced: true });
  } catch (err) {
    const { status, error } = translateOllamaError(err, {
      baseUrl,
      operation: "models",
    });
    return apiFail(error, status);
  }
}

export async function POST() {
  const authError = await requireSession();
  if (authError) return authError;

  let baseUrl: string | undefined;
  try {
    baseUrl = await getOllamaBaseUrl();
    await listAndSyncModels();
    const models = await syncCloudModelsToCache();
    return apiOk({ models, synced: true });
  } catch (err) {
    const { status, error } = translateOllamaError(err, {
      baseUrl,
      operation: "models",
    });
    return apiFail(error, status);
  }
}

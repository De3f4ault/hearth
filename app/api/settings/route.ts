import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { getAllSettings, updateSettings } from "@/lib/db/settings";
import { resolveOllamaBaseUrl } from "@/lib/ollama/client";
import { patchSettingsSchema } from "@/lib/validation/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requireSession();
  if (authError) return authError;

  try {
    const [settings, resolved] = await Promise.all([
      getAllSettings(),
      resolveOllamaBaseUrl(),
    ]);

    return apiOk({
      settings,
      meta: {
        effectiveOllamaBaseUrl: resolved.baseUrl,
        ollamaBaseUrlSource: resolved.source,
      },
    });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to load settings",
      },
      500
    );
  }
}

export async function PATCH(req: NextRequest) {
  const authError = await requireSession();
  if (authError) return authError;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = patchSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid settings update payload",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  try {
    const settings = await updateSettings(parsed.data);
    const resolved = await resolveOllamaBaseUrl();

    return apiOk({
      settings,
      meta: {
        effectiveOllamaBaseUrl: resolved.baseUrl,
        ollamaBaseUrlSource: resolved.source,
      },
    });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to update settings",
      },
      500
    );
  }
}

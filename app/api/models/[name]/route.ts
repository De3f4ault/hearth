import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { getOllamaBaseUrl } from "@/lib/ollama/client";
import { translateOllamaError } from "@/lib/ollama/errors";
import { deleteModel, getModelDetails } from "@/lib/ollama/models";
import { modelNameSchema } from "@/lib/validation/models";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ name: string }>;
};

export async function GET(_req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { name: rawName } = await context.params;
  const parsed = modelNameSchema.safeParse(rawName);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid model name",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  let baseUrl: string | undefined;
  try {
    baseUrl = await getOllamaBaseUrl();
    const result = await getModelDetails(parsed.data);
    return apiOk(result);
  } catch (err) {
    const { status, error } = translateOllamaError(err, {
      baseUrl,
      operation: "show",
    });
    return apiFail(error, status);
  }
}

export async function DELETE(_req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { name: rawName } = await context.params;
  const parsed = modelNameSchema.safeParse(rawName);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid model name",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  let baseUrl: string | undefined;
  try {
    baseUrl = await getOllamaBaseUrl();
    await deleteModel(parsed.data);
    return apiOk({ deleted: parsed.data });
  } catch (err) {
    const { status, error } = translateOllamaError(err, {
      baseUrl,
      operation: "delete",
    });
    return apiFail(error, status);
  }
}

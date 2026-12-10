import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { cancelActivePull } from "@/lib/ollama/active-pulls";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ name: string }>;
};

export async function POST(_req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { name } = await context.params;
  const modelName = decodeURIComponent(name).trim();

  if (!modelName) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Model name is required" },
      400
    );
  }

  const cancelled = cancelActivePull(modelName);
  return apiOk({ cancelled, modelName });
}

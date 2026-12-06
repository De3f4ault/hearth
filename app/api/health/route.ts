import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { checkOllamaHealth } from "@/lib/ollama/health";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const strict = req.nextUrl.searchParams.get("strict") === "true";
  const health = await checkOllamaHealth();

  if (strict && !health.ok) {
    return apiFail(
      {
        code: "OLLAMA_UNREACHABLE",
        message: health.error ?? "Ollama is unreachable",
      },
      503
    );
  }

  return apiOk(health);
}

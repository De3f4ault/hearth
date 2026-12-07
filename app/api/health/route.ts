import { NextResponse, type NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { checkRequestSession } from "@/lib/auth/server";
import { checkOllamaHealth } from "@/lib/ollama/health";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const strict = req.nextUrl.searchParams.get("strict") === "true";
  const session = await checkRequestSession();

  if (strict && !session.ok) {
    return apiFail(
      { code: session.code, message: session.message },
      session.status
    );
  }

  // Unauthenticated callers receive minimal readiness only — never leak
  // Ollama URLs, versions, or internal diagnostics without a valid session.
  if (!session.ok) {
    return NextResponse.json({ status: "ok" }, { status: 200 });
  }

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

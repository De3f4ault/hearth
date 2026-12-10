import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { analyzeTurn } from "@/lib/chapters/analyze";

export const dynamic = "force-dynamic";

const analyzeBodySchema = z.object({
  conversationId: z.string().trim().min(1, "conversationId is required"),
  messageId: z.string().trim().min(1, "messageId is required"),
});

export async function POST(req: NextRequest) {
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

  const parsed = analyzeBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid analyze request payload",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  try {
    const result = await analyzeTurn(
      parsed.data.conversationId,
      parsed.data.messageId
    );
    return apiOk({ result });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to analyze turn",
      },
      500
    );
  }
}

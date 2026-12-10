import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { stopStreamsForConversation } from "@/lib/ai/active-streams";

export const dynamic = "force-dynamic";

const stopBodySchema = z
  .object({
    messageId: z.string().min(1).optional(),
    reason: z.string().trim().min(1).max(200).optional(),
  })
  .optional();

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  if (!id.trim()) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Conversation ID is required" },
      400
    );
  }

  let rawBody: unknown = undefined;
  try {
    const text = await req.text();
    if (text.trim()) {
      rawBody = JSON.parse(text);
    }
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = stopBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid stop payload" },
      400
    );
  }

  const reason = parsed.data?.reason ?? "Cancelled by user";
  const stopped = stopStreamsForConversation(
    id,
    reason,
    parsed.data?.messageId
  );

  return apiOk({ stopped, reason });
}

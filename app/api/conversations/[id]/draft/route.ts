import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const draftSchema = z.object({
  draftText: z.string().max(100_000).nullable(),
});

export async function PATCH(req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  if (!id.trim()) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Conversation ID is required" },
      400
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = draftSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid draft payload",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  const normalized =
    parsed.data.draftText && parsed.data.draftText.trim().length > 0
      ? parsed.data.draftText
      : null;

  try {
    const result = await prisma.conversation.updateMany({
      where: { id },
      data: { draftText: normalized },
    });

    if (result.count === 0) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }

    return apiOk({ draftText: normalized });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to save draft",
      },
      500
    );
  }
}

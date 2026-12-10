import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { analyzeTurn } from "@/lib/chapters/analyze";
import { getConversationWithMessages } from "@/lib/db/conversations";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_req: NextRequest, context: RouteContext) {
  if (process.env.NODE_ENV === "production") {
    return apiFail(
      {
        code: "UNAUTHORIZED",
        message: "analyze-all is disabled in production",
      },
      403
    );
  }

  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  if (!id.trim()) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Conversation ID is required" },
      400
    );
  }

  try {
    const convData = await getConversationWithMessages(id);
    if (!convData) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }

    const userMessages = convData.messages.filter((m) => m.role === "USER");
    let analyzed = 0;

    for (const msg of userMessages) {
      const res = await analyzeTurn(id, msg.id);
      if (res) analyzed += 1;
    }

    const concepts = await prisma.concept.count({
      where: { conversationId: id },
    });

    return apiOk({ analyzed, concepts });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to analyze conversation",
      },
      500
    );
  }
}

import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { getConversation } from "@/lib/db/conversations";
import { listMessages } from "@/lib/db/messages";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;

  try {
    const conversation = await getConversation(id);
    if (!conversation) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }

    const messages = await listMessages(id);
    return apiOk({ messages });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to list messages",
      },
      500
    );
  }
}

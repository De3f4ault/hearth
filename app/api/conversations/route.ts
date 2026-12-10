import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { createConversation, listConversations } from "@/lib/db/conversations";
import { getSetting } from "@/lib/db/settings";
import { createConversationSchema } from "@/lib/validation/chat";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requireSession();
  if (authError) return authError;

  try {
    const conversations = await listConversations();
    return apiOk({ conversations });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to list conversations",
      },
      500
    );
  }
}

export async function POST(req: NextRequest) {
  const authError = await requireSession();
  if (authError) return authError;

  let rawBody: unknown = {};
  const text = await req.text();
  if (text.trim().length > 0) {
    try {
      rawBody = JSON.parse(text);
    } catch {
      return apiFail(
        { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
        400
      );
    }
  }

  const parsed = createConversationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid conversation payload",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  try {
    const resolvedModel =
      parsed.data.model ?? (await getSetting("defaultModel"));
    if (!resolvedModel) {
      return apiFail(
        {
          code: "VALIDATION_ERROR",
          message:
            "A model is required to create a conversation (no model provided and no defaultModel configured).",
        },
        400
      );
    }

    const conversation = await createConversation({
      title: parsed.data.title,
      model: resolvedModel,
      systemPrompt: parsed.data.systemPrompt,
      parameters: parsed.data.parameters,
    });

    return apiOk({ conversation }, 201);
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to create conversation",
      },
      500
    );
  }
}

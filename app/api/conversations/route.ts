import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { createConversation, listConversations } from "@/lib/db/conversations";
import { getWorkspace } from "@/lib/db/workspaces";
import { resolveConversationModel } from "@/lib/workspaces/runtime";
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
    const workspace = parsed.data.workspaceId
      ? await getWorkspace(parsed.data.workspaceId)
      : null;
    if (parsed.data.workspaceId && !workspace) {
      return apiFail(
        {
          code: "NOT_FOUND",
          message: `Workspace "${parsed.data.workspaceId}" not found`,
        },
        404
      );
    }

    const modelResolution = await resolveConversationModel(
      parsed.data.model,
      workspace?.defaultModel,
      () => getSetting("defaultModel")
    );
    if (!modelResolution.ok) {
      return apiFail(modelResolution.error, modelResolution.status);
    }

    const conversation = await createConversation({
      title: parsed.data.title,
      model: modelResolution.model,
      systemPrompt: parsed.data.systemPrompt,
      workspaceId: parsed.data.workspaceId,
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

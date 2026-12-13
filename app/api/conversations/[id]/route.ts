import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { getWorkspace } from "@/lib/db/workspaces";
import {
  deleteConversation,
  getConversationWithMessages,
  updateConversation,
} from "@/lib/db/conversations";
import { updateConversationSchema } from "@/lib/validation/chat";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_req: NextRequest, context: RouteContext) {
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
    const result = await getConversationWithMessages(id);
    if (!result) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }
    return apiOk(result);
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to load conversation",
      },
      500
    );
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = updateConversationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid conversation update payload",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  try {
    if (parsed.data.workspaceId) {
      const workspace = await getWorkspace(parsed.data.workspaceId);
      if (!workspace) {
        return apiFail(
          {
            code: "NOT_FOUND",
            message: `Workspace "${parsed.data.workspaceId}" not found`,
          },
          404
        );
      }
    }
    const conversation = await updateConversation(id, parsed.data);
    if (!conversation) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }
    if (parsed.data.activeLeafId !== undefined) {
      const full = await getConversationWithMessages(id);
      if (full) {
        return apiOk(full);
      }
    }
    return apiOk({ conversation });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to update conversation",
      },
      500
    );
  }
}

export async function DELETE(_req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  try {
    const deleted = await deleteConversation(id);
    if (!deleted) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }
    return apiOk({ deleted: id });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to delete conversation",
      },
      500
    );
  }
}

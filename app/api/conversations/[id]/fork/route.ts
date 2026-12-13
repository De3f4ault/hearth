import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { serializeConversation } from "@/lib/db/conversations";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const forkBodySchema = z.object({
  messageId: z.string().trim().min(1, "messageId is required"),
});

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

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = forkBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid fork request payload",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  try {
    const source = await prisma.conversation.findUnique({
      where: { id },
      include: {
        messages: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        },
        chapters: {
          orderBy: [{ startTime: "asc" }, { id: "asc" }],
        },
      },
    });

    if (!source) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }

    const byId = new Map(source.messages.map((m) => [m.id, m]));
    const target = byId.get(parsed.data.messageId);
    if (!target) {
      return apiFail(
        {
          code: "NOT_FOUND",
          message: `Message "${parsed.data.messageId}" not found in conversation`,
        },
        404
      );
    }

    // Walk ancestor chain from target message (supports both USER and ASSISTANT) up to root.
    const chain: typeof source.messages = [];
    const seen = new Set<string>();
    let cursor: (typeof source.messages)[number] | undefined = target;
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      chain.push(cursor);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    chain.reverse();

    const forkTitle = source.title.endsWith(" (Fork)")
      ? source.title
      : `${source.title} (Fork)`;

    const forkedConversation = await prisma.$transaction(async (tx) => {
      const createdConv = await tx.conversation.create({
        data: {
          title: forkTitle.slice(0, 200),
          titleSource: "USER",
          model: source.model,
          systemPrompt: source.systemPrompt,
          workspaceId: source.workspaceId,
          parameters: source.parameters,
          lastMessageAt: new Date(),
        },
      });

      const oldToNewMessageId = new Map<string, string>();
      let prevMessageId: string | null = null;
      for (const msg of chain) {
        const cloned: { id: string } = await tx.message.create({
          data: {
            conversationId: createdConv.id,
            parentId: prevMessageId,
            role: msg.role,
            content: msg.content,
            reasoning: msg.reasoning,
            reasoningDurationMs: msg.reasoningDurationMs,
            model: msg.model,
            status: msg.status === "STREAMING" ? "ABORTED" : msg.status,
            errorMessage: msg.errorMessage,
            stopReason: msg.stopReason,
            finishReason: msg.finishReason,
            promptTokens: msg.promptTokens,
            completionTokens: msg.completionTokens,
          },
          select: { id: true },
        });
        oldToNewMessageId.set(msg.id, cloned.id);
        prevMessageId = cloned.id;
      }

      // Copy/remap closed chapters whose start falls on the forked ancestor chain.
      // If the fork point is mid-chapter, truncate the copied chapter to the fork leaf.
      if (prevMessageId && source.chapters.length > 0) {
        for (const ch of source.chapters) {
          const newStartId = oldToNewMessageId.get(ch.startMessageId);
          if (!newStartId) continue;

          const newEndId = oldToNewMessageId.get(ch.endMessageId);
          await tx.chapter.create({
            data: {
              conversationId: createdConv.id,
              title: ch.title,
              startMessageId: newStartId,
              endMessageId: newEndId ?? prevMessageId,
              startTime: ch.startTime,
              endTime: newEndId ? ch.endTime : target.createdAt,
            },
          });
        }
      }

      const updatedConv = await tx.conversation.update({
        where: { id: createdConv.id },
        data: { activeLeafId: prevMessageId },
      });

      return updatedConv;
    });

    return apiOk(
      { conversation: serializeConversation(forkedConversation) },
      201
    );
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to fork conversation",
      },
      500
    );
  }
}

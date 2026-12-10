import type { Message } from "@/lib/generated/prisma/client";
import type { MessageStatus } from "@/lib/generated/prisma/enums";
import type { SerializedMessage } from "@/types/chat";
import { getActiveStreamIds } from "@/lib/ai/active-streams";
import { prisma } from "./prisma";

// Convention (enforced here; never call prisma.message.* directly from routes):
// 1. Every message create/update must explicitly touch parent Conversation.updatedAt
//    because Prisma's @updatedAt does not cascade across relations.
// 2. Message queries must always ORDER BY createdAt ASC, id ASC as a stable
//    tiebreak when multiple messages are persisted within the same millisecond.

export function serializeMessage(row: Message): SerializedMessage {
  return {
    id: row.id,
    conversationId: row.conversationId,
    parentId: row.parentId,
    role: row.role,
    content: row.content,
    reasoning: row.reasoning,
    reasoningDurationMs: row.reasoningDurationMs,
    model: row.model,
    status: row.status,
    errorMessage: row.errorMessage,
    stopReason: row.stopReason,
    finishReason: row.finishReason,
    promptTokens: row.promptTokens,
    completionTokens: row.completionTokens,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getMessage(
  id: string
): Promise<(SerializedMessage & { hasChildren: boolean }) | null> {
  const row = await prisma.message.findUnique({
    where: { id },
    include: { _count: { select: { children: true } } },
  });
  if (!row) return null;
  return {
    ...serializeMessage(row),
    hasChildren: row._count.children > 0,
  };
}

export async function prepareMessageForContinue(
  id: string,
  conversationId: string,
  model: string
): Promise<SerializedMessage | null> {
  const row = await prisma.$transaction(async (tx) => {
    // Continuing resets reasoning — the model starts a fresh thought chain
    // for the continuation. Old reasoning is discarded to avoid UI confusion
    // (two reasoning blocks on one message is worse than zero).
    const updated = await tx.message.update({
      where: { id },
      data: {
        status: "STREAMING",
        model,
        reasoning: null,
        reasoningDurationMs: null,
        finishReason: null,
        stopReason: null,
        errorMessage: null,
      },
    });
    await tx.conversation.update({
      where: { id: conversationId },
      data: {
        activeLeafId: updated.id,
        lastMessageAt: new Date(),
        updatedAt: new Date(),
      },
    });
    return updated;
  });
  return serializeMessage(row);
}

export async function listMessages(
  conversationId: string
): Promise<SerializedMessage[]> {
  const rows = await prisma.message.findMany({
    where: { conversationId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map(serializeMessage);
}

export async function upsertUserMessage(input: {
  id: string;
  conversationId: string;
  parentId?: string | null;
  content: string;
}): Promise<SerializedMessage> {
  const row = await prisma.$transaction(async (tx) => {
    const existing = await tx.message.findUnique({
      where: { id: input.id },
    });

    if (existing && existing.conversationId === input.conversationId) {
      return existing;
    }

    const created = await tx.message.create({
      data: {
        // Only reuse client ID when it doesn't collide with another conversation.
        ...(existing ? {} : { id: input.id }),
        conversationId: input.conversationId,
        parentId: input.parentId ?? null,
        role: "USER",
        content: input.content,
        status: "COMPLETE",
      },
    });

    await tx.conversation.update({
      where: { id: input.conversationId },
      data: {
        lastMessageAt: new Date(),
        updatedAt: new Date(),
        draftText: null,
      },
    });

    return created;
  });

  return serializeMessage(row);
}

export async function createAssistantStreamingMessage(input: {
  conversationId: string;
  parentId?: string | null;
  model: string;
}): Promise<SerializedMessage> {
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: {
        conversationId: input.conversationId,
        parentId: input.parentId ?? null,
        role: "ASSISTANT",
        content: "",
        model: input.model,
        status: "STREAMING",
      },
    });

    await tx.conversation.update({
      where: { id: input.conversationId },
      data: {
        activeLeafId: created.id,
        lastMessageAt: new Date(),
        updatedAt: new Date(),
      },
    });

    return created;
  });

  return serializeMessage(row);
}

export async function updateStreamingMessageContent(
  id: string,
  data: {
    content: string;
    reasoning?: string | null;
    reasoningDurationMs?: number | null;
  }
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const res = await tx.message.updateMany({
      where: { id, status: "STREAMING" },
      data: {
        content: data.content,
        ...(data.reasoning !== undefined && { reasoning: data.reasoning }),
        ...(data.reasoningDurationMs !== undefined && {
          reasoningDurationMs: data.reasoningDurationMs,
        }),
      },
    });

    if (res.count > 0) {
      const msg = await tx.message.findUnique({
        where: { id },
        select: { conversationId: true },
      });
      if (msg) {
        await tx.conversation.update({
          where: { id: msg.conversationId },
          data: { lastMessageAt: new Date() },
        });
      }
    }
  });
}

const STALE_STREAM_MS = 60_000;

/**
 * Sweeps any assistant messages left in STREAMING state for > 60s (e.g. after
 * a server crash or abrupt client disconnect) and marks them ABORTED.
 */
export async function sweepStaleStreams(): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_STREAM_MS);
  const activeIds = getActiveStreamIds();
  const result = await prisma.message.updateMany({
    where: {
      status: "STREAMING",
      updatedAt: { lt: cutoff },
      ...(activeIds.length > 0 ? { id: { notIn: activeIds } } : {}),
    },
    data: {
      status: "ABORTED",
      stopReason: "Connection interrupted",
    },
  });
  return result.count;
}

/**
 * Finalizes an assistant message after streaming ends or aborts.
 * Note: AI SDK 7's `LanguageModelUsage` reports `inputTokens` / `outputTokens`,
 * which map to the schema's `promptTokens` / `completionTokens` columns
 * (Layer 2 legacy field naming).
 *
 * Returns null silently when the message no longer exists (P2025) — this
 * happens when the conversation was deleted mid-stream and cascaded.
 * Callers must handle the null return.
 */
export async function finalizeMessage(
  id: string,
  conversationId: string,
  data: {
    content: string;
    reasoning?: string | null;
    reasoningDurationMs?: number | null;
    status: Exclude<MessageStatus, "STREAMING">;
    errorMessage?: string | null;
    stopReason?: string | null;
    finishReason?: string | null;
    promptTokens?: number | null;
    completionTokens?: number | null;
  }
): Promise<SerializedMessage | null> {
  try {
    const row = await prisma.$transaction(async (tx) => {
      let updated: Message;
      try {
        updated = await tx.message.update({
          where: { id },
          data: {
            content: data.content,
            reasoning: data.reasoning ?? null,
            reasoningDurationMs: data.reasoningDurationMs ?? null,
            status: data.status,
            errorMessage: data.errorMessage ?? null,
            stopReason: data.stopReason ?? null,
            finishReason: data.finishReason ?? null,
            promptTokens: data.promptTokens ?? null,
            completionTokens: data.completionTokens ?? null,
          },
        });
      } catch (err: unknown) {
        // P2025: message was deleted (cascade from conversation delete) — silent
        // no-op. Do NOT console.error — this is an expected race, not a bug.
        if (
          typeof err === "object" &&
          err !== null &&
          "code" in err &&
          (err as { code: string }).code === "P2025"
        ) {
          return null;
        }
        throw err;
      }

      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: new Date(), updatedAt: new Date() },
      });

      return updated;
    });

    return row ? serializeMessage(row) : null;
  } catch (err: unknown) {
    // If the conversation itself was also deleted (P2025 on conversation.update),
    // treat the same way — silent no-op.
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code: string }).code === "P2025"
    ) {
      return null;
    }
    throw err;
  }
}

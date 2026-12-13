import type { Conversation, MessageRole } from "@/lib/generated/prisma/client";
import { parseConversationParameters } from "@/lib/ai/params";
import type { UpdateConversationInput } from "@/lib/validation/chat";
import type {
  ConversationParameters,
  SerializedConversation,
  SerializedMessage,
} from "@/types/chat";
import { prisma } from "./prisma";
import { serializeMessage } from "./messages";

// Row shape returned by listConversations (includes streaming count).
type ConversationWithCount = Conversation & {
  _count: { messages: number };
};

export function serializeConversation(
  row: Conversation | ConversationWithCount,
  messageCount = 0
): SerializedConversation {
  return {
    id: row.id,
    title: row.title,
    titleSource: row.titleSource,
    model: row.model,
    systemPrompt: row.systemPrompt,
    workspaceId: row.workspaceId,
    parameters: parseConversationParameters(row.parameters),
    activeLeafId: row.activeLeafId ?? null,
    draftText: row.draftText ?? null,
    isPinned: row.isPinned,
    // hasStreamingMessage is computed when the _count relation is included
    // (listConversations). For single-row fetches (getConversation, etc.) it
    // defaults to false — callers that need it must use listConversations.
    hasStreamingMessage:
      "_count" in row ? (row as ConversationWithCount)._count.messages > 0 : false,
    messageCount,
    lastMessageAt: row.lastMessageAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listConversations(): Promise<SerializedConversation[]> {
  const [rows, messageCounts] = await Promise.all([
    prisma.conversation.findMany({
      orderBy: [
        { isPinned: "desc" },
        { lastMessageAt: "desc" },
        { id: "desc" },
      ],
      include: {
        _count: {
          select: {
            // Count only STREAMING messages so the client can disable the
            // delete button during active generation.
            messages: { where: { status: "STREAMING" } },
          },
        },
      },
    }),
    prisma.message.groupBy({
      by: ["conversationId"],
      _count: { _all: true },
    }),
  ]);
  const messageCountByConversation = new Map(
    messageCounts.map(({ conversationId, _count }) => [
      conversationId,
      _count._all,
    ])
  );
  return rows.map((row) =>
    serializeConversation(
      row,
      messageCountByConversation.get(row.id) ?? 0
    )
  );
}

export interface ActivePathMessageMeta {
  id: string;
  parentId: string | null;
  role: MessageRole;
  createdAt: Date;
}

export async function getConversationActivePathMeta(id: string): Promise<{
  conversation: { id: string; activeLeafId: string | null; model: string };
  messages: ActivePathMessageMeta[];
} | null> {
  const row = await prisma.conversation.findUnique({
    where: { id },
    select: {
      id: true,
      activeLeafId: true,
      model: true,
      messages: {
        select: {
          id: true,
          parentId: true,
          role: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!row) return null;
  if (row.messages.length === 0) {
    return {
      conversation: {
        id: row.id,
        activeLeafId: row.activeLeafId,
        model: row.model,
      },
      messages: [],
    };
  }

  const byId = new Map(row.messages.map((m) => [m.id, m]));
  const leafId =
    row.activeLeafId && byId.has(row.activeLeafId)
      ? row.activeLeafId
      : row.messages[row.messages.length - 1].id;

  const pathReversed: ActivePathMessageMeta[] = [];
  const visited = new Set<string>();
  let cursor = byId.get(leafId);
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    pathReversed.push(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }

  return {
    conversation: {
      id: row.id,
      activeLeafId: row.activeLeafId,
      model: row.model,
    },
    messages: pathReversed.reverse(),
  };
}

export async function getConversationForChat(id: string): Promise<{
  conversation: SerializedConversation;
  workspaceInstructions: string | null;
} | null> {
  const row = await prisma.conversation.findUnique({
    where: { id },
    include: { workspace: { select: { instructions: true } } },
  });
  if (!row) return null;

  return {
    conversation: serializeConversation(row),
    workspaceInstructions: row.workspace?.instructions ?? null,
  };
}

export async function getConversation(
  id: string
): Promise<SerializedConversation | null> {
  const row = await prisma.conversation.findUnique({ where: { id } });
  return row ? serializeConversation(row) : null;
}

export async function getConversationWithMessages(id: string): Promise<{
  conversation: SerializedConversation;
  messages: SerializedMessage[];
} | null> {
  const row = await prisma.conversation.findUnique({
    where: { id },
    include: {
      messages: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!row) return null;

  const allMessages = row.messages;
  if (allMessages.length === 0) {
    return {
      conversation: serializeConversation(row),
      messages: [],
    };
  }

  const byId = new Map(allMessages.map((m) => [m.id, m]));
  const childrenByParent = new Map<string, typeof allMessages>();
  for (const m of allMessages) {
    const key = m.parentId ?? "__ROOT__";
    const list = childrenByParent.get(key) ?? [];
    list.push(m);
    childrenByParent.set(key, list);
  }

  const leafId =
    row.activeLeafId && byId.has(row.activeLeafId)
      ? row.activeLeafId
      : allMessages[allMessages.length - 1].id;

  // Walk up from leafId to root via parentId (cycle-guarded).
  const pathReversed: typeof allMessages = [];
  const visited = new Set<string>();
  let cursor = byId.get(leafId);
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    pathReversed.push(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }

  const activePath = pathReversed.reverse();
  const messages: SerializedMessage[] = activePath.map((m) => {
    const siblings = childrenByParent.get(m.parentId ?? "__ROOT__") ?? [m];
    const activeIndex = Math.max(
      0,
      siblings.findIndex((s) => s.id === m.id)
    );
    return {
      ...serializeMessage(m),
      branchInfo: {
        siblingIds: siblings.map((s) => s.id),
        activeIndex,
        totalSiblings: siblings.length,
      },
    };
  });

  return {
    conversation: serializeConversation(row),
    messages,
  };
}

export async function createConversation(input: {
  title?: string;
  model: string;
  systemPrompt?: string | null;
  workspaceId?: string | null;
  parameters?: ConversationParameters | null;
}): Promise<SerializedConversation> {
  const row = await prisma.conversation.create({
    data: {
      title: input.title ?? "New Chat",
      titleSource: input.title ? "USER" : "AUTO",
      model: input.model,
      systemPrompt: input.systemPrompt ?? null,
      workspaceId: input.workspaceId ?? null,
      parameters:
        input.parameters !== undefined && input.parameters !== null
          ? JSON.stringify(input.parameters)
          : null,
    },
  });

  return serializeConversation(row);
}

export async function updateConversation(
  id: string,
  input: UpdateConversationInput
): Promise<SerializedConversation | null> {
  const existing = await prisma.conversation.findUnique({ where: { id } });
  if (!existing) return null;

  const nextTitleSource =
    input.titleSource ?? (input.title !== undefined ? "USER" : undefined);

  let resolvedActiveLeafId = input.activeLeafId;
  if (typeof input.activeLeafId === "string") {
    const allMsgs = await prisma.message.findMany({
      where: { conversationId: id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, parentId: true },
    });
    const childrenMap = new Map<string, string[]>();
    for (const m of allMsgs) {
      if (!m.parentId) continue;
      const arr = childrenMap.get(m.parentId) ?? [];
      arr.push(m.id);
      childrenMap.set(m.parentId, arr);
    }
    let current = input.activeLeafId;
    const seen = new Set<string>();
    while (!seen.has(current)) {
      seen.add(current);
      const kids = childrenMap.get(current);
      if (!kids || kids.length === 0) break;
      current = kids[kids.length - 1];
    }
    resolvedActiveLeafId = current;
  }

  const row = await prisma.conversation.update({
    where: { id },
    data: {
      ...(input.title !== undefined && { title: input.title }),
      ...(nextTitleSource !== undefined && { titleSource: nextTitleSource }),
      ...(input.model !== undefined && { model: input.model }),
      ...(input.systemPrompt !== undefined && {
        systemPrompt: input.systemPrompt,
      }),
      ...(input.workspaceId !== undefined && {
        workspaceId: input.workspaceId,
      }),
      ...(input.parameters !== undefined && {
        parameters:
          input.parameters === null ? null : JSON.stringify(input.parameters),
      }),
      ...(resolvedActiveLeafId !== undefined && {
        activeLeafId: resolvedActiveLeafId,
      }),
      ...(input.isPinned !== undefined && { isPinned: input.isPinned }),
    },
  });

  return serializeConversation(row);
}

export async function deleteConversation(id: string): Promise<boolean> {
  const result = await prisma.conversation.deleteMany({
    where: { id },
  });
  return result.count > 0;
}

// TODO (Layer 10): Concurrent mutation rollback safety — commitRename and
// handleDelete in conversation-item.tsx capture a `previous` snapshot at
// handler start; overlapping mutations can restore each other's optimistic state
// on rollback. Not a v1 issue (single-user local); serialize SWR mutations
// when concurrent editing becomes more common.

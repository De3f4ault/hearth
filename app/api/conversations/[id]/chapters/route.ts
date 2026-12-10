import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import {
  filterChaptersToActivePath,
  serializeChapter,
} from "@/lib/chapters/close";
import { getConversationActivePathMeta } from "@/lib/db/conversations";
import { prisma } from "@/lib/db/prisma";
import { stripMarkdownForPreview } from "@/lib/utils";
import type { ChapterPromptPreview, SerializedChapter } from "@/types/chat";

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
    const [result, storedChapters] = await Promise.all([
      getConversationActivePathMeta(id),
      prisma.chapter.findMany({
        where: { conversationId: id },
        orderBy: [{ startTime: "asc" }, { id: "asc" }],
      }),
    ]);
    if (!result) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }

    const active = filterChaptersToActivePath(storedChapters, result.messages);
    const userMsgIds = active.flatMap(({ slice }) =>
      slice.filter((m) => m.role === "USER").map((m) => m.id)
    );
    const userContents =
      userMsgIds.length > 0
        ? await prisma.message.findMany({
            where: { id: { in: userMsgIds } },
            select: { id: true, content: true, createdAt: true },
          })
        : [];
    const contentById = new Map(userContents.map((m) => [m.id, m]));

    const chapters: SerializedChapter[] = active.map(({ chapter, slice }) => {
      const userPrompts: ChapterPromptPreview[] = [];
      for (const m of slice) {
        if (m.role !== "USER") continue;
        const row = contentById.get(m.id);
        if (!row || row.content.trim().length === 0) continue;
        const normalized = stripMarkdownForPreview(row.content);
        userPrompts.push({
          id: row.id,
          preview:
            normalized.length > 140
              ? `${normalized.slice(0, 137)}...`
              : normalized,
          createdAt: row.createdAt.toISOString(),
        });
      }
      return serializeChapter(chapter, userPrompts);
    });

    return apiOk({ chapters });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to load chapters",
      },
      500
    );
  }
}

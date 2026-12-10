import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { getConversationActivePathMeta } from "@/lib/db/conversations";
import { prisma } from "@/lib/db/prisma";
import type { SerializedConceptNode } from "@/types/chat";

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
    const result = await getConversationActivePathMeta(id);
    if (!result) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }

    const activeIds = result.messages.map((m) => m.id);
    if (activeIds.length === 0) {
      return apiOk({ nodes: [] as SerializedConceptNode[] });
    }

    const indexById = new Map<string, number>();
    for (let i = 0; i < activeIds.length; i++) {
      indexById.set(activeIds[i], i);
    }

    const links = await prisma.messageConcept.findMany({
      where: { messageId: { in: activeIds } },
      select: {
        messageId: true,
        conceptId: true,
        relation: true,
        driftScore: true,
        summary: true,
        createdAt: true,
        concept: {
          select: {
            name: true,
            parentConceptId: true,
            depth: true,
            status: true,
          },
        },
      },
    });

    // Sort strictly by activePath chronological order so inactive branches
    // or out-of-order timestamps never scramble the vertical axis.
    links.sort((a, b) => {
      const idxA = indexById.get(a.messageId) ?? 0;
      const idxB = indexById.get(b.messageId) ?? 0;
      if (idxA !== idxB) return idxA - idxB;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });

    const nodes: SerializedConceptNode[] = links.map((link) => {
      // Absolute lane computation: derived strictly from concept depth with no relation override.
      const laneIndex = Math.min(3, Math.max(0, link.concept.depth));

      return {
        messageId: link.messageId,
        conceptId: link.conceptId,
        conceptName: link.concept.name,
        parentConceptId: link.concept.parentConceptId,
        status: link.concept.status,
        relation: link.relation,
        driftScore: link.driftScore ?? 0,
        laneIndex,
        summary: link.summary,
        createdAt: link.createdAt.toISOString(),
      };
    });

    return apiOk({ nodes });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to load concepts",
      },
      500
    );
  }
}

import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const rebaseBodySchema = z.object({
  parentConceptId: z.string().trim().min(1).nullable(),
});

interface ConceptTreeRow {
  id: string;
  conversationId: string;
  name: string;
  parentConceptId: string | null;
  depth: number;
}

interface AffectedConcept {
  id: string;
  name: string;
  oldDepth: number;
  newDepth: number;
}

function collectSubtreeIds(
  rootId: string,
  childrenByParent: Map<string, ConceptTreeRow[]>
): ConceptTreeRow[] {
  const result: ConceptTreeRow[] = [];
  const queue: string[] = [rootId];
  const visited = new Set<string>([rootId]);

  while (queue.length > 0) {
    const currId = queue.shift()!;
    const children = childrenByParent.get(currId) ?? [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      result.push(child);
      queue.push(child.id);
    }
  }
  return result;
}

async function computeRebasePlan(conceptId: string, rawParentId: string | null) {
  const target = await prisma.concept.findUnique({
    where: { id: conceptId },
    select: {
      id: true,
      conversationId: true,
      name: true,
      parentConceptId: true,
      depth: true,
    },
  });
  if (!target) {
    return {
      error: {
        status: 404,
        code: "NOT_FOUND" as const,
        message: `Concept "${conceptId}" not found`,
      },
    };
  }

  const newParentId = rawParentId && rawParentId.trim() ? rawParentId.trim() : null;
  if (newParentId === target.id) {
    return {
      error: {
        status: 400,
        code: "VALIDATION_ERROR" as const,
        message: "A concept cannot be its own parent",
      },
    };
  }

  const allConcepts = await prisma.concept.findMany({
    where: { conversationId: target.conversationId },
    select: {
      id: true,
      conversationId: true,
      name: true,
      parentConceptId: true,
      depth: true,
    },
  });

  const byId = new Map(allConcepts.map((c) => [c.id, c]));
  const childrenByParent = new Map<string, ConceptTreeRow[]>();
  for (const c of allConcepts) {
    if (!c.parentConceptId) continue;
    const list = childrenByParent.get(c.parentConceptId) ?? [];
    list.push(c);
    childrenByParent.set(c.parentConceptId, list);
  }

  const descendants = collectSubtreeIds(target.id, childrenByParent);
  const descendantIds = new Set(descendants.map((d) => d.id));

  let newParent: ConceptTreeRow | null = null;
  if (newParentId) {
    newParent = byId.get(newParentId) ?? null;
    if (!newParent || newParent.conversationId !== target.conversationId) {
      return {
        error: {
          status: 400,
          code: "VALIDATION_ERROR" as const,
          message:
            "parentConceptId must reference an existing concept in the same conversation",
        },
      };
    }
    if (descendantIds.has(newParent.id)) {
      return {
        error: {
          status: 400,
          code: "VALIDATION_ERROR" as const,
          message: "Cannot rebase a concept under its own descendant (cycle)",
        },
      };
    }
  }

  const oldParent = target.parentConceptId
    ? byId.get(target.parentConceptId) ?? null
    : null;
  const delta = (newParent?.depth ?? -1) - (oldParent?.depth ?? -1);

  const affectedDescendants: AffectedConcept[] = descendants.map((d) => ({
    id: d.id,
    name: d.name,
    oldDepth: d.depth,
    newDepth: Math.max(0, d.depth + delta),
  }));

  return {
    target,
    newParentId,
    delta,
    newTargetDepth: Math.max(0, target.depth + delta),
    affectedDescendants,
  };
}

/**
 * Pre-flight GET for UI confirmation modal: reports the target's new depth and
 * all descendant concepts whose lane/depth will change on rebase.
 */
export async function GET(req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  if (!id.trim()) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Concept ID is required" },
      400
    );
  }

  const parentParam = req.nextUrl.searchParams.get("parentConceptId");
  const rawParentId =
    parentParam === null || parentParam === "" || parentParam === "null"
      ? null
      : parentParam;

  try {
    const plan = await computeRebasePlan(id, rawParentId);
    if ("error" in plan && plan.error) {
      return apiFail(
        { code: plan.error.code, message: plan.error.message },
        plan.error.status
      );
    }

    return apiOk({
      concept: {
        id: plan.target.id,
        name: plan.target.name,
        oldDepth: plan.target.depth,
        newDepth: plan.newTargetDepth,
      },
      newParentId: plan.newParentId,
      delta: plan.delta,
      affectedDescendants: plan.affectedDescendants,
    });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to preview concept rebase",
      },
      500
    );
  }
}

/**
 * Manual rebase endpoint: the ONLY path allowed to change parentConceptId after creation.
 * Recomputes depth for the target concept and every descendant synchronously in one transaction.
 */
export async function PATCH(req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  if (!id.trim()) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Concept ID is required" },
      400
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON body" },
      400
    );
  }

  const parsed = rebaseBodySchema.safeParse(body);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "parentConceptId must be a non-empty string or null",
      },
      400
    );
  }

  const startedAt = performance.now();
  try {
    const plan = await computeRebasePlan(id, parsed.data.parentConceptId);
    if ("error" in plan && plan.error) {
      return apiFail(
        { code: plan.error.code, message: plan.error.message },
        plan.error.status
      );
    }

    const updatedTarget = await prisma.$transaction(async (tx) => {
      const targetRow = await tx.concept.update({
        where: { id: plan.target.id },
        data: {
          parentConceptId: plan.newParentId,
          depth: plan.newTargetDepth,
        },
      });

      if (plan.delta !== 0 && plan.affectedDescendants.length > 0) {
        await Promise.all(
          plan.affectedDescendants.map((desc) =>
            tx.concept.update({
              where: { id: desc.id },
              data: { depth: desc.newDepth },
            })
          )
        );
      }

      return targetRow;
    });

    const durationMs = Number((performance.now() - startedAt).toFixed(2));
    return apiOk({
      concept: updatedTarget,
      delta: plan.delta,
      affectedDescendants: plan.affectedDescendants,
      durationMs,
    });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to rebase concept",
      },
      500
    );
  }
}

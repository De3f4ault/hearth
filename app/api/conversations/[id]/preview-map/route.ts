import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { parseUserMessageAttachments } from "@/lib/chat/attached-files";
import { getConversationActivePathMeta } from "@/lib/db/conversations";
import { prisma } from "@/lib/db/prisma";
import { stripMarkdownForPreview } from "@/lib/utils";
import type { ConversationPreviewMap, ConversationPreviewPoint } from "@/types/chat";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type ShiftCandidate = {
  messageId: string;
  turnIndex: number;
  conceptId: string;
  conceptName: string;
  relation: ConversationPreviewPoint["relation"];
  driftScore: number;
  summary: string | null;
};

type FallbackCandidate = {
  messageId: string;
  turnIndex: number;
};

function chooseShiftCandidates(
  candidates: ShiftCandidate[],
  limit: number
): ShiftCandidate[] {
  if (candidates.length <= limit) return candidates;

  const remaining = [...candidates];
  const selected: ShiftCandidate[] = [];
  const occupiedTurns = [1];

  while (remaining.length > 0 && selected.length < limit) {
    let bestIndex = 0;
    let bestDistance = -1;

    for (let index = 0; index < remaining.length; index += 1) {
      const candidate = remaining[index];
      const distance = Math.min(
        ...occupiedTurns.map((turnIndex) =>
          Math.abs(candidate.turnIndex - turnIndex)
        )
      );
      const best = remaining[bestIndex];

      if (
        distance > bestDistance ||
        (distance === bestDistance && candidate.turnIndex < best.turnIndex)
      ) {
        bestIndex = index;
        bestDistance = distance;
      }
    }

    const [candidate] = remaining.splice(bestIndex, 1);
    selected.push(candidate);
    occupiedTurns.push(candidate.turnIndex);
  }

  return selected.sort((a, b) => a.turnIndex - b.turnIndex);
}

function getPreviewPointLimit(
  totalUserTurns: number,
  qualifyingPivotCount: number
): number {
  if (totalUserTurns >= 18 && qualifyingPivotCount >= 4) return 5;
  if (totalUserTurns >= 12 && qualifyingPivotCount >= 3) return 4;
  return 3;
}

function chooseFallbackCandidates(
  userMessages: { id: string }[],
  excludedMessageIds: Set<string>,
  limit: number
): FallbackCandidate[] {
  const remaining = userMessages
    .map((message, index) => ({
      messageId: message.id,
      turnIndex: index + 1,
    }))
    .filter((message) => !excludedMessageIds.has(message.messageId));
  const occupiedTurns = userMessages
    .map((message, index) =>
      excludedMessageIds.has(message.id) ? index + 1 : null
    )
    .filter((turnIndex): turnIndex is number => turnIndex !== null);
  const selected: FallbackCandidate[] = [];

  while (remaining.length > 0 && selected.length < limit) {
    let bestIndex = 0;
    let bestDistance = -1;

    for (let index = 0; index < remaining.length; index += 1) {
      const candidate = remaining[index];
      const distance =
        occupiedTurns.length > 0
          ? Math.min(
              ...occupiedTurns.map((turnIndex) =>
                Math.abs(candidate.turnIndex - turnIndex)
              )
            )
          : candidate.turnIndex;
      const best = remaining[bestIndex];

      if (
        distance > bestDistance ||
        (distance === bestDistance && candidate.turnIndex < best.turnIndex)
      ) {
        bestIndex = index;
        bestDistance = distance;
      }
    }

    const [candidate] = remaining.splice(bestIndex, 1);
    selected.push(candidate);
    occupiedTurns.push(candidate.turnIndex);
  }

  return selected;
}

function previewText(content: string): {
  text: string;
  hasPastedContent: boolean;
} {
  const { attachments, promptText } = parseUserMessageAttachments(content);
  const hasPastedContent = attachments.some(
    (attachment) => attachment.kind === "pasted"
  );
  const sourceText =
    promptText.trim() ||
    attachments.map((attachment) => attachment.filename).join(" ");
  const normalized = stripMarkdownForPreview(sourceText)
    .replace(/\s+/g, " ")
    .trim();

  return {
    text: normalized.length > 140 ? `${normalized.slice(0, 137)}...` : normalized,
    hasPastedContent,
  };
}

function normalizePreviewText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function isSubstantiveFollowUp(text: string): boolean {
  const normalized = normalizePreviewText(text);
  return (
    normalized.length > 0 &&
    !/^(?:ok|okay|yes|no|sure|thanks|thank you|continue|go on|keep going|next|proceed|do it|sounds good|got it|understood|please)$/.test(
      normalized
    )
  );
}

export async function GET(_request: NextRequest, context: RouteContext) {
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
    const activePath = await getConversationActivePathMeta(id);
    if (!activePath) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }

    const userMessages = activePath.messages.filter(
      (message) => message.role === "USER"
    );
    if (userMessages.length === 0) {
      return apiOk({ totalUserTurns: 0, points: [] } satisfies ConversationPreviewMap);
    }

    const links = await prisma.messageConcept.findMany({
      where: { messageId: { in: userMessages.map((message) => message.id) } },
      select: {
        messageId: true,
        conceptId: true,
        relation: true,
        driftScore: true,
        summary: true,
        createdAt: true,
        concept: { select: { name: true } },
      },
      orderBy: [{ createdAt: "asc" }, { messageId: "asc" }],
    });

    const linksByMessageId = new Map<
      string,
      (typeof links)[number][]
    >();
    for (const link of links) {
      const current = linksByMessageId.get(link.messageId) ?? [];
      current.push(link);
      linksByMessageId.set(link.messageId, current);
    }

    const firstUserMessage = userMessages[0];
    const firstLink = linksByMessageId.get(firstUserMessage.id)?.[0] ?? null;
    const seenConceptIds = new Set(
      firstLink ? [firstLink.conceptId] : []
    );
    const candidates: ShiftCandidate[] = [];

    for (let index = 1; index < userMessages.length; index += 1) {
      const message = userMessages[index];
      const messageLinks = linksByMessageId.get(message.id) ?? [];
      const candidate = messageLinks.find(
        (link) =>
          !seenConceptIds.has(link.conceptId) &&
          (link.relation !== "continue_branch" ||
            (link.driftScore ?? 0) >= 0.7)
      );
      if (!candidate) continue;

      seenConceptIds.add(candidate.conceptId);
      candidates.push({
        messageId: message.id,
        turnIndex: index + 1,
        conceptId: candidate.conceptId,
        conceptName: candidate.concept.name,
        relation: candidate.relation,
        driftScore: candidate.driftScore ?? 0,
        summary: candidate.summary,
      });
    }

    const pointLimit = getPreviewPointLimit(
      userMessages.length,
      candidates.length
    );
    const selectedShifts = chooseShiftCandidates(candidates, pointLimit - 1);
    const selectedMessageIds = [
      firstUserMessage.id,
      ...selectedShifts.map((candidate) => candidate.messageId),
    ];
    const fallbackCount = Math.max(0, pointLimit - 1 - selectedShifts.length);
    const fallbackCandidates = chooseFallbackCandidates(
      userMessages,
      new Set(selectedMessageIds),
      fallbackCount > 0 ? fallbackCount + 2 : 0
    );
    const selectedMessages = await prisma.message.findMany({
      where: {
        conversationId: id,
        id: {
          in: [
            ...selectedMessageIds,
            ...fallbackCandidates.map((candidate) => candidate.messageId),
          ],
        },
      },
      select: { id: true, content: true },
    });
    const contentByMessageId = new Map(
      selectedMessages.map((message) => [message.id, message.content])
    );

    const points: ConversationPreviewPoint[] = [];
    const anchorContent = contentByMessageId.get(firstUserMessage.id);
    if (anchorContent?.trim()) {
      const preview = previewText(anchorContent);
      points.push({
        kind: "anchor",
        messageId: firstUserMessage.id,
        turnIndex: 1,
        prompt: preview.text,
        hasPastedContent: preview.hasPastedContent,
        conceptName: firstLink?.concept.name ?? null,
        relation: firstLink?.relation ?? null,
        summary: firstLink?.summary?.trim() || null,
      });
    }

    const seenPreviewTexts = new Set(
      points.map((point) => normalizePreviewText(point.prompt))
    );
    for (const candidate of selectedShifts) {
      const content = contentByMessageId.get(candidate.messageId);
      if (!content?.trim()) continue;
      const preview = previewText(content);
      points.push({
        kind: "shift",
        messageId: candidate.messageId,
        turnIndex: candidate.turnIndex,
        prompt: preview.text,
        hasPastedContent: preview.hasPastedContent,
        conceptName: candidate.conceptName,
        relation: candidate.relation,
        summary: candidate.summary?.trim() || null,
      });
      seenPreviewTexts.add(normalizePreviewText(preview.text));
    }

    let fallbackPointsAdded = 0;
    for (const candidate of fallbackCandidates) {
      const content = contentByMessageId.get(candidate.messageId);
      if (!content?.trim()) continue;
      const preview = previewText(content);
      const normalized = normalizePreviewText(preview.text);
      if (
        !isSubstantiveFollowUp(preview.text) ||
        seenPreviewTexts.has(normalized)
      ) {
        continue;
      }

      points.push({
        kind: "follow_up",
        messageId: candidate.messageId,
        turnIndex: candidate.turnIndex,
        prompt: preview.text,
        hasPastedContent: preview.hasPastedContent,
        conceptName: null,
        relation: null,
        summary: null,
      });
      seenPreviewTexts.add(normalized);
      fallbackPointsAdded += 1;
      if (fallbackPointsAdded >= fallbackCount) break;
    }

    points.sort((a, b) => a.turnIndex - b.turnIndex);
    return apiOk({
      totalUserTurns: userMessages.length,
      points,
    } satisfies ConversationPreviewMap);
  } catch (error) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Failed to load conversation preview",
      },
      500
    );
  }
}

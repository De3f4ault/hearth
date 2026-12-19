/**
 * Phase 2: Semantic Concept Ledger.
 * - `status: "cleared"` is RESERVED for Phase 3 (return-to-anchor flow).
 * - Missing parent concepts become roots (with warn log).
 * - Analysis is serialized per-conversation to avoid upsert races.
 */

import { z } from "zod";
import { runLightweightText } from "@/lib/ai/lightweight-chain";
import { getConversationWithMessages } from "@/lib/db/conversations";
import { prisma } from "@/lib/db/prisma";
import type { Concept, MessageConcept } from "@/lib/generated/prisma/client";
import type { SerializedMessage } from "@/types/chat";

const ANALYZE_SYSTEM_PROMPT = `You are a semantic analyzer. Based on the last 3 messages, the Active concept, and the current Concept Ledger, return a JSON object classifying the latest turn.

Relations:
- "anchor": New root-level topic (no parent).
- "prerequisite_dive": New child concept one level deeper under the current active concept.
- "continue_branch": Same concept as the active one, continuing or clarifying it without starting a new node.
- "return_to_main": Turn connects back to an existing ancestor concept in the ledger.
- "sibling_topic": New concept at the same level sharing the active concept's parent.

Anaphora Rule:
- If the user's prompt contains no new technical terms and appears to reference a prior turn (e.g., "explain that", "tell me more", "continue"), return "relation": "continue_branch" using the exact same "concept_name" as the Active concept marked in the ledger context.

Drift Score Rubric:
- 0.0 to 0.2: Directly answering the main user question or continuing the current active topic.
- 0.3 to 0.6: Prerequisite dive, sibling topic, or minor clarification.
- 0.7 to 1.0: Tangent or unrelated topic change.

Summary Rules:
- Write 1-2 concise sentences (max 280 chars) as a study-note tooltip, NOT a log entry.
- Never start with "The user", "The assistant", or "This turn".
- Lead with the core takeaway or concrete mechanism from the answer, then explicitly connect it to the active/parent concept (why it branches here or what it unlocks).

Output JSON only:
{
  "concept_name": "short-kebab-case-name",
  "parent_concept_name": "existing-concept-name-or-null",
  "relation": "anchor" | "prerequisite_dive" | "continue_branch" | "return_to_main" | "sibling_topic",
  "drift_score": 0.5,
  "summary": "Core takeaway first, connected to the active/parent concept."
}`;

const analyzeResultSchema = z.object({
  concept_name: z.string().trim().min(1),
  parent_concept_name: z.string().trim().nullable().optional(),
  relation: z
    .enum([
      "anchor",
      "prerequisite_dive",
      "continue_branch",
      "return_to_main",
      "sibling_topic",
    ])
    .optional(),
  drift_score: z.number().min(0).max(1).optional(),
  summary: z.string().trim().max(320).optional(),
});

export interface AnalyzeClassification {
  concept_name: string;
  parent_concept_name: string | null;
  relation:
    | "anchor"
    | "prerequisite_dive"
    | "continue_branch"
    | "return_to_main"
    | "sibling_topic";
  drift_score: number | null;
  summary: string | null;
}

export interface AnalyzeTurnResult {
  classification: AnalyzeClassification;
  concept: Concept;
  messageConcept: MessageConcept;
}

const globalForAnalyze = globalThis as typeof globalThis & {
  __hearthAnalyzeQueues?: Map<string, Promise<unknown>>;
};

const analyzeQueues: Map<string, Promise<unknown>> =
  globalForAnalyze.__hearthAnalyzeQueues ??
  (globalForAnalyze.__hearthAnalyzeQueues = new Map<string, Promise<unknown>>());

function toKebabCase(raw: string): string {
  const normalized = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return normalized || "general";
}

export function parseAnalyzeResponse(
  raw: string | null
): AnalyzeClassification | null {
  if (!raw) return null;

  const cleaned = raw
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();

  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;

  try {
    const parsed = analyzeResultSchema.safeParse(JSON.parse(match[0]));
    if (!parsed.success) return null;

    const rawParent = parsed.data.parent_concept_name;
    const parentName =
      rawParent && rawParent.toLowerCase() !== "null"
        ? toKebabCase(rawParent)
        : null;

    return {
      concept_name: toKebabCase(parsed.data.concept_name),
      parent_concept_name: parentName,
      relation: parsed.data.relation ?? "anchor",
      drift_score: parsed.data.drift_score ?? null,
      summary: parsed.data.summary?.trim() || null,
    };
  } catch {
    return null;
  }
}

function excerptMessage(content: string, headChars = 700, tailChars = 500): string {
  const maxLen = headChars + tailChars;
  if (content.length <= maxLen) return content;
  return `${content.slice(0, headChars)}\n[...]\n${content.slice(-tailChars)}`;
}

function buildAnalyzePrompt(
  recentMessages: SerializedMessage[],
  activeConcepts: Array<{ name: string; parent: { name: string } | null }>,
  activeConceptName: string | null
): string {
  const ledgerJson = JSON.stringify(
    activeConcepts.map((c) => ({
      name: c.name,
      parent: c.parent?.name ?? null,
    }))
  );

  const transcript = recentMessages
    .map(
      (m) =>
        `${m.role === "USER" ? "User" : "Assistant"}: ${
          m.role === "ASSISTANT"
            ? excerptMessage(m.content, 700, 500)
            : m.content.slice(0, 600)
        }`
    )
    .join("\n\n");

  return `Active concept: ${activeConceptName ?? "none"}\nLedger: ${ledgerJson}\n\nRecent messages:\n${transcript}`;
}

type TriggerRule =
  | "substring_hit"
  | "short_prompt_continuation"
  | "fifth_turn_force"
  | "no_match"
  | "no_active_concept";

interface TriggerDecision {
  skipLlm: boolean;
  rule: TriggerRule;
  matchedConceptName: string | null;
}

function kebabJaccard(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split("-"));
  const setB = new Set(b.toLowerCase().split("-"));
  const intersection = [...setA].filter((w) => setB.has(w)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}

function matchesConceptName(lowerText: string, conceptName: string): boolean {
  const rawName = conceptName.toLowerCase();
  const spacedName = rawName.replace(/-/g, " ");
  return (
    lowerText.includes(rawName) ||
    lowerText.includes(spacedName) ||
    lowerText.includes(`${spacedName}s`)
  );
}

// TUNING_REQUIRED: Unvalidated heuristic pending real usage data.
// Known accepted tradeoff: misses anaphora-style continuations ("explain that differently")
// when >= 3 words, which fall through to ANALYZE_SYSTEM_PROMPT's anaphora rule.
function evaluateAnalyzeTrigger(params: {
  userText: string;
  activeConceptId: string | null;
  conceptById: Map<string, { id: string; name: string; parentConceptId: string | null }>;
  allConcepts: Array<{ id: string; name: string }>;
  turnsSinceLastLlm: number;
}): TriggerDecision {
  const { userText, activeConceptId, conceptById, allConcepts, turnsSinceLastLlm } = params;
  if (!activeConceptId || !conceptById.has(activeConceptId)) {
    return { skipLlm: false, rule: "no_active_concept", matchedConceptName: null };
  }

  const lowerText = userText.toLowerCase();

  // 1. Substring match in the active concept's ancestor chain -> continue_branch.
  let cursor: string | null = activeConceptId;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const node = conceptById.get(cursor);
    if (!node) break;
    if (matchesConceptName(lowerText, node.name)) {
      return {
        skipLlm: true,
        rule: "substring_hit",
        matchedConceptName: node.name,
      };
    }
    cursor = node.parentConceptId;
  }

  // 2. Short prompt (< 3 words) with no concept-name substring anywhere in the conversation -> continue_branch.
  const wordCount = userText.trim() ? userText.trim().split(/\s+/).length : 0;
  const matchesAnyConversationConcept = allConcepts.some((c) =>
    matchesConceptName(lowerText, c.name)
  );
  if (wordCount < 3 && !matchesAnyConversationConcept) {
    return {
      skipLlm: true,
      rule: "short_prompt_continuation",
      matchedConceptName: conceptById.get(activeConceptId)?.name ?? null,
    };
  }

  // 3. Every 5th user turn since the last LLM call -> force LLM call.
  if (turnsSinceLastLlm >= 5) {
    return { skipLlm: false, rule: "fifth_turn_force", matchedConceptName: null };
  }

  // 4. Default -> call LLM classifier.
  return { skipLlm: false, rule: "no_match", matchedConceptName: null };
}

async function runAnalyzeTurnInternal(
  conversationId: string,
  messageId: string
): Promise<AnalyzeTurnResult | null> {
  // 1. Idempotency: skip if this message already has a concept link.
  const existingLink = await prisma.messageConcept.findFirst({
    where: { messageId },
  });
  if (existingLink) return null;

  // 2. Load active branch messages up to messageId (+ immediate reply if present)
  // and the conversation's Concept Ledger.
  const convData = await getConversationWithMessages(conversationId);
  if (!convData || convData.messages.length === 0) return null;

  const targetIdx = convData.messages.findIndex((m) => m.id === messageId);
  if (targetIdx === -1) return null;

  const nextMsg = convData.messages[targetIdx + 1];
  const sliceEnd =
    nextMsg && nextMsg.role === "ASSISTANT" ? targetIdx + 2 : targetIdx + 1;
  const recentMessages = convData.messages.slice(
    Math.max(0, sliceEnd - 3),
    sliceEnd
  );

  const priorMessageIds = convData.messages
    .slice(0, targetIdx)
    .map((m) => m.id);

  const [activeConcepts, priorLinks] = await Promise.all([
    prisma.concept.findMany({
      where: { conversationId, status: "active" },
      include: { parent: { select: { name: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    priorMessageIds.length > 0
      ? prisma.messageConcept.findMany({
          where: { messageId: { in: priorMessageIds } },
          select: { messageId: true, conceptId: true, relation: true },
        })
      : Promise.resolve([]),
  ]);

  const linkByMsgId = new Map(priorLinks.map((l) => [l.messageId, l]));
  let activeConceptId: string | null = null;
  let turnsSinceLastLlm = 0;
  for (let i = targetIdx - 1; i >= 0; i--) {
    const link = linkByMsgId.get(convData.messages[i].id);
    if (!link) continue;
    if (!activeConceptId) {
      activeConceptId = link.conceptId;
    }
    if (link.relation === "continue_branch") {
      turnsSinceLastLlm += 1;
    } else {
      break;
    }
  }

  const conceptById = new Map(
    activeConcepts.map((c) => [
      c.id,
      { id: c.id, name: c.name, parentConceptId: c.parentConceptId, depth: c.depth },
    ])
  );
  const activeConcept = activeConceptId ? conceptById.get(activeConceptId) ?? null : null;

  const trigger = evaluateAnalyzeTrigger({
    userText: convData.messages[targetIdx].content,
    activeConceptId,
    conceptById,
    allConcepts: activeConcepts,
    turnsSinceLastLlm: turnsSinceLastLlm + 1,
  });

  console.log(
    JSON.stringify({
      tag: "analyze:trigger",
      turnId: messageId,
      skipped: trigger.skipLlm,
      rule: trigger.rule,
      activeConcept: activeConcept?.name ?? null,
    })
  );

  let classification: AnalyzeClassification;
  if (trigger.skipLlm && activeConcept) {
    classification = {
      concept_name: activeConcept.name,
      parent_concept_name: null,
      relation: "continue_branch",
      drift_score: 0.1,
      summary: null,
    };
  } else {
    // 3. Run classifier via lib/ai/lightweight-chain.ts OUTSIDE any DB transaction.
    // Validate JSON parseability per candidate so malformed non-empty responses
    // trigger failover to the next provider instead of polluting the ledger.
    const raw = await runLightweightText({
      system: ANALYZE_SYSTEM_PROMPT,
      prompt: buildAnalyzePrompt(
        recentMessages,
        activeConcepts,
        activeConcept?.name ?? null
      ),
      temperature: 0.2,
      maxOutputTokens: 280,
      fallbackModelId: convData.conversation.model,
      localNumPredict: 240,
      validateResponse: (text) => parseAnalyzeResponse(text) !== null,
    });
    const parsed = parseAnalyzeResponse(raw);
    if (!parsed) {
      console.warn(
        JSON.stringify({
          tag: "analyze:error",
          turnId: messageId,
          conversationId,
          reason:
            raw === null
              ? "all_providers_failed_or_invalid"
              : "parse_failed_after_validation",
        })
      );
      return null;
    }
    classification = parsed;
  }

  // 4. Short SQLite transaction: resolve parent (same conversationId) -> write-once Concept -> link MessageConcept.
  return prisma.$transaction(async (tx) => {
    const existingConcept = await tx.concept.findUnique({
      where: {
        conversationId_name: {
          conversationId,
          name: classification.concept_name,
        },
      },
    });

    let resolvedParentId: string | null = null;
    if (classification.relation === "sibling_topic" && activeConcept) {
      // Single-source-of-truth: sibling shares activeConcept's parentConceptId.
      resolvedParentId = activeConcept.parentConceptId;
    } else if (
      classification.parent_concept_name &&
      classification.parent_concept_name !== classification.concept_name
    ) {
      const parentRow = await tx.concept.findUnique({
        where: {
          conversationId_name: {
            conversationId,
            name: classification.parent_concept_name,
          },
        },
        select: { id: true, conversationId: true },
      });

      if (!parentRow || parentRow.conversationId !== conversationId) {
        console.warn(
          `[analyze] parent concept "${classification.parent_concept_name}" not found in conversation ${conversationId}. Creating root concept.`
        );
      } else {
        resolvedParentId = parentRow.id;
      }
    } else if (
      classification.relation === "prerequisite_dive" &&
      activeConcept &&
      activeConcept.name !== classification.concept_name
    ) {
      resolvedParentId = activeConcept.id;
    }

    let concept: Concept;
    if (existingConcept) {
      // Write-once parent: never overwrite parentConceptId or depth on update.
      if (
        resolvedParentId &&
        resolvedParentId !== existingConcept.parentConceptId
      ) {
        console.warn(
          `[analyze] discarding parent suggestion "${classification.parent_concept_name}" for existing concept "${existingConcept.name}" (keeping write-once parentConceptId=${existingConcept.parentConceptId ?? "null"})`
        );
      }
      concept = await tx.concept.update({
        where: { id: existingConcept.id },
        data: { status: "active" },
      });
    } else {
      // Always derive depth from the assigned parent row (never copy a sibling's depth).
      let depth = 0;
      if (resolvedParentId) {
        const parentRow = await tx.concept.findFirst({
          where: { id: resolvedParentId, conversationId },
          select: { depth: true },
        });
        if (parentRow) {
          depth = parentRow.depth + 1;
        } else {
          resolvedParentId = null;
        }
      }

      concept = await tx.concept.create({
        data: {
          conversationId,
          name: classification.concept_name,
          parentConceptId: resolvedParentId,
          depth,
          status: "active",
        },
      });

      if (classification.relation !== "anchor") {
        const parentConcept = resolvedParentId
          ? activeConcepts.find((c) => c.id === resolvedParentId)
          : undefined;
        const redundantWithParent =
          parentConcept !== undefined &&
          kebabJaccard(parentConcept.name, classification.concept_name) >= 0.5;

        const siblings = activeConcepts.filter(
          (c) => c.parentConceptId === resolvedParentId && c.id !== concept.id
        );
        const matchedSibling = siblings.find(
          (s) => kebabJaccard(s.name, classification.concept_name) >= 0.5
        );

        if (redundantWithParent || matchedSibling) {
          console.log(
            JSON.stringify({
              tag: "analyze:flag",
              conceptId: concept.id,
              conceptName: classification.concept_name,
              relation: classification.relation,
              resolvedParentId,
              matchedName: redundantWithParent
                ? parentConcept.name
                : matchedSibling!.name,
              matchType: redundantWithParent ? "parent" : "sibling",
            })
          );
        }
      }
    }

    const messageConcept = await tx.messageConcept.upsert({
      where: {
        messageId_conceptId: {
          messageId,
          conceptId: concept.id,
        },
      },
      create: {
        messageId,
        conceptId: concept.id,
        relation: classification.relation,
        driftScore: classification.drift_score,
        summary: classification.summary,
      },
      update: {},
    });

    return { classification, concept, messageConcept };
  });
}

/**
 * Serializes concept analysis per conversationId to prevent concurrent upserts
 * on the same Concept row (P2002) while preserving turn ordering.
 */
export function analyzeTurn(
  conversationId: string,
  messageId: string
): Promise<AnalyzeTurnResult | null> {
  const prev = analyzeQueues.get(conversationId) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(() => runAnalyzeTurnInternal(conversationId, messageId));

  analyzeQueues.set(conversationId, next);
  return next.finally(() => {
    if (analyzeQueues.get(conversationId) === next) {
      analyzeQueues.delete(conversationId);
    }
  });
}

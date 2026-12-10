import type { Chapter } from "@/lib/generated/prisma/client";
import { runLightweightText } from "@/lib/ai/lightweight-chain";
import { getConversationWithMessages } from "@/lib/db/conversations";
import { prisma } from "@/lib/db/prisma";
import { stripMarkdownForPreview } from "@/lib/utils";
import type {
  ChapterPromptPreview,
  SerializedChapter,
  SerializedMessage,
} from "@/types/chat";

export const CHAPTER_GAP_MS = 30 * 60 * 1000;
export const CHAPTER_MAX_MESSAGES = 20;

const CHAPTER_TITLE_PROMPT =
  "Generate a concise 4-6 word chapter title summarizing the main topic of this conversation segment. Do not use quotes, numbering, or trailing punctuation. Only output the title.";

const globalForChapters = globalThis as typeof globalThis & {
  __hearthActiveChapterJobs?: Set<string>;
};

const activeChapterJobs: Set<string> =
  globalForChapters.__hearthActiveChapterJobs ??
  (globalForChapters.__hearthActiveChapterJobs = new Set<string>());

function cleanChapterTitle(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, " ")
    .trim()
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "")
    .replace(/[.!?:;]+$/, "")
    .trim()
    .split(/\s+/)
    .slice(0, 6)
    .join(" ")
    .slice(0, 80);
}

function formatPlaceholderTitle(date: Date): string {
  const formatted = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  return `Untitled — ${formatted}`;
}

export function extractChapterPrompts(
  messages: SerializedMessage[]
): ChapterPromptPreview[] {
  return messages
    .filter((m) => m.role === "USER" && m.content.trim().length > 0)
    .map((m) => {
      const normalized = stripMarkdownForPreview(m.content);
      return {
        id: m.id,
        preview:
          normalized.length > 140
            ? `${normalized.slice(0, 137)}...`
            : normalized,
        createdAt: m.createdAt,
      };
    });
}

export function serializeChapter(
  row: Chapter,
  userPrompts: ChapterPromptPreview[] = []
): SerializedChapter {
  return {
    id: row.id,
    conversationId: row.conversationId,
    title: row.title,
    startMessageId: row.startMessageId,
    endMessageId: row.endMessageId,
    startTime: row.startTime.toISOString(),
    endTime: row.endTime.toISOString(),
    userPrompts,
  };
}

/**
 * Filters a conversation's stored chapters to those whose start and end
 * messages both lie on the currently active branch path in valid order.
 */
export function filterChaptersToActivePath<T extends { id: string }>(
  chapters: Chapter[],
  activePath: T[]
): Array<{ chapter: Chapter; slice: T[] }> {
  if (chapters.length === 0 || activePath.length === 0) return [];

  const indexById = new Map<string, number>();
  for (let i = 0; i < activePath.length; i++) {
    indexById.set(activePath[i].id, i);
  }

  const valid: Array<{ chapter: Chapter; slice: T[] }> = [];
  for (const chapter of chapters) {
    const startIdx = indexById.get(chapter.startMessageId);
    const endIdx = indexById.get(chapter.endMessageId);
    if (startIdx === undefined || endIdx === undefined || endIdx < startIdx) {
      continue;
    }
    valid.push({
      chapter,
      slice: activePath.slice(startIdx, endIdx + 1),
    });
  }
  return valid;
}

function buildChapterTranscript(slice: SerializedMessage[]): string {
  const nonEmpty = slice.filter((m) => m.content.trim().length > 0);
  // Sample head and tail if the segment is long so title-gen stays fast and focused.
  const sampled =
    nonEmpty.length <= 8
      ? nonEmpty
      : [...nonEmpty.slice(0, 4), ...nonEmpty.slice(-4)];

  return sampled
    .map(
      (m) =>
        `${m.role === "USER" ? "User" : "Assistant"}: ${m.content.slice(0, 400)}`
    )
    .join("\n\n");
}

export async function closeAndTitleChapter(params: {
  conversationId: string;
  slice: SerializedMessage[];
  fallbackModelId: string;
}): Promise<SerializedChapter | null> {
  const { conversationId, slice, fallbackModelId } = params;
  if (slice.length === 0) return null;

  const startMsg = slice[0];
  const endMsg = slice[slice.length - 1];
  const lockKey = `${conversationId}:${startMsg.id}`;

  if (activeChapterJobs.has(lockKey)) {
    return null;
  }

  activeChapterJobs.add(lockKey);
  try {
    const existing = await prisma.chapter.findUnique({
      where: {
        conversationId_startMessageId: {
          conversationId,
          startMessageId: startMsg.id,
        },
      },
    });
    if (existing) {
      return serializeChapter(existing, extractChapterPrompts(slice));
    }

    const startTime = new Date(startMsg.createdAt);
    const endTime = new Date(endMsg.createdAt);
    const transcript = buildChapterTranscript(slice);

    // Run LLM generation strictly outside any SQLite transaction.
    let title = "";
    if (transcript.length > 0) {
      const raw = await runLightweightText({
        system: CHAPTER_TITLE_PROMPT,
        prompt: transcript,
        temperature: 0.3,
        maxOutputTokens: 64,
        fallbackModelId,
        localNumPredict: 24,
      });
      if (raw) {
        title = cleanChapterTitle(raw);
      }
    }

    if (!title) {
      title = formatPlaceholderTitle(startTime);
    }

    const row = await prisma.chapter.upsert({
      where: {
        conversationId_startMessageId: {
          conversationId,
          startMessageId: startMsg.id,
        },
      },
      create: {
        conversationId,
        title,
        startMessageId: startMsg.id,
        endMessageId: endMsg.id,
        startTime,
        endTime,
      },
      update: {},
    });

    return serializeChapter(row, extractChapterPrompts(slice));
  } finally {
    activeChapterJobs.delete(lockKey);
  }
}

/**
 * Checks the active branch of a conversation and closes ALL pending chapter
 * boundaries (> 30 min gap OR > 20 messages) in a serialized while loop.
 *
 * By design, this runs on stream completion (`COMPLETE`), so dormant historical
 * conversations backfill on their next completed turn rather than via a batch job.
 * Iterations are deliberately sequential (`await`ed) to respect SQLite's
 * single-writer lock.
 */
export async function maybeCloseChapter(
  conversationId: string
): Promise<SerializedChapter[]> {
  const result = await getConversationWithMessages(conversationId);
  if (!result) return [];

  const { conversation, messages: activePath } = result;
  if (activePath.length < 2) return [];

  const storedChapters = await prisma.chapter.findMany({
    where: { conversationId },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
  });

  const activeChapters = filterChaptersToActivePath(storedChapters, activePath);
  const indexById = new Map<string, number>();
  for (let i = 0; i < activePath.length; i++) {
    indexById.set(activePath[i].id, i);
  }

  let openStartIdx = 0;
  if (activeChapters.length > 0) {
    const lastClosed = activeChapters[activeChapters.length - 1].chapter;
    const lastEndIdx = indexById.get(lastClosed.endMessageId);
    if (lastEndIdx !== undefined) {
      openStartIdx = lastEndIdx + 1;
    }
  }

  const created: SerializedChapter[] = [];

  while (openStartIdx < activePath.length) {
    const openWindow = activePath.slice(openStartIdx);
    if (openWindow.length < 2) break;

    let closeEndOffset: number | null = null;

    // Rule 1: > 30 minute gap between consecutive messages closes the prior segment.
    for (let i = 1; i < openWindow.length; i++) {
      const prevTime = new Date(openWindow[i - 1].createdAt).getTime();
      const currTime = new Date(openWindow[i].createdAt).getTime();
      if (currTime - prevTime > CHAPTER_GAP_MS) {
        closeEndOffset = i - 1;
        break;
      }
      // Rule 2: > 20 messages in the current chapter closes at message 20 (index 19).
      if (i >= CHAPTER_MAX_MESSAGES) {
        closeEndOffset = CHAPTER_MAX_MESSAGES - 1;
        break;
      }
    }

    if (closeEndOffset === null) {
      break;
    }

    const slice = openWindow.slice(0, closeEndOffset + 1);
    const closed = await closeAndTitleChapter({
      conversationId,
      slice,
      fallbackModelId: conversation.model,
    });

    if (closed) {
      created.push(closed);
    }

    openStartIdx += closeEndOffset + 1;
  }

  return created;
}

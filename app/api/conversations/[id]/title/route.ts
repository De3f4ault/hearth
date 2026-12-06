import type { NextRequest } from "next/server";
import { generateText } from "ai";
import { apiFail, apiOk } from "@/lib/api-response";
import { getProvider } from "@/lib/ai/registry";
import {
  getConversationWithMessages,
  updateConversation,
} from "@/lib/db/conversations";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const TITLE_PROMPT =
  "Generate a short, concise 3-5 word title for this conversation. Do not use quotes. Only output the title.";

const globalForTitles = globalThis as typeof globalThis & {
  __hearthActiveTitleJobs?: Set<string>;
};

const activeTitleJobs: Set<string> =
  globalForTitles.__hearthActiveTitleJobs ??
  (globalForTitles.__hearthActiveTitleJobs = new Set<string>());

function cleanGeneratedTitle(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, " ")
    .trim()
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 5)
    .join(" ")
    .slice(0, 60);
}

async function resolveTitleModel(fallbackModelId: string) {
  const groq = getProvider("groq");
  if (await groq.isConfigured()) {
    return {
      model: await groq.getLanguageModel("openai/gpt-oss-20b"),
      isLocal: false,
    };
  }

  const openrouter = getProvider("openrouter");
  if (await openrouter.isConfigured()) {
    return {
      model: await openrouter.getLanguageModel("openai/gpt-4o-mini"),
      isLocal: false,
    };
  }

  const ollama = getProvider("ollama");
  return {
    model: await ollama.getLanguageModel(fallbackModelId, {
      think: false,
      numPredict: 14,
    }),
    isLocal: true,
  };
}

async function runTitleGeneration(
  conversationId: string,
  transcript: string,
  fallbackModelId: string
): Promise<void> {
  try {
    const { model, isLocal } = await resolveTitleModel(fallbackModelId);

    // No abortSignal passed — runs to completion on Node even if client disconnects.
    const { text } = await generateText({
      model,
      temperature: 0.3,
      ...(isLocal ? {} : { maxOutputTokens: 256 }),
      system: TITLE_PROMPT,
      prompt: transcript,
    });

    const generatedTitle = cleanGeneratedTitle(text);
    if (!generatedTitle) return;

    await updateConversation(conversationId, {
      title: generatedTitle,
      titleSource: "USER",
    });
  } finally {
    activeTitleJobs.delete(conversationId);
  }
}

export async function POST(_req: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  if (!id.trim()) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Conversation ID is required" },
      400
    );
  }

  if (activeTitleJobs.has(id)) {
    return apiOk({ status: "already_generating", conversationId: id });
  }

  try {
    const result = await getConversationWithMessages(id);
    if (!result) {
      return apiFail(
        { code: "NOT_FOUND", message: `Conversation "${id}" not found` },
        404
      );
    }

    const { conversation, messages } = result;
    const recentMessages = messages
      .filter((m) => m.content.trim().length > 0)
      .slice(-6);

    if (recentMessages.length === 0) {
      return apiFail(
        {
          code: "VALIDATION_ERROR",
          message: "Cannot generate a title for an empty conversation",
        },
        400
      );
    }

    const transcript = recentMessages
      .map(
        (m) =>
          `${m.role === "USER" ? "User" : "Assistant"}: ${m.content.slice(0, 500)}`
      )
      .join("\n\n");

    activeTitleJobs.add(id);

    // Fire and forget detached promise on Node event loop — do not await.
    void runTitleGeneration(id, transcript, conversation.model).catch((err) => {
      console.error(`[title-gen] ${id} failed:`, err);
    });

    return apiOk({ status: "generating", conversationId: id });
  } catch (err) {
    activeTitleJobs.delete(id);
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to start title generation",
      },
      500
    );
  }
}

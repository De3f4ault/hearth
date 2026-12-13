import type { NextRequest } from "next/server";
import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  safeValidateUIMessages,
  streamText,
} from "ai";
import { z } from "zod";
import { apiFail } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import {
  getActiveStream,
  registerActiveStream,
  unregisterActiveStream,
} from "@/lib/ai/active-streams";
import { mergeModelParams } from "@/lib/ai/params";
import { getProvider } from "@/lib/ai/registry";
import {
  extractMessageParts,
  stripReasoningFromMessages,
} from "@/lib/ai/stream";
import { getConversationForChat } from "@/lib/db/conversations";
import { composeSystemPrompt } from "@/lib/workspaces/runtime";
import { analyzeTurn } from "@/lib/chapters/analyze";
import { maybeCloseChapter } from "@/lib/chapters/close";
import {
  createAssistantStreamingMessage,
  finalizeMessage,
  getMessage,
  prepareMessageForContinue,
  updateStreamingMessageContent,
  upsertUserMessage,
} from "@/lib/db/messages";
import { findCachedModelByName, getCachedModel } from "@/lib/db/models";
import { getAllSettings } from "@/lib/db/settings";
import { getOllamaBaseUrl } from "@/lib/ollama/client";
import { translateOllamaError } from "@/lib/ollama/errors";
import { chatRequestSchema } from "@/lib/validation/chat";

/**
 * POST /api/chat
 *
 * Design notes:
 * - The `messages` array from the request body is trusted as authoritative for
 *   the model call. The DB is the source of truth for rendering and history,
 *   but the model sees what the client sends. This is correct for v1 (no
 *   editing); revisit when editing/branching lands.
 * - Refresh mid-stream on a new `/chat` conversation: the user lands on the
 *   `/chat` empty state while the conversation appears in the sidebar with its
 *   persisted partial reply; automatic resume/recovery UI is Layer 10 polish.
 */

export const dynamic = "force-dynamic";

const CHUNK_FLUSH_INTERVAL_MS = 400;

export async function POST(req: NextRequest) {
  const authError = await requireSession();
  if (authError) return authError;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = chatRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid chat request payload",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  const validatedUi = await safeValidateUIMessages({
    messages: parsed.data.messages,
  });
  if (!validatedUi.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid UI messages payload",
        details: validatedUi.error.message,
      },
      400
    );
  }

  const uiMessages = validatedUi.data;
  const conversationId = parsed.data.id;

  console.debug(
    "[chat/route] incoming message parts:",
    JSON.stringify(
      uiMessages.map((m) => ({
        role: m.role,
        partTypes: m.parts.map((p) => p.type),
      }))
    )
  );

  const [chatContext, settings, baseUrl] = await Promise.all([
    getConversationForChat(conversationId),
    getAllSettings(),
    getOllamaBaseUrl(),
  ]);

  if (!chatContext) {
    return apiFail(
      {
        code: "NOT_FOUND",
        message: `Conversation "${conversationId}" not found`,
      },
      404
    );
  }

  const { conversation, workspaceInstructions } = chatContext;
  const modelId = parsed.data.model ?? conversation.model;
  const params = mergeModelParams(
    settings,
    conversation.parameters,
    parsed.data.parameters
  );

  // Persist the latest user message before starting the stream (deduplicated
  // by client message ID so regenerate does not create duplicate user rows).
  const lastUserIndex = uiMessages.findLastIndex((m) => m.role === "user");
  const lastUserMessage =
    lastUserIndex >= 0 ? uiMessages[lastUserIndex] : undefined;
  if (!lastUserMessage) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Request must include at least one user message",
      },
      400
    );
  }

  const hasImageParts = uiMessages.some((msg) =>
    msg.parts.some(
      (part) =>
        part.type === "file" &&
        typeof (part as { mediaType?: unknown }).mediaType === "string" &&
        (part as { mediaType: string }).mediaType.startsWith("image/")
    )
  );

  const preloadedModel = parsed.data.provider
    ? await getCachedModel(parsed.data.provider, modelId)
    : await findCachedModelByName(modelId);
  const resolvedProviderId =
    parsed.data.provider ?? preloadedModel?.provider ?? "ollama";

  if (hasImageParts) {
    const modelRecord =
      preloadedModel ?? (await getCachedModel(resolvedProviderId, modelId));
    if (!modelRecord?.capabilities?.includes("vision")) {
      return apiFail(
        {
          code: "VISION_NOT_SUPPORTED",
          message: `Model "${modelId}" does not support image inputs.`,
        },
        400
      );
    }
  }

  const continueMessageId = parsed.data.continueMessageId;
  let existingContent = "";
  let assistantMsg: Awaited<ReturnType<typeof createAssistantStreamingMessage>>;
  let targetUserMessageId: string | null = null;

  if (continueMessageId) {
    const existing = await getMessage(continueMessageId);
    if (
      !existing ||
      existing.conversationId !== conversationId ||
      existing.role !== "ASSISTANT"
    ) {
      return apiFail(
        {
          code: "NOT_FOUND",
          message: `Assistant message "${continueMessageId}" not found`,
        },
        404
      );
    }
    if (existing.hasChildren) {
      return apiFail(
        {
          code: "VALIDATION_ERROR",
          message: "Cannot continue a message that already has replies.",
        },
        400
      );
    }
    existingContent = existing.content;
    const prepared = await prepareMessageForContinue(
      existing.id,
      conversationId,
      modelId
    );
    if (!prepared) {
      return apiFail(
        {
          code: "NOT_FOUND",
          message: `Assistant message "${continueMessageId}" not found`,
        },
        404
      );
    }
    assistantMsg = prepared;
    targetUserMessageId = prepared.parentId ?? null;
  } else {
    const inferredParentId =
      parsed.data.parentId !== undefined
        ? parsed.data.parentId
        : lastUserIndex > 0
          ? uiMessages[lastUserIndex - 1]?.id ?? null
          : null;

    const userMsg = await upsertUserMessage({
      id: lastUserMessage.id,
      conversationId,
      parentId: inferredParentId,
      content: extractMessageParts(lastUserMessage.parts).text,
    });
    targetUserMessageId = userMsg.id;

    assistantMsg = await createAssistantStreamingMessage({
      conversationId,
      parentId: userMsg.id,
      model: modelId,
    });
  }

  const streamEntry = registerActiveStream(assistantMsg.id, conversationId);

  let streamedText = existingContent;
  let reasoningText = "";
  let reasoningStartedAt: number | null = null;
  let accumulatedReasoningMs = 0;
  let lastFlushAt = 0;
  let flushInFlight: Promise<void> = Promise.resolve();
  let streamErrorMessage: string | null = null;
  let streamTextEndFired = false;
  let capturedFinishReason: string | null = null;
  let capturedUsage: { input: number | null; output: number | null } = {
    input: null,
    output: null,
  };

  function getElapsedReasoningMs(): number | null {
    const activeMs =
      reasoningStartedAt !== null ? Date.now() - reasoningStartedAt : 0;
    const total = accumulatedReasoningMs + activeMs;
    return total > 0 || reasoningText.length > 0 ? total : null;
  }

  function scheduleStreamingFlush(force = false) {
    const now = Date.now();
    if (!force && now - lastFlushAt < CHUNK_FLUSH_INTERVAL_MS) return;
    lastFlushAt = now;
    const textSnapshot = streamedText;
    const reasoningSnapshot = reasoningText.length > 0 ? reasoningText : null;
    const durationSnapshot = getElapsedReasoningMs();
    flushInFlight = flushInFlight
      .then(() =>
        updateStreamingMessageContent(assistantMsg.id, {
          content: textSnapshot,
          reasoning: reasoningSnapshot,
          reasoningDurationMs: durationSnapshot,
        })
      )
      .catch((err) => {
        console.error("[chat/route] streaming flush failed:", err);
      });
  }

  let resolvedIsLocal = true;

  try {
    const baseModelMessages = await convertToModelMessages(
      stripReasoningFromMessages(uiMessages)
    );

    const promptMessages = continueMessageId
      ? [
          ...baseModelMessages,
          {
            role: "assistant" as const,
            content: existingContent.slice(-2000),
          },
          ...(resolvedProviderId === "google"
            ? [{ role: "user" as const, content: "Continue." }]
            : []),
        ]
      : baseModelMessages;

    const adapter = getProvider(resolvedProviderId);
    resolvedIsLocal = adapter.isLocal;

    const languageModel = await adapter.getLanguageModel(modelId, {
      keepAlive: params.keepAlive,
      numCtx: params.numCtx,
      repeatPenalty: params.repeatPenalty,
      numPredict: params.numPredict,
      think: parsed.data.think,
    });

    const result = streamText({
      model: languageModel,
      system: composeSystemPrompt(
        workspaceInstructions,
        conversation.systemPrompt
      ),
      messages: promptMessages,
      temperature: params.temperature,
      topP: params.topP,
      ...(params.numPredict !== null && !adapter.isLocal
        ? { maxOutputTokens: params.numPredict }
        : {}),
      // Decoupled from req.signal so F5/page-reload does not kill the stream;
      // only explicit POST /api/chat/[id]/stop or unload aborts this signal.
      abortSignal: streamEntry.controller.signal,
      onChunk: ({ chunk }) => {
        if (chunk.type === "reasoning-start") {
          if (reasoningStartedAt === null) {
            reasoningStartedAt = Date.now();
          }
          return;
        }

        if (chunk.type === "reasoning-delta") {
          if (reasoningStartedAt === null) {
            reasoningStartedAt = Date.now();
          }
          reasoningText += chunk.text;
          scheduleStreamingFlush();
          return;
        }

        if (chunk.type === "reasoning-end") {
          if (reasoningStartedAt !== null) {
            accumulatedReasoningMs += Date.now() - reasoningStartedAt;
            reasoningStartedAt = null;
          }
          scheduleStreamingFlush(true);
          return;
        }

        if (chunk.type !== "text-delta") return;
        streamedText += chunk.text;
        scheduleStreamingFlush();
      },
      onFinish: ({ finishReason }) => {
        capturedFinishReason = finishReason ?? null;
      },
      onEnd: ({ totalUsage }) => {
        streamTextEndFired = true;
        capturedUsage = {
          input: totalUsage.inputTokens ?? null,
          output: totalUsage.outputTokens ?? null,
        };
      },
      onError: ({ error }) => {
        if (resolvedIsLocal) {
          const translated = translateOllamaError(error, { baseUrl });
          streamErrorMessage = translated.error.message;
        } else {
          streamErrorMessage =
            error instanceof Error ? error.message : "Cloud provider error";
        }
      },
    });

    const uiStream = createUIMessageStream({
      originalMessages: uiMessages,
      generateId: () => assistantMsg.id,
      execute: async ({ writer }) => {
        const shouldPrependPrefix =
          Boolean(continueMessageId) && existingContent.length > 0;
        if (shouldPrependPrefix) {
          const prefixId = `continue-prefix-${assistantMsg.id}`;
          writer.write({ type: "start", messageId: assistantMsg.id });
          writer.write({ type: "text-start", id: prefixId });
          writer.write({
            type: "text-delta",
            id: prefixId,
            delta: existingContent,
          });
          writer.write({ type: "text-end", id: prefixId });
        }
        writer.merge(
          result.toUIMessageStream({
            sendStart: !shouldPrependPrefix,
            onError: (error) => {
              if (resolvedIsLocal) {
                const translated = translateOllamaError(error, { baseUrl });
                streamErrorMessage = translated.error.message;
                return translated.error.message;
              }
              const msg =
                error instanceof Error ? error.message : "Cloud provider error";
              streamErrorMessage = msg;
              return msg;
            },
          })
        );
      },
      onError: (error) => {
        if (resolvedIsLocal) {
          const translated = translateOllamaError(error, { baseUrl });
          streamErrorMessage = translated.error.message;
          return translated.error.message;
        }
        const msg =
          error instanceof Error ? error.message : "Cloud provider error";
        streamErrorMessage = msg;
        return msg;
      },
      onFinish: async ({ responseMessage, isAborted }) => {
        if (reasoningStartedAt !== null) {
          accumulatedReasoningMs += Date.now() - reasoningStartedAt;
          reasoningStartedAt = null;
        }

        await flushInFlight;

        const wasAborted = isAborted || streamEntry.controller.signal.aborted;
        const extracted = extractMessageParts(responseMessage.parts);
        const finalText = extracted.text || streamedText;
        const finalReasoning = extracted.reasoning || reasoningText;
        const finalReasoningDurationMs = getElapsedReasoningMs();

        if (!wasAborted && !streamTextEndFired) {
          console.warn(
            `[chat/route] UI stream finished before streamText.onEnd for message ${assistantMsg.id}; token counts unavailable.`
          );
        }

        const status = wasAborted
          ? "ABORTED"
          : streamErrorMessage !== null
            ? "ERROR"
            : "COMPLETE";

        const recordedStopReason =
          status === "ABORTED"
            ? (getActiveStream(assistantMsg.id)?.stopReason ??
              "Cancelled by user")
            : null;
        unregisterActiveStream(assistantMsg.id);

        const resolvedFinishReason =
          status === "ABORTED"
            ? "abort"
            : (capturedFinishReason ??
              (await Promise.resolve(result.finishReason).catch(() => null)));

        await finalizeMessage(assistantMsg.id, conversationId, {
          content: finalText,
          reasoning: finalReasoning.length > 0 ? finalReasoning : null,
          reasoningDurationMs: finalReasoningDurationMs,
          status,
          errorMessage: status === "ERROR" ? streamErrorMessage : null,
          stopReason: recordedStopReason,
          finishReason: resolvedFinishReason,
          promptTokens: capturedUsage.input,
          completionTokens: capturedUsage.output,
        });

        if (status === "COMPLETE") {
          void maybeCloseChapter(conversationId).catch((err) => {
            console.error(`[chapter] ${conversationId} check failed:`, err);
          });
          if (targetUserMessageId) {
            void analyzeTurn(conversationId, targetUserMessageId).catch((err) => {
              console.error(`[analyze] ${conversationId} turn failed:`, err);
            });
          }
        }
      },
    });

    return createUIMessageStreamResponse({
      stream: uiStream,
      consumeSseStream: consumeStream,
    });
  } catch (err) {
    unregisterActiveStream(assistantMsg.id);
    if (reasoningStartedAt !== null) {
      accumulatedReasoningMs += Date.now() - reasoningStartedAt;
      reasoningStartedAt = null;
    }
    const { status, error } = resolvedIsLocal
      ? translateOllamaError(err, { baseUrl })
      : {
          status: 502,
          error: {
            code: "INTERNAL_ERROR" as const,
            message:
              err instanceof Error ? err.message : "Cloud provider request failed",
          },
        };
    await finalizeMessage(assistantMsg.id, conversationId, {
      content: streamedText,
      reasoning: reasoningText.length > 0 ? reasoningText : null,
      reasoningDurationMs: getElapsedReasoningMs(),
      status: "ERROR",
      errorMessage: error.message,
    });
    return apiFail(error, status);
  }
}

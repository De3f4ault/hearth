import { z } from "zod";

export const conversationParametersSchema = z
  .object({
    temperature: z.number().min(0).max(2),
    topP: z.number().min(0).max(1),
    numCtx: z.number().int().min(512).max(131072),
    repeatPenalty: z.number().min(0.5).max(2.0),
    numPredict: z.number().int().min(1).max(131072).nullable(),
    keepAlive: z.union([z.string().trim().min(1), z.number().int().min(-1)]),
  })
  .partial()
  .strict();

export const createConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    model: z.string().trim().min(1).max(256).optional(),
    systemPrompt: z.string().max(32000).nullable().optional(),
    workspaceId: z.string().trim().min(1).nullable().optional(),
    parameters: conversationParametersSchema.nullable().optional(),
  })
  .strict();

export const updateConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    titleSource: z.enum(["AUTO", "USER"]),
    model: z.string().trim().min(1).max(256),
    systemPrompt: z.string().max(32000).nullable(),
    workspaceId: z.string().trim().min(1).nullable(),
    parameters: conversationParametersSchema.nullable(),
    activeLeafId: z.string().trim().min(1).nullable(),
    isPinned: z.boolean(),
  })
  .partial()
  .strict();

export const uiMessagePartSchema = z
  .object({
    type: z.string().min(1),
  })
  .loose();

export const uiMessageSchema = z
  .object({
    id: z.string().min(1),
    role: z.enum(["system", "user", "assistant"]),
    parts: z.array(uiMessagePartSchema),
    metadata: z.unknown().optional(),
  })
  .loose();

export const chatRequestSchema = z
  .object({
    id: z.string().trim().min(1, "Conversation ID is required"),
    messages: z
      .array(uiMessageSchema)
      .min(1, "At least one message is required"),
    model: z.string().trim().min(1).max(256).optional(),
    provider: z
      .enum(["ollama", "groq", "nvidia", "openrouter", "google"])
      .optional(),
    parameters: conversationParametersSchema.optional(),
    think: z.boolean().optional(),
    continueMessageId: z.string().trim().min(1).optional(),
    parentId: z.string().trim().min(1).nullable().optional(),
    trigger: z
      .enum(["submit-message", "regenerate-message", "resume-stream"])
      .optional(),
  })
  .loose();

export type CreateConversationInput = z.infer<typeof createConversationSchema>;
export type UpdateConversationInput = z.infer<typeof updateConversationSchema>;
export type ChatRequestInput = z.infer<typeof chatRequestSchema>;

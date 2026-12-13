import type {
  ConceptRelation,
  ConceptStatus,
  MessageRole,
  MessageStatus,
  TitleSource,
} from "@/lib/generated/prisma/enums";

export interface ConversationParameters {
  temperature?: number;
  topP?: number;
  numCtx?: number;
  repeatPenalty?: number;
  numPredict?: number | null;
  keepAlive?: string | number;
}

export interface ConversationBranchInfo {
  siblingIds: string[];
  activeIndex: number;
  totalSiblings: number;
}

export interface SerializedConversation {
  id: string;
  title: string;
  titleSource: TitleSource;
  model: string;
  systemPrompt: string | null;
  workspaceId: string | null;
  parameters: ConversationParameters | null;
  activeLeafId: string | null;
  draftText: string | null;
  isPinned: boolean;
  /** True when the conversation has at least one STREAMING message.
   *  Computed server-side via Prisma _count so the client never queries messages. */
  hasStreamingMessage: boolean;
  messageCount: number;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedMessage {
  id: string;
  conversationId: string;
  parentId: string | null;
  role: MessageRole;
  content: string;
  reasoning: string | null;
  reasoningDurationMs: number | null;
  model: string | null;
  status: MessageStatus;
  errorMessage: string | null;
  stopReason: string | null;
  finishReason: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  branchInfo?: ConversationBranchInfo;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageMetadata {
  parentId?: string | null;
  status?: MessageStatus;
  model?: string | null;
  reasoningDurationMs?: number | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  errorMessage?: string | null;
  stopReason?: string | null;
  finishReason?: string | null;
  branchInfo?: ConversationBranchInfo;
}

export interface ChapterPromptPreview {
  id: string;
  preview: string;
  createdAt: string;
}

export interface SerializedChapter {
  id: string;
  conversationId: string;
  title: string;
  startMessageId: string;
  endMessageId: string;
  startTime: string;
  endTime: string;
  userPrompts: ChapterPromptPreview[];
}

export interface SerializedConceptNode {
  messageId: string;
  conceptId: string;
  conceptName: string;
  parentConceptId: string | null;
  status: ConceptStatus;
  relation: ConceptRelation;
  driftScore: number;
  laneIndex: number;
  summary: string | null;
  createdAt: string;
}

export interface ConversationPreviewPoint {
  kind: "anchor" | "shift" | "follow_up";
  messageId: string;
  turnIndex: number;
  prompt: string;
  hasPastedContent: boolean;
  conceptName: string | null;
  relation: ConceptRelation | null;
  summary: string | null;
}

export interface ConversationPreviewMap {
  totalUserTurns: number;
  points: ConversationPreviewPoint[];
}

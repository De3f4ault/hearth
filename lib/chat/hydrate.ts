import type { UIMessage } from "ai";
import type { MessageDisplayMeta } from "@/components/chat/message-bubble";
import type { SerializedMessage } from "@/types/chat";

function toUiRole(role: SerializedMessage["role"]): UIMessage["role"] | null {
  switch (role) {
    case "USER":
      return "user";
    case "ASSISTANT":
      return "assistant";
    case "SYSTEM":
      return "system";
    case "TOOL":
      return null;
  }
}

export function toUiMessagesAndMeta(serialized: SerializedMessage[]): {
  uiMessages: UIMessage[];
  metaById: Record<string, MessageDisplayMeta>;
} {
  const uiMessages: UIMessage[] = [];
  const metaById: Record<string, MessageDisplayMeta> = {};

  for (const msg of serialized) {
    const role = toUiRole(msg.role);
    if (!role) continue;

    const parts: UIMessage["parts"] = [];
    const hasReasoning =
      typeof msg.reasoning === "string" && msg.reasoning.trim().length > 0;

    if (hasReasoning) {
      parts.push({
        type: "reasoning",
        text: msg.reasoning!,
        state: msg.status === "STREAMING" ? "streaming" : "done",
      });
    }

    if (msg.content.length > 0 || !hasReasoning) {
      parts.push({ type: "text", text: msg.content });
    }

    uiMessages.push({
      id: msg.id,
      role,
      parts,
    });

    metaById[msg.id] = {
      parentId: msg.parentId,
      status: msg.status,
      model: msg.model,
      reasoningDurationMs: msg.reasoningDurationMs,
      promptTokens: msg.promptTokens,
      completionTokens: msg.completionTokens,
      errorMessage: msg.errorMessage,
      stopReason: msg.stopReason,
      finishReason: msg.finishReason,
      branchInfo: msg.branchInfo,
      updatedAt: msg.updatedAt,
    };
  }

  return { uiMessages, metaById };
}

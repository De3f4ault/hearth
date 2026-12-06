import { isReasoningUIPart, isTextUIPart, type UIMessage } from "ai";

export interface ExtractedMessageParts {
  text: string;
  reasoning: string;
  reasoningDurationMs: number | null;
}

/**
 * Splits a UIMessage's parts array into text and reasoning strings using the
 * AI SDK's type guards. `reasoningDurationMs` is always `null` here because
 * UIMessage parts do not carry timing metadata; the streaming route computes
 * elapsed thinking time from `reasoning-start`/`reasoning-end` chunks.
 */
export function extractMessageParts(
  parts: UIMessage["parts"]
): ExtractedMessageParts {
  if (!Array.isArray(parts) || parts.length === 0) {
    return { text: "", reasoning: "", reasoningDurationMs: null };
  }

  let text = "";
  let reasoning = "";

  for (const part of parts) {
    if (typeof part !== "object" || part === null) continue;
    if (isTextUIPart(part)) {
      text += part.text;
    } else if (isReasoningUIPart(part)) {
      reasoning += part.text;
    }
  }

  return { text, reasoning, reasoningDurationMs: null };
}

/**
 * Removes reasoning parts from historical UIMessages before sending them over
 * the wire to `/api/chat`. Prevents `ai-sdk-ollama`'s `convertToModelMessages`
 * from concatenating prior chain-of-thought back into assistant content.
 */
export function stripReasoningFromMessages(
  messages: UIMessage[]
): UIMessage[] {
  return messages.map((message) => ({
    ...message,
    parts: Array.isArray(message.parts)
      ? message.parts.filter((part) => !isReasoningUIPart(part))
      : message.parts,
  }));
}

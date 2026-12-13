export type ConversationModelResolution =
  | { ok: true; model: string }
  | {
      ok: false;
      status: 400;
      error: { code: "VALIDATION_ERROR"; message: string };
    };

export async function resolveConversationModel(
  explicitModel: string | null | undefined,
  workspaceDefaultModel: string | null | undefined,
  getAppDefaultModel: () => Promise<string | null | undefined>
): Promise<ConversationModelResolution> {
  const model =
    explicitModel ?? workspaceDefaultModel ?? (await getAppDefaultModel());
  if (model) return { ok: true, model };

  return {
    ok: false,
    status: 400,
    error: {
      code: "VALIDATION_ERROR",
      message:
        "A model is required to create a conversation (no model provided and no defaultModel configured).",
    },
  };
}

export function composeSystemPrompt(
  workspaceInstructions: string | null | undefined,
  conversationSystemPrompt: string | null | undefined
): string | undefined {
  const instructions = [workspaceInstructions, conversationSystemPrompt].filter(
    (value): value is string => Boolean(value)
  );

  if (instructions.length === 0) return undefined;
  return instructions.join("\n\n---\n\n");
}

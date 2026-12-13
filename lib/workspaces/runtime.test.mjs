import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  composeSystemPrompt,
  resolveConversationModel,
} from "./runtime.ts";

describe("resolveConversationModel", () => {
  it("prefers an explicit selection and does not read lower-priority defaults", async () => {
    const getAppDefaultModel = () => {
      throw new Error("app default should not be read");
    };
    assert.deepEqual(
      await resolveConversationModel("picked", "workspace", getAppDefaultModel),
      { ok: true, model: "picked" }
    );
  });

  it("uses the workspace default before the app default", async () => {
    const getAppDefaultModel = () => {
      throw new Error("app default should not be read");
    };
    assert.deepEqual(
      await resolveConversationModel(undefined, "workspace", getAppDefaultModel),
      { ok: true, model: "workspace" }
    );
  });

  it("uses the app default when no explicit or workspace model is set", async () => {
    assert.deepEqual(
      await resolveConversationModel(null, null, async () => "app"),
      { ok: true, model: "app" }
    );
  });

  it("returns the existing validation error when no source resolves", async () => {
    assert.deepEqual(
      await resolveConversationModel(undefined, null, async () => null),
      {
        ok: false,
        status: 400,
        error: {
          code: "VALIDATION_ERROR",
          message:
            "A model is required to create a conversation (no model provided and no defaultModel configured).",
        },
      }
    );
  });
});

describe("composeSystemPrompt", () => {
  it("returns only workspace instructions when the conversation prompt is absent", () => {
    assert.equal(composeSystemPrompt("Workspace rules", null), "Workspace rules");
  });

  it("returns only the conversation prompt when workspace instructions are absent", () => {
    assert.equal(composeSystemPrompt(null, "Conversation rules"), "Conversation rules");
  });

  it("puts workspace instructions before the conversation prompt with a separator", () => {
    assert.equal(
      composeSystemPrompt("Workspace rules", "Conversation rules"),
      "Workspace rules\n\n---\n\nConversation rules"
    );
  });

  it("returns no prompt when both sources are absent", () => {
    assert.equal(composeSystemPrompt(null, undefined), undefined);
  });
});

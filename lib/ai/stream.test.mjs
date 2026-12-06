import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractMessageParts, stripReasoningFromMessages } from "./stream.ts";

describe("extractMessageParts", () => {
  it("1. returns empty strings and null duration for empty parts", () => {
    assert.deepEqual(extractMessageParts([]), {
      text: "",
      reasoning: "",
      reasoningDurationMs: null,
    });
  });

  it("2. extracts reasoning-only parts", () => {
    const parts = [
      { type: "reasoning", text: "Let me think step by step.", state: "done" },
    ];
    assert.deepEqual(extractMessageParts(parts), {
      text: "",
      reasoning: "Let me think step by step.",
      reasoningDurationMs: null,
    });
  });

  it("3. extracts text-only parts", () => {
    const parts = [{ type: "text", text: "Hello, world!" }];
    assert.deepEqual(extractMessageParts(parts), {
      text: "Hello, world!",
      reasoning: "",
      reasoningDurationMs: null,
    });
  });

  it("4. extracts both reasoning and text parts", () => {
    const parts = [
      { type: "reasoning", text: "Checking 1+1.", state: "done" },
      { type: "text", text: "The answer is 2." },
    ];
    assert.deepEqual(extractMessageParts(parts), {
      text: "The answer is 2.",
      reasoning: "Checking 1+1.",
      reasoningDurationMs: null,
    });
  });

  it("5. extracts mixed, interleaved, and non-text parts safely", () => {
    const parts = [
      { type: "step-start" },
      { type: "reasoning", text: "First thought. ", state: "done" },
      { type: "text", text: "First answer. " },
      { type: "reasoning", text: "Second thought.", state: "streaming" },
      { type: "text", text: "Second answer." },
    ];
    assert.deepEqual(extractMessageParts(parts), {
      text: "First answer. Second answer.",
      reasoning: "First thought. Second thought.",
      reasoningDurationMs: null,
    });
  });
});

describe("stripReasoningFromMessages", () => {
  it("removes reasoning parts while preserving text and step parts", () => {
    const messages = [
      {
        id: "u1",
        role: "user",
        parts: [{ type: "text", text: "hi" }],
      },
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "reasoning", text: "secret cot", state: "done" },
          { type: "text", text: "hello!" },
        ],
      },
    ];

    const stripped = stripReasoningFromMessages(messages);
    assert.deepEqual(
      stripped[1].parts.map((p) => p.type),
      ["text"]
    );
    assert.equal(stripped[0].parts.length, 1);
  });
});

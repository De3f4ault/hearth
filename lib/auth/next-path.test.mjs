import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizeNextPath } from "./next-path.ts";

describe("sanitizeNextPath", () => {
  it("falls back for a slash-backslash external redirect", () => {
    assert.equal(sanitizeNextPath("/\\evil.example"), "/chat");
  });

  it("rejects backslashes anywhere in the path", () => {
    assert.equal(sanitizeNextPath("/chat\\settings"), "/chat");
  });

  it("preserves safe internal paths", () => {
    assert.equal(sanitizeNextPath("/chat/123"), "/chat/123");
  });
});

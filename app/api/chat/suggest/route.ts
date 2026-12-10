import type { NextRequest } from "next/server";
import { generateText } from "ai";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import {
  buildLightweightChain,
  LIGHTWEIGHT_CLOUD_TIMEOUT_MS,
} from "@/lib/ai/lightweight-chain";
import { getSetting } from "@/lib/db/settings";

export const dynamic = "force-dynamic";

const MIN_SUGGESTION_WORDS = 200;
const DEFAULT_LEAD_IN = "Continue exploring:";

const SUGGEST_PROMPT = `Based on the recent conversation, generate:
1. A short, natural lead-in phrase tailored to the topic (e.g., "To take this into implementation:" or "Depending on what you'd like to explore next:").
2. Three pragmatic, specific follow-up prompts (8-16 words each) that advance the user's exact topic or open logical next directions.

If the assistant reply is a refusal, error, or completely self-contained with no meaningful next steps, return {"leadIn":"","suggestions":[]}.
Output ONLY valid JSON in this exact shape:
{"leadIn":"...","suggestions":["...","...","..."]}`;

const suggestRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .min(1)
    .max(10),
  model: z.string().trim().min(1).optional(),
});

export interface SuggestPayload {
  leadIn: string;
  suggestions: string[];
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function normalizeSuggestionsList(items: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const trimmed = item.replace(/\s+/g, " ").trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length === 3) break;
  }
  return out;
}

function parseSuggestResponse(raw: string): SuggestPayload {
  const cleaned = raw
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();

  const objMatch = cleaned.match(/\{[\s\S]*\}/);
  if (objMatch) {
    try {
      const parsed: unknown = JSON.parse(objMatch[0]);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const suggestions = Array.isArray(record.suggestions)
          ? normalizeSuggestionsList(record.suggestions)
          : [];
        const rawLeadIn =
          typeof record.leadIn === "string"
            ? record.leadIn.replace(/\s+/g, " ").trim()
            : "";
        return {
          leadIn: suggestions.length > 0 ? rawLeadIn || DEFAULT_LEAD_IN : "",
          suggestions,
        };
      }
    } catch {
      // Fall through to array extraction.
    }
  }

  const arrMatch = cleaned.match(/\[[\s\S]*\]/);
  if (arrMatch) {
    try {
      const parsed: unknown = JSON.parse(arrMatch[0]);
      if (Array.isArray(parsed)) {
        const suggestions = normalizeSuggestionsList(parsed);
        return {
          leadIn: suggestions.length > 0 ? DEFAULT_LEAD_IN : "",
          suggestions,
        };
      }
    } catch {
      return { leadIn: "", suggestions: [] };
    }
  }

  return { leadIn: "", suggestions: [] };
}

export async function POST(req: NextRequest) {
  const authError = await requireSession();
  if (authError) return authError;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON body" },
      400
    );
  }

  const parsed = suggestRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid suggest payload" },
      400
    );
  }

  const showSuggestions = await getSetting("showSuggestions");
  if (!showSuggestions) {
    return apiOk<SuggestPayload>({ leadIn: "", suggestions: [] });
  }

  const recent = parsed.data.messages.slice(-3);
  const lastAssistant = [...recent]
    .reverse()
    .find((m) => m.role === "assistant");

  if (!lastAssistant || countWords(lastAssistant.content) < MIN_SUGGESTION_WORDS) {
    return apiOk<SuggestPayload>({ leadIn: "", suggestions: [] });
  }

  const chain = await buildLightweightChain({
    fallbackModelId: parsed.data.model,
    localNumPredict: 200,
  });
  if (chain.length === 0) {
    return apiOk<SuggestPayload>({ leadIn: "", suggestions: [] });
  }

  const transcript = recent
    .map(
      (m) =>
        `${m.role === "user" ? "User" : "Assistant"}: ${m.content.slice(0, 1800)}`
    )
    .join("\n\n");

  for (const candidate of chain) {
    try {
      const model = await candidate.getModel();
      const { text } = await generateText({
        model,
        temperature: 0.4,
        ...(candidate.isLocal
          ? {}
          : {
              maxOutputTokens: 256,
              abortSignal: AbortSignal.timeout(LIGHTWEIGHT_CLOUD_TIMEOUT_MS),
            }),
        system: SUGGEST_PROMPT,
        prompt: transcript,
      });

      const result = parseSuggestResponse(text);
      if (result.suggestions.length > 0) {
        return apiOk<SuggestPayload>(result);
      }
      // Valid empty decision from primary model — don't burn fallback tokens.
      return apiOk<SuggestPayload>({ leadIn: "", suggestions: [] });
    } catch {
      // Provider failed (offline, timeout, rate limit) -> try next in chain.
      continue;
    }
  }

  return apiOk<SuggestPayload>({ leadIn: "", suggestions: [] });
}

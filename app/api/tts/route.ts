import { NextResponse } from "next/server";
import { z } from "zod";
import { apiFail } from "@/lib/api-response";
import { getMessage } from "@/lib/db/messages";
import { getSetting } from "@/lib/db/settings";
import {
  buildTtsCacheKey,
  getCachedTtsAudio,
  setCachedTtsAudio,
} from "@/lib/tts/cache";
import { EmptyTtsContentError, synthesizeMessageAudio } from "@/lib/tts/synthesize";

export const runtime = "nodejs";

const TtsRequestSchema = z.object({
  messageId: z.string().trim().min(1, "messageId is required"),
});

export async function POST(req: Request) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body." },
      400
    );
  }

  const parsed = TtsRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message ?? "Invalid request body.",
      },
      400
    );
  }

  const message = await getMessage(parsed.data.messageId);
  if (!message) {
    return apiFail(
      { code: "NOT_FOUND", message: "Message not found." },
      404
    );
  }

  if (message.role !== "ASSISTANT") {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Only assistant messages can be synthesized.",
      },
      400
    );
  }

  if (message.status !== "COMPLETE") {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Only completed assistant messages can be synthesized.",
      },
      400
    );
  }

  if (!message.content || !message.content.trim()) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Message content is empty.",
      },
      400
    );
  }

  try {
    const voiceId = await getSetting("ttsVoice");
    const cacheKey = buildTtsCacheKey(message.id, voiceId);
    const cachedWav = await getCachedTtsAudio(cacheKey);

    if (cachedWav) {
      return new NextResponse(new Uint8Array(cachedWav), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "Content-Length": String(cachedWav.byteLength),
          "Cache-Control": "no-store",
          "X-TTS-Cache": "HIT",
        },
      });
    }

    const wavBuffer = await synthesizeMessageAudio(message.content, voiceId);
    await setCachedTtsAudio(cacheKey, wavBuffer);

    return new NextResponse(new Uint8Array(wavBuffer), {
      status: 200,
      headers: {
        "Content-Type": "audio/wav",
        "Content-Length": String(wavBuffer.byteLength),
        "Cache-Control": "no-store",
        "X-TTS-Cache": "MISS",
      },
    });
  } catch (err) {
    if (err instanceof EmptyTtsContentError) {
      return apiFail(
        { code: "VALIDATION_ERROR", message: err.message },
        400
      );
    }

    const detail =
      err instanceof Error ? err.message : "Text-to-speech synthesis failed.";
    console.error("[/api/tts] Synthesis failed:", err);
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message: `TTS synthesis failed: ${detail}`,
      },
      500
    );
  }
}

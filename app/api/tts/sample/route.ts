import { NextResponse } from "next/server";
import { z } from "zod";
import { apiFail } from "@/lib/api-response";
import { EmptyTtsContentError, synthesizeMessageAudio } from "@/lib/tts/synthesize";
import { DEFAULT_TTS_SAMPLE_TEXT, TTS_VOICE_IDS } from "@/lib/tts/voices";

export const runtime = "nodejs";

const SampleRequestSchema = z.object({
  voiceId: z.enum(TTS_VOICE_IDS),
  text: z.string().trim().min(1).max(300).optional(),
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

  const parsed = SampleRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message ?? "Invalid sample request.",
      },
      400
    );
  }

  const sampleText = parsed.data.text || DEFAULT_TTS_SAMPLE_TEXT;

  try {
    const wavBuffer = await synthesizeMessageAudio(
      sampleText,
      parsed.data.voiceId
    );
    return new NextResponse(new Uint8Array(wavBuffer), {
      status: 200,
      headers: {
        "Content-Type": "audio/wav",
        "Content-Length": String(wavBuffer.byteLength),
        "Cache-Control": "no-store",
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
      err instanceof Error ? err.message : "Sample synthesis failed.";
    console.error("[/api/tts/sample] Synthesis failed:", err);
    return apiFail(
      { code: "INTERNAL_ERROR", message: `TTS sample failed: ${detail}` },
      500
    );
  }
}

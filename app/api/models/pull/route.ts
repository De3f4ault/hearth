import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import {
  createSubscriberSseStream,
  createSyntheticDoneSseStream,
  ensureActivePull,
  getActivePull,
  getActivePullSnapshots,
} from "@/lib/ollama/active-pulls";
import { pullModelSchema } from "@/lib/validation/models";

export const dynamic = "force-dynamic";

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
} as const;

export async function GET() {
  const authError = await requireSession();
  if (authError) return authError;

  return apiOk({ activePulls: getActivePullSnapshots() });
}

export async function POST(req: NextRequest) {
  const authError = await requireSession();
  if (authError) return authError;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = pullModelSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid model pull request",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  const { name: modelName, reattach } = parsed.data;
  const existing = getActivePull(modelName);

  if (!existing && reattach) {
    return new Response(createSyntheticDoneSseStream(modelName), {
      status: 200,
      headers: SSE_HEADERS,
    });
  }

  const entry = existing ?? ensureActivePull(modelName);
  const stream = createSubscriberSseStream(entry);

  return new Response(stream, {
    status: 200,
    headers: SSE_HEADERS,
  });
}

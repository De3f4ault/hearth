import { ollamaPullChunkSchema } from "@/lib/validation/models";
import type { PullSseEvent } from "@/types/ollama";
import { ollamaFetch } from "./client";
import {
  OllamaHttpError,
  readOllamaErrorMessage,
  translateOllamaError,
} from "./errors";

export interface PullConnection {
  body: ReadableStream<Uint8Array>;
  baseUrl: string;
}

export async function openPullStream(
  name: string,
  signal?: AbortSignal
): Promise<PullConnection> {
  const { response, baseUrl } = await ollamaFetch("/api/pull", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, stream: true }),
    signal,
  });

  if (!response.ok) {
    const message = await readOllamaErrorMessage(response);
    throw new OllamaHttpError(response.status, message);
  }

  if (!response.body) {
    throw new Error("Ollama returned an empty response body for pull");
  }

  return { body: response.body, baseUrl };
}

export function encodeSseEvent(
  encoder: TextEncoder,
  event: PullSseEvent
): Uint8Array {
  return encoder.encode(
    `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
  );
}

export function parsePullLine(
  line: string
): PullSseEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(trimmed);
  } catch {
    return null;
  }

  const parsed = ollamaPullChunkSchema.safeParse(rawJson);
  if (!parsed.success) return null;

  const { error, status, digest, total, completed } = parsed.data;

  if (error) {
    const isNotFound = error.toLowerCase().includes("file does not exist");
    return {
      type: "error",
      error: {
        code: isNotFound ? "MODEL_NOT_FOUND" : "PULL_FAILED",
        message: error,
      },
    };
  }

  const percent =
    total !== undefined && total > 0 && completed !== undefined
      ? Math.min(100, Math.round((completed / total) * 100))
      : undefined;

  return {
    type: "progress",
    status: status ?? "working",
    digest,
    total,
    completed,
    percent,
  };
}

export function createPullSseStream(
  upstreamBody: ReadableStream<Uint8Array>,
  modelName: string,
  baseUrl: string,
  onComplete?: () => Promise<void>
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8");
  const reader = upstreamBody.getReader();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let buffer = "";
      let failed = false;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const event = parsePullLine(line);
            if (!event) continue;

            controller.enqueue(encodeSseEvent(encoder, event));
            if (event.type === "error") {
              failed = true;
              await reader.cancel().catch(() => {});
              break;
            }
          }

          if (failed) break;
        }

        if (!failed) {
          const tail = buffer + decoder.decode();
          if (tail.trim()) {
            const event = parsePullLine(tail);
            if (event) {
              controller.enqueue(encodeSseEvent(encoder, event));
              if (event.type === "error") {
                failed = true;
              }
            }
          }
        }

        if (!failed) {
          if (onComplete) {
            await onComplete().catch(() => {});
          }
          controller.enqueue(
            encodeSseEvent(encoder, { type: "done", model: modelName })
          );
        }
      } catch (err) {
        const { error } = translateOllamaError(err, {
          baseUrl,
          operation: "pull",
        });
        try {
          controller.enqueue(
            encodeSseEvent(encoder, { type: "error", error })
          );
        } catch {
          // Stream already closed (e.g., client disconnected).
        }
      } finally {
        reader.releaseLock();
        try {
          controller.close();
        } catch {
          // Ignore if already closed or errored.
        }
      }
    },
    async cancel() {
      await reader.cancel().catch(() => {});
    },
  });
}

import { OllamaError } from "ai-sdk-ollama";
import type { ApiError, ApiErrorCode } from "@/types/api";

export class OllamaHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "OllamaHttpError";
    this.status = status;
  }
}

export async function readOllamaErrorMessage(
  response: Response
): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `Ollama responded with HTTP ${response.status}`;

    try {
      const parsed: unknown = JSON.parse(text);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "error" in parsed &&
        typeof parsed.error === "string"
      ) {
        return parsed.error;
      }
    } catch {
      // Fall back to raw response text when Ollama didn't return JSON.
    }

    return text;
  } catch {
    return `Ollama responded with HTTP ${response.status}`;
  }
}

export interface ErrorTranslationContext {
  baseUrl?: string;
  operation?: "health" | "models" | "pull" | "delete" | "show";
}

function getNetworkErrorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  if ("code" in err && typeof err.code === "string") {
    return err.code;
  }
  if ("cause" in err && err.cause !== undefined) {
    return getNetworkErrorCode(err.cause);
  }
  return undefined;
}

const UNREACHABLE_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ECONNRESET",
  "EAI_AGAIN",
]);

function isNotFoundMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("not found") ||
    lower.includes("file does not exist") ||
    lower.includes("manifest: file does not exist")
  );
}

function isImageErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("image") ||
    lower.includes("vision") ||
    lower.includes("multimodal") ||
    lower.includes("clip")
  );
}

export function translateOllamaError(
  err: unknown,
  context: ErrorTranslationContext = {}
): { status: number; error: ApiError } {
  const baseUrlLabel = context.baseUrl ?? "Ollama";

  if (err instanceof OllamaHttpError) {
    if (err.status === 404 || isNotFoundMessage(err.message)) {
      return {
        status: 404,
        error: {
          code: "MODEL_NOT_FOUND",
          message: err.message,
        },
      };
    }

    if (err.status === 400 && isImageErrorMessage(err.message)) {
      return {
        status: 400,
        error: {
          code: "INTERNAL_ERROR",
          message: "The selected model failed to process the image.",
        },
      };
    }

    const code: ApiErrorCode =
      context.operation === "pull"
        ? "PULL_FAILED"
        : context.operation === "delete"
          ? "DELETE_FAILED"
          : "INTERNAL_ERROR";

    return {
      status: err.status >= 400 && err.status < 500 ? err.status : 502,
      error: {
        code,
        message: err.message,
      },
    };
  }

  if (OllamaError.isOllamaError(err)) {
    const netCode = getNetworkErrorCode(err.cause);
    if (netCode && UNREACHABLE_CODES.has(netCode)) {
      return {
        status: 503,
        error: {
          code: "OLLAMA_UNREACHABLE",
          message: `Could not connect to Ollama at ${baseUrlLabel}. Is Ollama running?`,
          details: netCode,
        },
      };
    }

    if (isNotFoundMessage(err.message)) {
      return {
        status: 404,
        error: {
          code: "MODEL_NOT_FOUND",
          message: err.message,
          details: err.data,
        },
      };
    }

    return {
      status: 502,
      error: {
        code: "INTERNAL_ERROR",
        message: err.message,
        details: err.data,
      },
    };
  }

  if (
    (err instanceof DOMException &&
      (err.name === "TimeoutError" || err.name === "AbortError")) ||
    (err instanceof Error && err.name === "TimeoutError")
  ) {
    return {
      status: 504,
      error: {
        code: "OLLAMA_TIMEOUT",
        message: `Request to ${baseUrlLabel} timed out.`,
      },
    };
  }

  const networkCode = getNetworkErrorCode(err);
  const isFetchTypeError =
    err instanceof TypeError &&
    (err.message === "fetch failed" ||
      err.message.toLowerCase().includes("failed to fetch"));

  if (
    isFetchTypeError ||
    (networkCode !== undefined && UNREACHABLE_CODES.has(networkCode))
  ) {
    return {
      status: 503,
      error: {
        code: "OLLAMA_UNREACHABLE",
        message: `Could not connect to Ollama at ${baseUrlLabel}. Is Ollama running?`,
        details: networkCode,
      },
    };
  }

  return {
    status: 500,
    error: {
      code: "INTERNAL_ERROR",
      message: err instanceof Error ? err.message : "Unexpected Ollama error",
    },
  };
}

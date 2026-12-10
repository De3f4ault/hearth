export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "AUTH_NOT_CONFIGURED"
  | "OLLAMA_UNREACHABLE"
  | "OLLAMA_TIMEOUT"
  | "MODEL_NOT_FOUND"
  | "PULL_FAILED"
  | "CANCELLED"
  | "DELETE_FAILED"
  | "VISION_NOT_SUPPORTED"
  | "NOT_FOUND"
  | "INTERNAL_ERROR"
  | "AUTH_NOT_CONFIGURED"
  | "RATE_LIMITED"
  | "UNAUTHORIZED";

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  details?: unknown;
}

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

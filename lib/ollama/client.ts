import { createOllama, type OllamaProvider } from "ai-sdk-ollama";
import { DEFAULT_OLLAMA_BASE_URL } from "@/config/constants";
import { getRawStoredSetting } from "@/lib/db/settings";
import {
  SETTINGS_SCHEMAS,
  parseStoredSetting,
} from "@/lib/validation/settings";

export type OllamaUrlSource = "env" | "setting" | "default";

export interface ResolvedOllamaBaseUrl {
  baseUrl: string;
  source: OllamaUrlSource;
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

/**
 * Precedence: OLLAMA_BASE_URL env var > Setting("ollamaBaseUrl") > hardcoded default.
 */
export async function resolveOllamaBaseUrl(): Promise<ResolvedOllamaBaseUrl> {
  const envUrl = process.env.OLLAMA_BASE_URL?.trim();
  if (envUrl) {
    const parsed = SETTINGS_SCHEMAS.ollamaBaseUrl.safeParse(envUrl);
    if (!parsed.success) {
      throw new Error(
        `Invalid OLLAMA_BASE_URL environment variable: "${envUrl}"`
      );
    }
    return { baseUrl: normalizeBaseUrl(parsed.data), source: "env" };
  }

  const rawSetting = await getRawStoredSetting("ollamaBaseUrl");
  if (rawSetting !== null) {
    const parsed = parseStoredSetting("ollamaBaseUrl", rawSetting);
    if (parsed.ok) {
      return { baseUrl: normalizeBaseUrl(parsed.value), source: "setting" };
    }
  }

  return {
    baseUrl: DEFAULT_OLLAMA_BASE_URL,
    source: "default",
  };
}

export async function getOllamaBaseUrl(): Promise<string> {
  const { baseUrl } = await resolveOllamaBaseUrl();
  return baseUrl;
}

export async function createOllamaProvider(): Promise<OllamaProvider> {
  const baseURL = await getOllamaBaseUrl();
  return createOllama({ baseURL });
}

export interface OllamaFetchOptions extends RequestInit {
  timeoutMs?: number;
}

function combineSignals(
  callerSignal?: AbortSignal | null,
  timeoutMs?: number
): AbortSignal | undefined {
  const timeoutSignal =
    timeoutMs !== undefined ? AbortSignal.timeout(timeoutMs) : undefined;

  if (callerSignal && timeoutSignal) {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  return callerSignal ?? timeoutSignal;
}

export async function ollamaFetch(
  path: string,
  options: OllamaFetchOptions = {}
): Promise<{ response: Response; baseUrl: string }> {
  const { timeoutMs, signal: callerSignal, ...init } = options;
  const baseUrl = await getOllamaBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const signal = combineSignals(callerSignal, timeoutMs);

  const response = await fetch(`${baseUrl}${normalizedPath}`, {
    ...init,
    signal,
    cache: "no-store",
  });

  return { response, baseUrl };
}

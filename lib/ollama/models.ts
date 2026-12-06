import { OLLAMA_REQUEST_TIMEOUT_MS } from "@/config/constants";
import {
  deleteCachedModel,
  getCachedModel,
  syncModelsToCache,
} from "@/lib/db/models";
import {
  ollamaShowResponseSchema,
  ollamaTagsResponseSchema,
} from "@/lib/validation/models";
import type { OllamaShowResponse, SerializedModel } from "@/types/ollama";
import { ollamaFetch } from "./client";
import { OllamaHttpError, readOllamaErrorMessage } from "./errors";

export async function fetchOllamaTags() {
  const { response } = await ollamaFetch("/api/tags", {
    method: "GET",
    timeoutMs: OLLAMA_REQUEST_TIMEOUT_MS,
  });

  if (!response.ok) {
    const message = await readOllamaErrorMessage(response);
    throw new OllamaHttpError(response.status, message);
  }

  const json: unknown = await response.json();
  const parsed = ollamaTagsResponseSchema.parse(json);
  return parsed.models;
}

export async function listAndSyncModels(): Promise<SerializedModel[]> {
  const tags = await fetchOllamaTags();
  return syncModelsToCache(tags);
}

export interface ModelDetailResult {
  cached: SerializedModel | null;
  details: OllamaShowResponse;
}

export async function getModelDetails(
  name: string
): Promise<ModelDetailResult> {
  const { response } = await ollamaFetch("/api/show", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: name }),
    timeoutMs: OLLAMA_REQUEST_TIMEOUT_MS,
  });

  if (!response.ok) {
    const message = await readOllamaErrorMessage(response);
    throw new OllamaHttpError(response.status, message);
  }

  const json: unknown = await response.json();
  const details = ollamaShowResponseSchema.parse(json);
  const cached = await getCachedModel("ollama", name);

  return { cached, details };
}

export async function deleteModel(name: string): Promise<void> {
  const { response } = await ollamaFetch("/api/delete", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
    timeoutMs: OLLAMA_REQUEST_TIMEOUT_MS,
  });

  if (!response.ok) {
    const message = await readOllamaErrorMessage(response);
    throw new OllamaHttpError(response.status, message);
  }

  await deleteCachedModel(name, "ollama");
}

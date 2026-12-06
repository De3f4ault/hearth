import type { ApiError } from "./api";

export interface OllamaHealthStatus {
  ok: boolean;
  baseUrl: string;
  latencyMs: number;
  version?: string;
  error?: string;
}

export interface OllamaModelDetails {
  parent_model?: string;
  format?: string;
  family?: string;
  families?: string[] | null;
  parameter_size?: string;
  quantization_level?: string;
}

export interface OllamaTagModel {
  name: string;
  model?: string;
  modified_at?: string;
  size?: number;
  digest?: string;
  details?: OllamaModelDetails;
  capabilities?: string[];
}

export interface OllamaTagsResponse {
  models: OllamaTagModel[];
}

export interface OllamaShowResponse {
  license?: string;
  modelfile?: string;
  parameters?: string;
  template?: string;
  system?: string;
  details?: OllamaModelDetails;
  modified_at?: string;
  model_info?: Record<string, unknown>;
  capabilities?: string[];
}

export interface PullProgressEvent {
  status: string;
  digest?: string;
  total?: number;
  completed?: number;
  percent?: number;
}

export type PullSseEvent =
  | ({ type: "progress" } & PullProgressEvent)
  | { type: "done"; model: string }
  | { type: "error"; error: ApiError };

export interface SerializedModel {
  id: string;
  name: string;
  provider: string;
  family: string | null;
  parameterSize: string | null;
  quantizationLevel: string | null;
  size: string | null;
  digest: string | null;
  capabilities: string[];
  modifiedAt: string | null;
  lastSyncedAt: string;
}

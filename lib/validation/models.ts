import { z } from "zod";

export const modelNameSchema = z
  .string()
  .trim()
  .min(1, "Model name is required")
  .max(256, "Model name is too long");

export const pullModelSchema = z.object({
  name: modelNameSchema,
  reattach: z.boolean().optional(),
});

export const ollamaVersionSchema = z.object({
  version: z.string(),
});

export const ollamaModelDetailsSchema = z.object({
  parent_model: z.string().optional(),
  format: z.string().optional(),
  family: z.string().optional(),
  families: z.array(z.string()).nullable().optional(),
  parameter_size: z.string().optional(),
  quantization_level: z.string().optional(),
});

export const ollamaTagModelSchema = z.object({
  name: z.string().min(1),
  model: z.string().optional(),
  modified_at: z.string().optional(),
  size: z.number().nonnegative().optional(),
  digest: z.string().optional(),
  details: ollamaModelDetailsSchema.optional(),
  capabilities: z.array(z.string()).optional(),
});

export const ollamaTagsResponseSchema = z.object({
  models: z.array(ollamaTagModelSchema).default([]),
});

export const ollamaShowResponseSchema = z.object({
  license: z.string().optional(),
  modelfile: z.string().optional(),
  parameters: z.string().optional(),
  template: z.string().optional(),
  system: z.string().optional(),
  details: ollamaModelDetailsSchema.optional(),
  modified_at: z.string().optional(),
  model_info: z.record(z.string(), z.unknown()).optional(),
  capabilities: z.array(z.string()).optional(),
});

export const ollamaPullChunkSchema = z.object({
  status: z.string().optional(),
  digest: z.string().optional(),
  total: z.number().optional(),
  completed: z.number().optional(),
  error: z.string().optional(),
});

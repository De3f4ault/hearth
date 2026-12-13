import { z } from "zod";

export const createWorkspaceSchema = z
  .object({
    name: z.string().trim().min(1),
    defaultModel: z.string().trim().min(1).max(256).nullable().optional(),
    instructions: z.string().nullable().optional(),
  })
  .strict();

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(1),
    defaultModel: z.string().trim().min(1).max(256).nullable(),
    instructions: z.string().nullable(),
  })
  .partial()
  .strict();

export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

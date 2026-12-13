import type { Workspace } from "@/lib/generated/prisma/client";
import type { UpdateWorkspaceInput } from "@/lib/validation/workspaces";
import { prisma } from "./prisma";

export interface SerializedWorkspace {
  id: string;
  name: string;
  defaultModel: string | null;
  instructions: string | null;
  createdAt: string;
  updatedAt: string;
}

function serializeWorkspace(row: Workspace): SerializedWorkspace {
  return {
    id: row.id,
    name: row.name,
    defaultModel: row.defaultModel,
    instructions: row.instructions,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listWorkspaces(): Promise<SerializedWorkspace[]> {
  const rows = await prisma.workspace.findMany();
  return rows.map(serializeWorkspace);
}

export async function getWorkspace(
  id: string
): Promise<SerializedWorkspace | null> {
  const row = await prisma.workspace.findUnique({ where: { id } });
  return row ? serializeWorkspace(row) : null;
}

export async function createWorkspace(input: {
  name: string;
  defaultModel?: string | null;
  instructions?: string | null;
}): Promise<SerializedWorkspace> {
  const row = await prisma.workspace.create({
    data: {
      name: input.name,
      defaultModel: input.defaultModel ?? null,
      instructions: input.instructions ?? null,
    },
  });
  return serializeWorkspace(row);
}

export async function updateWorkspace(
  id: string,
  input: UpdateWorkspaceInput
): Promise<SerializedWorkspace | null> {
  const existing = await prisma.workspace.findUnique({ where: { id } });
  if (!existing) return null;

  const row = await prisma.workspace.update({
    where: { id },
    data: {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.defaultModel !== undefined && {
        defaultModel: input.defaultModel,
      }),
      ...(input.instructions !== undefined && {
        instructions: input.instructions,
      }),
    },
  });
  return serializeWorkspace(row);
}

export async function deleteWorkspace(id: string): Promise<boolean> {
  const result = await prisma.workspace.deleteMany({ where: { id } });
  return result.count > 0;
}

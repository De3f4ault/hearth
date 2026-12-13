import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import {
  deleteWorkspace,
  getWorkspace,
  updateWorkspace,
} from "@/lib/db/workspaces";
import { updateWorkspaceSchema } from "@/lib/validation/workspaces";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  try {
    const workspace = await getWorkspace(id);
    if (!workspace) {
      return apiFail(
        { code: "NOT_FOUND", message: `Workspace "${id}" not found` },
        404
      );
    }
    return apiOk({ workspace });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message: err instanceof Error ? err.message : "Failed to load workspace",
      },
      500
    );
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = updateWorkspaceSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid workspace update payload",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  try {
    const workspace = await updateWorkspace(id, parsed.data);
    if (!workspace) {
      return apiFail(
        { code: "NOT_FOUND", message: `Workspace "${id}" not found` },
        404
      );
    }
    return apiOk({ workspace });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message: err instanceof Error ? err.message : "Failed to update workspace",
      },
      500
    );
  }
}

export async function DELETE(_req: NextRequest, context: RouteContext) {
  const authError = await requireSession();
  if (authError) return authError;

  const { id } = await context.params;
  try {
    const deleted = await deleteWorkspace(id);
    if (!deleted) {
      return apiFail(
        { code: "NOT_FOUND", message: `Workspace "${id}" not found` },
        404
      );
    }
    return apiOk({ deleted: id });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message: err instanceof Error ? err.message : "Failed to delete workspace",
      },
      500
    );
  }
}

import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { createWorkspace, listWorkspaces } from "@/lib/db/workspaces";
import { createWorkspaceSchema } from "@/lib/validation/workspaces";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requireSession();
  if (authError) return authError;

  try {
    const workspaces = await listWorkspaces();
    return apiOk({ workspaces });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message: err instanceof Error ? err.message : "Failed to list workspaces",
      },
      500
    );
  }
}

export async function POST(req: NextRequest) {
  const authError = await requireSession();
  if (authError) return authError;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = createWorkspaceSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid workspace payload",
        details: z.flattenError(parsed.error),
      },
      400
    );
  }

  try {
    const workspace = await createWorkspace(parsed.data);
    return apiOk({ workspace }, 201);
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message: err instanceof Error ? err.message : "Failed to create workspace",
      },
      500
    );
  }
}

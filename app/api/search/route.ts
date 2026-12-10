import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { searchConversationsFts } from "@/lib/db/search";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authError = await requireSession();
  if (authError) return authError;

  const query = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (query.length < 2) {
    return apiOk({ results: [] });
  }

  try {
    const results = await searchConversationsFts(query, 25);
    return apiOk({ results });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message: err instanceof Error ? err.message : "Search failed",
      },
      500
    );
  }
}

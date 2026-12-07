import type { NextRequest } from "next/server";
import { apiFail, apiOk } from "@/lib/api-response";
import {
  bumpSessionVersion,
  checkRequestSession,
  clearSessionCookie,
} from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let revokeAll = req.nextUrl.searchParams.get("all") === "true";

  if (!revokeAll) {
    try {
      const text = await req.text();
      if (text) {
        const parsed = JSON.parse(text) as { all?: unknown };
        revokeAll = parsed?.all === true;
      }
    } catch {
      // Empty or non-JSON body defaults to single-session logout.
    }
  }

  if (revokeAll) {
    const sessionCheck = await checkRequestSession();
    if (!sessionCheck.ok) {
      return apiFail(
        { code: sessionCheck.code, message: sessionCheck.message },
        sessionCheck.status
      );
    }
    const nextVersion = await bumpSessionVersion();
    const res = apiOk({ loggedOut: true, revokedAll: true, sessionVersion: nextVersion });
    return clearSessionCookie(res, req);
  }

  const res = apiOk({ loggedOut: true, revokedAll: false });
  return clearSessionCookie(res, req);
}

import type { NextRequest } from "next/server";
import { apiOk } from "@/lib/api-response";
import {
  getSessionSecret,
  isAuthEnabled,
  isHttpsRequest,
  isLoopbackHost,
} from "@/lib/auth/jwt";
import { checkRequestSession } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const passwordConfigured = isAuthEnabled();
  const secretConfigured = Boolean(getSessionSecret());
  const isHttps = isHttpsRequest(req);
  const hostHeader = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const isLoopback = isLoopbackHost(hostHeader);

  const session = await checkRequestSession();

  return apiOk({
    passwordConfigured,
    secretConfigured,
    isHttps,
    isLoopback,
    authenticated: session.ok,
  });
}

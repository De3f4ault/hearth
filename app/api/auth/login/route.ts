import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiFail, apiOk } from "@/lib/api-response";
import { getSessionSecret, isAuthEnabled } from "@/lib/auth/jwt";
import {
  attachSessionCookie,
  checkLoginRateLimit,
  createSessionTokenForCurrentVersion,
  getClientIp,
  recordFailedLogin,
  resetLoginRateLimit,
  verifyPassword,
} from "@/lib/auth/server";

export const dynamic = "force-dynamic";

/**
 * Programmatic/CLI login endpoint. The browser UI uses the `loginAction`
 * Server Action in `app/login/actions.ts`, sharing the same rate limiter and
 * session helpers in `lib/auth/server.ts`.
 */
const loginSchema = z.object({
  password: z.string().min(1, "Password is required"),
});

export async function POST(req: NextRequest) {
  if (!isAuthEnabled()) {
    return apiFail(
      {
        code: "AUTH_NOT_CONFIGURED",
        message: "HEARTH_PASSWORD is not configured.",
      },
      400
    );
  }

  if (!getSessionSecret()) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          "HEARTH_SESSION_SECRET is missing. Set it in .env or Docker environment variables.",
      },
      500
    );
  }

  const ip = getClientIp(req.headers);
  const rateLimit = checkLoginRateLimit(ip);
  if (!rateLimit.allowed) {
    const res = apiFail(
      {
        code: "RATE_LIMITED",
        message: `Too many failed attempts. Try again in ${rateLimit.retryAfterSeconds}s.`,
      },
      429
    );
    res.headers.set("Retry-After", String(rateLimit.retryAfterSeconds));
    return res;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "Invalid JSON request body" },
      400
    );
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return apiFail(
      {
        code: "VALIDATION_ERROR",
        message: "Password is required",
      },
      400
    );
  }

  if (!verifyPassword(parsed.data.password)) {
    const failed = recordFailedLogin(ip);
    if (failed.blocked) {
      const res = apiFail(
        {
          code: "RATE_LIMITED",
          message: `Too many failed attempts. Try again in ${failed.retryAfterSeconds}s.`,
        },
        429
      );
      res.headers.set("Retry-After", String(failed.retryAfterSeconds));
      return res;
    }

    return apiFail(
      {
        code: "UNAUTHORIZED",
        message: `Invalid password (${failed.remainingAttempts} ${
          failed.remainingAttempts === 1 ? "attempt" : "attempts"
        } remaining).`,
      },
      401
    );
  }

  resetLoginRateLimit(ip);

  const token = await createSessionTokenForCurrentVersion();
  const response: NextResponse = apiOk({ authenticated: true });
  return attachSessionCookie(response, token, req);
}

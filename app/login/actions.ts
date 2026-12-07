"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  getSessionCookieOptions,
  getSessionSecret,
  isAuthEnabled,
  isHttpsRequest,
} from "@/lib/auth/jwt";
import {
  checkLoginRateLimit,
  createSessionTokenForCurrentVersion,
  getClientIp,
  recordFailedLogin,
  resetLoginRateLimit,
  verifyPassword,
} from "@/lib/auth/server";

export interface LoginActionState {
  error: string | null;
}

function sanitizeNextPath(raw: FormDataEntryValue | null): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/chat";
  }
  return raw === "/login" ? "/chat" : raw;
}

export async function loginAction(
  _prevState: LoginActionState,
  formData: FormData
): Promise<LoginActionState> {
  if (!isAuthEnabled()) {
    return { error: "HEARTH_PASSWORD is not configured." };
  }

  if (!getSessionSecret()) {
    return {
      error:
        "HEARTH_SESSION_SECRET is missing. Set it in .env or Docker environment variables.",
    };
  }

  const headerList = await headers();
  const ip = getClientIp(headerList);
  const rateLimit = checkLoginRateLimit(ip);
  if (!rateLimit.allowed) {
    return {
      error: `Too many failed attempts. Try again in ${rateLimit.retryAfterSeconds}s.`,
    };
  }

  const password = formData.get("password");
  if (typeof password !== "string" || password.length === 0) {
    return { error: "Password is required." };
  }

  if (!verifyPassword(password)) {
    const failed = recordFailedLogin(ip);
    if (failed.blocked) {
      return {
        error: `Too many failed attempts. Try again in ${failed.retryAfterSeconds}s.`,
      };
    }
    return {
      error: `Invalid password (${failed.remainingAttempts} ${
        failed.remainingAttempts === 1 ? "attempt" : "attempts"
      } remaining).`,
    };
  }

  resetLoginRateLimit(ip);

  const token = await createSessionTokenForCurrentVersion();
  const isHttps = isHttpsRequest({ headers: headerList });
  const opts = getSessionCookieOptions(isHttps);

  const cookieStore = await cookies();
  cookieStore.set(opts.name, token, {
    httpOnly: opts.httpOnly,
    sameSite: opts.sameSite,
    path: opts.path,
    secure: opts.secure,
    maxAge: opts.maxAge,
  });

  const nextPath = sanitizeNextPath(formData.get("next"));
  // Called outside try/catch so Next.js NEXT_REDIRECT propagates cleanly.
  redirect(nextPath);
}

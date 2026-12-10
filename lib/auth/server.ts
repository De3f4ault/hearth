import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { NextResponse } from "next/server";
import { apiFail } from "@/lib/api-response";
import {
  getSessionCookieOptions,
  getSessionSecret,
  isAuthEnabled,
  isHttpsRequest,
  isLoopbackHost,
  SESSION_COOKIE_NAME,
  shouldRefreshSession,
  signSessionToken,
  verifySessionToken,
  type SessionPayload,
} from "@/lib/auth/jwt";
import { prisma } from "@/lib/db/prisma";

const MAX_FAILED_ATTEMPTS = 3;
const RATE_LIMIT_WINDOW_MS = 60_000;

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const globalForRateLimit = globalThis as unknown as {
  __hearthLoginRateLimit?: Map<string, RateLimitEntry>;
};

const loginAttempts =
  globalForRateLimit.__hearthLoginRateLimit ?? new Map<string, RateLimitEntry>();
globalForRateLimit.__hearthLoginRateLimit = loginAttempts;

function pruneRateLimit(now: number) {
  for (const [key, entry] of loginAttempts.entries()) {
    if (entry.resetAt <= now) {
      loginAttempts.delete(key);
    }
  }
}

export function getClientIp(reqHeaders: { get(name: string): string | null }): string {
  const forwarded = reqHeaders.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = reqHeaders.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local";
}

export function checkLoginRateLimit(ip: string, now = Date.now()): {
  allowed: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
} {
  pruneRateLimit(now);
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    return {
      allowed: true,
      retryAfterSeconds: 0,
      remainingAttempts: MAX_FAILED_ATTEMPTS,
    };
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      remainingAttempts: 0,
    };
  }
  return {
    allowed: true,
    retryAfterSeconds: 0,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - entry.count),
  };
}

export function recordFailedLogin(ip: string, now = Date.now()): {
  blocked: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
} {
  pruneRateLimit(now);
  const existing = loginAttempts.get(ip);
  const nextCount = existing && existing.resetAt > now ? existing.count + 1 : 1;
  const resetAt =
    existing && existing.resetAt > now ? existing.resetAt : now + RATE_LIMIT_WINDOW_MS;
  loginAttempts.set(ip, { count: nextCount, resetAt });

  const blocked = nextCount >= MAX_FAILED_ATTEMPTS;
  return {
    blocked,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - nextCount),
  };
}

export function resetLoginRateLimit(ip: string): void {
  loginAttempts.delete(ip);
}

/**
 * Password is stored as a plaintext env var, not a hash. Hashing adds complexity
 * without security benefit since the env var is already the shared secret.
 * Timing-safe comparison prevents timing side channels.
 */
export function verifyPassword(candidate: string): boolean {
  const expected = process.env.HEARTH_PASSWORD;
  if (typeof expected !== "string" || expected.length === 0) {
    return false;
  }

  const candidateDigest = crypto
    .createHash("sha256")
    .update(candidate, "utf8")
    .digest();
  const expectedDigest = crypto
    .createHash("sha256")
    .update(expected, "utf8")
    .digest();

  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

export async function getCurrentSessionVersion(): Promise<number> {
  const row = await prisma.setting.findUnique({
    where: { key: "sessionVersion" },
  });
  if (!row) return 0;

  let version: unknown;
  try {
    version = JSON.parse(row.value);
  } catch {
    return 0;
  }

  return typeof version === "number" && Number.isInteger(version) && version >= 0
    ? version
    : 0;
}

export async function bumpSessionVersion(): Promise<number> {
  const current = await getCurrentSessionVersion();
  const next = current + 1;
  await prisma.setting.upsert({
    where: { key: "sessionVersion" },
    create: { key: "sessionVersion", value: JSON.stringify(next) },
    update: { value: JSON.stringify(next) },
  });
  return next;
}

export type SessionCheckResult =
  | {
      ok: true;
      authEnabled: boolean;
      session: SessionPayload | null;
      refreshedToken?: string;
    }
  | {
      ok: false;
      status: 401 | 500 | 503;
      code: "UNAUTHORIZED" | "INTERNAL_ERROR" | "AUTH_NOT_CONFIGURED";
      message: string;
    };

export async function checkRequestSession(): Promise<SessionCheckResult> {
  const headerList = await headers();
  const hostHeader = headerList.get("x-forwarded-host") ?? headerList.get("host");

  if (!isAuthEnabled()) {
    if (!isLoopbackHost(hostHeader)) {
      return {
        ok: false,
        status: 503,
        code: "AUTH_NOT_CONFIGURED",
        message: "HEARTH_PASSWORD must be configured before network access.",
      };
    }
    return { ok: true, authEnabled: false, session: null };
  }

  const secret = getSessionSecret();
  if (!secret) {
    return {
      ok: false,
      status: 500,
      code: "INTERNAL_ERROR",
      message:
        "HEARTH_SESSION_SECRET is missing. Set it in .env or Docker environment variables.",
    };
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    };
  }

  const payload = await verifySessionToken(token, secret);
  if (!payload) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid or expired session.",
    };
  }

  const currentVersion = await getCurrentSessionVersion();
  if (payload.ver !== currentVersion) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Session has been revoked.",
    };
  }

  let refreshedToken: string | undefined;
  if (shouldRefreshSession(payload)) {
    refreshedToken = await signSessionToken(currentVersion, secret);
  }

  return { ok: true, authEnabled: true, session: payload, refreshedToken };
}

/**
 * Enforces session validity + SQLite sessionVersion check on Node.js API routes.
 * Returns null when authorized, or a standardized NextResponse error otherwise.
 */
export async function requireSession(): Promise<NextResponse | null> {
  const result = await checkRequestSession();
  if (result.ok) {
    return null;
  }
  return apiFail({ code: result.code, message: result.message }, result.status);
}

/**
 * Enforces session validity + SQLite sessionVersion check inside Server Components.
 * Redirects to /setup if network access is unconfigured, or /login if unauthenticated.
 */
export async function requirePageSession(): Promise<SessionCheckResult & { ok: true }> {
  const result = await checkRequestSession();
  if (result.ok) {
    return result;
  }
  if (result.code === "AUTH_NOT_CONFIGURED") {
    redirect("/setup");
  }
  redirect("/login");
}

export async function createSessionTokenForCurrentVersion(): Promise<string> {
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error(
      "HEARTH_SESSION_SECRET is missing. Set it in .env or Docker environment variables."
    );
  }
  const version = await getCurrentSessionVersion();
  return signSessionToken(version, secret);
}

export function attachSessionCookie(
  res: NextResponse,
  token: string,
  req: { nextUrl?: { protocol?: string }; headers: { get(name: string): string | null } }
): NextResponse {
  const isHttps = isHttpsRequest(req);
  const opts = getSessionCookieOptions(isHttps);
  res.cookies.set(opts.name, token, {
    httpOnly: opts.httpOnly,
    sameSite: opts.sameSite,
    path: opts.path,
    secure: opts.secure,
    maxAge: opts.maxAge,
  });
  return res;
}

export function clearSessionCookie(
  res: NextResponse,
  req: { nextUrl?: { protocol?: string }; headers: { get(name: string): string | null } }
): NextResponse {
  const isHttps = isHttpsRequest(req);
  const opts = getSessionCookieOptions(isHttps, 0);
  res.cookies.set(opts.name, "", {
    httpOnly: opts.httpOnly,
    sameSite: opts.sameSite,
    path: opts.path,
    secure: opts.secure,
    maxAge: 0,
  });
  return res;
}

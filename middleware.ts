import { NextResponse, type NextRequest } from "next/server";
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
} from "@/lib/auth/jwt";
import { getCurrentSessionVersion } from "@/lib/auth/server";

const PUBLIC_API_PREFIXES = [
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/status",
  "/api/health",
];

function isPublicStaticPath(pathname: string): boolean {
  return (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/favicon.ico" ||
    pathname === "/manifest.json" ||
    pathname === "/sw.js" ||
    pathname === "/robots.txt"
  );
}

function isPublicApiPath(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function buildPublicUrl(req: NextRequest, targetPath: string): URL {
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    req.nextUrl.protocol.replace(":", "") ||
    "http";
  const host =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host") ||
    req.nextUrl.host;
  return new URL(targetPath, `${proto}://${host}`);
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (isPublicStaticPath(pathname)) {
    return NextResponse.next();
  }

  const authEnabled = isAuthEnabled();
  const hostHeader = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const isLoopback = isLoopbackHost(hostHeader);

  // Unarmed mode (HEARTH_PASSWORD unset or empty):
  // - Loopback access works with zero friction.
  // - Non-loopback access is blocked: API returns 503, pages redirect to /setup.
  if (!authEnabled) {
    if (isLoopback) {
      if (pathname === "/login") {
        return NextResponse.redirect(buildPublicUrl(req, "/chat"));
      }
      return NextResponse.next();
    }

    if (pathname === "/setup" || isPublicApiPath(pathname)) {
      return NextResponse.next();
    }

    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "AUTH_NOT_CONFIGURED",
            message:
              "HEARTH_PASSWORD must be configured before accessing Hearth over the network.",
          },
        },
        { status: 503 }
      );
    }

    return NextResponse.redirect(buildPublicUrl(req, "/setup"));
  }

  // Armed mode (HEARTH_PASSWORD is set):
  // Auth is required on ALL hosts (including localhost) to prevent Host header spoofing.
  const secret = getSessionSecret();
  if (!secret) {
    if (pathname === "/setup" || isPublicApiPath(pathname)) {
      return NextResponse.next();
    }
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "INTERNAL_ERROR",
            message:
              "HEARTH_SESSION_SECRET is missing. Set it in .env or Docker environment variables.",
          },
        },
        { status: 500 }
      );
    }
    return NextResponse.redirect(buildPublicUrl(req, "/setup"));
  }

  if (pathname === "/login" || isPublicApiPath(pathname)) {
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? await verifySessionToken(token, secret) : null;

  if (!payload || payload.ver !== (await getCurrentSessionVersion())) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "UNAUTHORIZED",
            message: "Authentication required.",
          },
        },
        { status: 401 }
      );
    }

    const loginUrl = buildPublicUrl(req, "/login");
    if (pathname !== "/" && pathname !== "/chat") {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  const response = NextResponse.next();

  // Sliding 24h window: refresh cookie once < 12h remains on the current token.
  if (shouldRefreshSession(payload)) {
    const refreshedToken = await signSessionToken(payload.ver, secret);
    const cookieOpts = getSessionCookieOptions(isHttpsRequest(req));
    response.cookies.set(cookieOpts.name, refreshedToken, {
      httpOnly: cookieOpts.httpOnly,
      sameSite: cookieOpts.sameSite,
      path: cookieOpts.path,
      secure: cookieOpts.secure,
      maxAge: cookieOpts.maxAge,
    });
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
  runtime: "nodejs",
};

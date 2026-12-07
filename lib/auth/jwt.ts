export const SESSION_COOKIE_NAME = "hearth_session";
export const SESSION_TTL_SECONDS = 24 * 60 * 60; // 24 hours
export const SLIDING_REFRESH_THRESHOLD_SECONDS = 12 * 60 * 60; // Refresh when < 12h remains

export interface SessionPayload {
  sub: "hearth";
  ver: number;
  iat: number;
  exp: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string, usage: KeyUsage): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage]
  );
}

/**
 * Auth is enabled if and only if HEARTH_PASSWORD is a non-empty string.
 * Empty strings are treated as unset to avoid dangerous empty-password logins.
 */
export function isAuthEnabled(): boolean {
  const password = process.env.HEARTH_PASSWORD;
  return typeof password === "string" && password.length > 0;
}

export function getSessionSecret(): string | null {
  const secret = process.env.HEARTH_SESSION_SECRET;
  return typeof secret === "string" && secret.trim().length > 0
    ? secret.trim()
    : null;
}

export function extractHostname(hostHeader: string | null | undefined): string {
  if (!hostHeader) return "";
  const first = hostHeader.split(",")[0]?.trim().toLowerCase() ?? "";
  if (!first) return "";

  if (first.startsWith("[")) {
    const endBracket = first.indexOf("]");
    if (endBracket !== -1) {
      return first.slice(0, endBracket + 1);
    }
  }

  const colonIdx = first.indexOf(":");
  return colonIdx === -1 ? first : first.slice(0, colonIdx);
}

export function isLoopbackHost(hostHeader: string | null | undefined): boolean {
  const hostname = extractHostname(hostHeader);
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

export function isHttpsRequest(req: {
  nextUrl?: { protocol?: string };
  headers: { get(name: string): string | null };
}): boolean {
  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto) {
    return forwardedProto === "https";
  }
  return req.nextUrl?.protocol === "https:";
}

export function getSessionCookieOptions(isHttps: boolean, maxAge = SESSION_TTL_SECONDS) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "strict" as const,
    path: "/",
    secure: isHttps,
    maxAge,
  };
}

export async function signSessionToken(
  ver: number,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<string> {
  const header = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  );
  const payload: SessionPayload = {
    sub: "hearth",
    ver,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const encodedPayload = base64UrlEncode(
    textEncoder.encode(JSON.stringify(payload))
  );
  const signingInput = `${header}.${encodedPayload}`;
  const key = await importHmacKey(secret, "sign");
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    textEncoder.encode(signingInput)
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifySessionToken(
  token: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<SessionPayload | null> {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const headerBytes = base64UrlDecode(headerB64);
  const payloadBytes = base64UrlDecode(payloadB64);
  const sigBytes = base64UrlDecode(sigB64);
  if (!headerBytes || !payloadBytes || !sigBytes) return null;

  let header: { alg?: unknown; typ?: unknown };
  let payload: Partial<SessionPayload>;
  try {
    header = JSON.parse(textDecoder.decode(headerBytes));
    payload = JSON.parse(textDecoder.decode(payloadBytes));
  } catch {
    return null;
  }

  if (header.alg !== "HS256" || header.typ !== "JWT") return null;

  const key = await importHmacKey(secret, "verify");
  const sigBuffer = new Uint8Array(sigBytes).buffer;
  const validSig = await crypto.subtle.verify(
    "HMAC",
    key,
    sigBuffer,
    textEncoder.encode(`${headerB64}.${payloadB64}`)
  );
  if (!validSig) return null;

  if (
    payload.sub !== "hearth" ||
    typeof payload.ver !== "number" ||
    !Number.isInteger(payload.ver) ||
    payload.ver < 0 ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number"
  ) {
    return null;
  }

  if (payload.exp <= nowSec) {
    return null;
  }

  return {
    sub: "hearth",
    ver: payload.ver,
    iat: payload.iat,
    exp: payload.exp,
  };
}

export function shouldRefreshSession(
  payload: SessionPayload,
  nowSec = Math.floor(Date.now() / 1000)
): boolean {
  const remaining = payload.exp - nowSec;
  return remaining > 0 && remaining < SLIDING_REFRESH_THRESHOLD_SECONDS;
}

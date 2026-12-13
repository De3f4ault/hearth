"use client";

import type { ApiResponse } from "@/types/api";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

let isRedirectingToLogin = false;

export function isAuthRedirectPending(): boolean {
  return isRedirectingToLogin;
}

export function redirectToLoginIfUnauthorized(status: number): boolean {
  if (status !== 401 || typeof window === "undefined") {
    return false;
  }

  const { pathname } = window.location;
  if (pathname === "/login" || pathname === "/setup") {
    return false;
  }

  if (!isRedirectingToLogin) {
    isRedirectingToLogin = true;
    window.location.assign("/login");
  }
  return true;
}

export async function authFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(input, init);
  redirectToLoginIfUnauthorized(res.status);
  return res;
}

export async function fetchApiData<T>(
  url: string,
  fallbackMessage: string,
  init?: RequestInit
): Promise<T> {
  const res = await authFetch(url, { cache: "no-store", ...init });

  let body: ApiResponse<T> | null = null;
  try {
    body = (await res.json()) as ApiResponse<T>;
  } catch {
    body = null;
  }

  if (!res.ok || !body || !body.ok) {
    const message =
      body && !body.ok
        ? body.error.message
        : `${fallbackMessage} (HTTP ${res.status})`;
    const code = body && !body.ok ? body.error.code : undefined;
    throw new ApiClientError(message, res.status, code);
  }

  return body.data;
}

import { NextResponse } from "next/server";
import type { ApiError, ApiResponse } from "@/types/api";

export function apiOk<T>(data: T, status = 200): NextResponse<ApiResponse<T>> {
  return NextResponse.json({ ok: true, data }, { status });
}

export function apiFail(
  error: ApiError,
  status = 500
): NextResponse<ApiResponse<never>> {
  return NextResponse.json({ ok: false, error }, { status });
}

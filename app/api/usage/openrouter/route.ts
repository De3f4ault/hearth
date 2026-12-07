import { apiFail, apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requireSession();
  if (authError) return authError;

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return apiFail(
      { code: "VALIDATION_ERROR", message: "OPENROUTER_API_KEY is not set" },
      400
    );
  }

  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: "no-store",
    });

    if (!res.ok) {
      return apiFail(
        {
          code: "INTERNAL_ERROR",
          message: `OpenRouter key endpoint returned HTTP ${res.status}`,
        },
        502
      );
    }

    const json = (await res.json()) as {
      data?: {
        limit_remaining?: number | null;
        usage_daily?: number | null;
      };
    };

    const limitRemaining =
      typeof json.data?.limit_remaining === "number"
        ? json.data.limit_remaining
        : null;
    const usageDaily =
      typeof json.data?.usage_daily === "number" ? json.data.usage_daily : null;

    const record = await prisma.providerUsage.upsert({
      where: { provider: "openrouter" },
      create: {
        provider: "openrouter",
        limitRemaining,
        usageDaily,
      },
      update: {
        limitRemaining,
        usageDaily,
      },
    });

    return apiOk({
      provider: "openrouter",
      limit_remaining: record.limitRemaining,
      usage_daily: record.usageDaily,
      lastUpdatedAt: record.lastUpdatedAt.toISOString(),
    });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error
            ? err.message
            : "Failed to fetch OpenRouter usage",
      },
      500
    );
  }
}

import { apiOk } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { getProviderStatuses } from "@/lib/ai/registry";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requireSession();
  if (authError) return authError;

  const [providers, rows] = await Promise.all([
    Promise.resolve(getProviderStatuses()),
    prisma.providerUsage.findMany(),
  ]);

  const usage = rows.map((r) => ({
    provider: r.provider,
    remainingRequests: r.remainingRequests,
    remainingTokens: r.remainingTokens,
    limitRemaining: r.limitRemaining,
    usageDaily: r.usageDaily,
    lastUpdatedAt: r.lastUpdatedAt.toISOString(),
  }));

  return apiOk({ providers, usage });
}

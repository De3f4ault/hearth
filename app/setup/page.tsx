import { headers } from "next/headers";
import { SetupView } from "@/components/auth/setup-view";
import {
  getSessionSecret,
  isAuthEnabled,
  isHttpsRequest,
  isLoopbackHost,
} from "@/lib/auth/jwt";
import {
  checkRequestSession,
  getCurrentSessionVersion,
  requirePageSession,
} from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const passwordConfigured = isAuthEnabled();
  const secretConfigured = Boolean(getSessionSecret());

  if (passwordConfigured && secretConfigured) {
    await requirePageSession();
  }

  const headerList = await headers();
  const hostHeader = headerList.get("x-forwarded-host") ?? headerList.get("host");
  const isHttps = isHttpsRequest({ headers: headerList });
  const isLoopback = isLoopbackHost(hostHeader);

  const session = await checkRequestSession();
  const sessionVersion = await getCurrentSessionVersion().catch(() => 0);

  return (
    <SetupView
      passwordConfigured={passwordConfigured}
      secretConfigured={secretConfigured}
      isHttps={isHttps}
      isLoopback={isLoopback}
      authenticated={session.ok}
      sessionVersion={sessionVersion}
    />
  );
}

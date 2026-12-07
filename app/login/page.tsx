import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { getSessionSecret, isAuthEnabled, isLoopbackHost } from "@/lib/auth/jwt";
import { checkRequestSession } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

function sanitizeNextPath(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/chat";
  }
  if (raw === "/login") {
    return "/chat";
  }
  return raw;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const headerList = await headers();
  const hostHeader = headerList.get("x-forwarded-host") ?? headerList.get("host");

  if (!isAuthEnabled()) {
    if (isLoopbackHost(hostHeader)) {
      redirect("/chat");
    }
    redirect("/setup");
  }

  if (!getSessionSecret()) {
    redirect("/setup");
  }

  const session = await checkRequestSession();
  const { next } = await searchParams;
  const nextPath = sanitizeNextPath(next);

  if (session.ok) {
    redirect(nextPath);
  }

  return <LoginForm nextPath={nextPath} />;
}

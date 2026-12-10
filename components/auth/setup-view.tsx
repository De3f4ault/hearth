"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  LogOut,
  Shield,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface SetupViewProps {
  passwordConfigured: boolean;
  secretConfigured: boolean;
  isHttps: boolean;
  isLoopback: boolean;
  authenticated: boolean;
  sessionVersion: number;
}

export function SetupView({
  passwordConfigured,
  secretConfigured,
  isHttps,
  isLoopback,
  authenticated,
  sessionVersion,
}: SetupViewProps) {
  const router = useRouter();
  const [manifestReady, setManifestReady] = useState<boolean | null>(null);
  const [secureContext, setSecureContext] = useState<boolean | null>(null);
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    let active = true;
    setSecureContext(window.isSecureContext);
    fetch("/manifest.json")
      .then((res) => {
        if (active) setManifestReady(res.ok);
      })
      .catch(() => {
        if (active) setManifestReady(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleLogout(revokeAll: boolean) {
    setRevoking(true);
    try {
      const url = revokeAll ? "/api/auth/logout?all=true" : "/api/auth/logout";
      const res = await fetch(url, { method: "POST" });
      if (!res.ok) {
        toast.error("Failed to sign out");
        setRevoking(false);
        return;
      }
      toast.success(
        revokeAll ? "All active sessions revoked" : "Signed out of this session"
      );
      router.replace("/login");
      router.refresh();
    } catch {
      toast.error("Network error while signing out");
      setRevoking(false);
    }
  }

  const isSecure = secureContext ?? (isHttps || isLoopback);
  const pwaInstallable = Boolean(manifestReady && isSecure);

  return (
    <div className="min-h-dvh bg-background px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-muted/60">
              <Shield className="size-5 text-foreground" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                Hearth Security &amp; Network Setup
              </h1>
              <p className="text-xs text-muted-foreground">
                Access control, HTTPS transport, and mobile PWA readiness.
              </p>
            </div>
          </div>

          {authenticated ? (
            <Link
              href="/chat"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <ArrowLeft className="size-3.5" />
              Back to Chat
            </Link>
          ) : null}
        </div>

        {!passwordConfigured && !isLoopback ? (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-1">
                <p className="font-medium">
                  Network access is blocked until a password is configured.
                </p>
                <p className="text-xs opacity-90">
                  Hearth detected a non-localhost request while{" "}
                  <code className="rounded bg-destructive/15 px-1 py-0.5 font-mono">
                    HEARTH_PASSWORD
                  </code>{" "}
                  is unset. Add a password to{" "}
                  <code className="rounded bg-destructive/15 px-1 py-0.5 font-mono">
                    .env
                  </code>{" "}
                  (or Docker environment) and restart the server.
                </p>
              </div>
            </div>
          </div>
        ) : null}

        {passwordConfigured && !secretConfigured ? (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-1">
                <p className="font-medium">HEARTH_SESSION_SECRET is missing.</p>
                <p className="text-xs opacity-90">
                  Generate one with{" "}
                  <code className="rounded bg-destructive/15 px-1 py-0.5 font-mono">
                    openssl rand -hex 32
                  </code>{" "}
                  and pass it to{" "}
                  <code className="rounded bg-destructive/15 px-1 py-0.5 font-mono">
                    HEARTH_SESSION_SECRET
                  </code>{" "}
                  in <code className="font-mono">.env</code> or{" "}
                  <code className="font-mono">docker-compose.yml</code>.
                </p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Password
              </span>
              {passwordConfigured ? (
                <Badge
                  variant="outline"
                  className="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                >
                  <CheckCircle2 className="size-3" />
                  Set
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                >
                  <AlertTriangle className="size-3" />
                  Not Set
                </Badge>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {passwordConfigured
                ? "All routes require a signed 24h session cookie."
                : "Localhost only. LAN access is locked until set."}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                HTTPS
              </span>
              {isHttps ? (
                <Badge
                  variant="outline"
                  className="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                >
                  <CheckCircle2 className="size-3" />
                  Enabled
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                >
                  <AlertTriangle className="size-3" />
                  Disabled
                </Badge>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {isHttps
                ? "Encrypted transport, Secure cookies, and Clipboard API active."
                : "Plain HTTP. Use Caddy TLS or Tailscale for LAN encryption."}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                PWA Installable
              </span>
              {pwaInstallable ? (
                <Badge
                  variant="outline"
                  className="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                >
                  <Smartphone className="size-3" />
                  Installable
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                >
                  <Smartphone className="size-3" />
                  Needs HTTPS
                </Badge>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {pwaInstallable
                ? "Installable — use your browser's 'Add to Home Screen' or 'Install App' menu."
                : "PWA installation requires HTTPS. Use the Caddy overlay (docker compose -f docker-compose.yml -f docker-compose.tls.yml up -d) to enable HTTPS on your LAN. Over plain HTTP, you can still use 'Add to Home Screen' as a shortcut."}
            </p>
          </div>
        </div>

        <div className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold text-foreground">
              Configure Authentication
            </h2>
          </div>

          <ol className="list-decimal space-y-3 pl-4 text-xs leading-relaxed text-muted-foreground">
            <li>
              Generate a session secret (if not already auto-generated in{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                .env
              </code>
              ):
              <pre className="mt-1.5 overflow-x-auto rounded-lg border border-border bg-muted/50 p-2.5 font-mono text-[11px] text-foreground">
                openssl rand -hex 32
              </pre>
            </li>
            <li>
              Add a strong non-empty{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                HEARTH_PASSWORD
              </code>{" "}
              to{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                .env
              </code>
              :
              <pre className="mt-1.5 overflow-x-auto rounded-lg border border-border bg-muted/50 p-2.5 font-mono text-[11px] text-foreground">
                {`HEARTH_PASSWORD="your-strong-passphrase"\nHEARTH_SESSION_SECRET="your-64-char-hex-secret"`}
              </pre>
            </li>
            <li>
              Restart Hearth with LAN binding (local) or Docker TLS overlay:
              <p className="mt-1.5 text-xs font-medium text-destructive">
                WARNING: LAN mode binds to 0.0.0.0 and trusts forwarded headers
                from direct connections. Use Docker+Caddy unless this is a fully
                trusted LAN.
              </p>
              <pre className="mt-1.5 overflow-x-auto rounded-lg border border-border bg-muted/50 p-2.5 font-mono text-[11px] text-foreground">
                {`# Direct LAN dev / prod\npnpm dev:lan\n\n# Docker with local HTTPS (Caddy)\ndocker compose -f docker-compose.yml -f docker-compose.tls.yml up -d`}
              </pre>
            </li>
          </ol>
        </div>

        {passwordConfigured && authenticated ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Active Sessions
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Current session version:{" "}
                <span className="font-mono text-foreground">
                  v{sessionVersion}
                </span>
                . Revoking increments this counter and signs out every device.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={revoking}
                onClick={() => void handleLogout(false)}
                className="gap-1.5"
              >
                <LogOut className="size-3.5" />
                Sign out
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={revoking}
                onClick={() => void handleLogout(true)}
                className="gap-1.5"
              >
                <ShieldAlert className="size-3.5" />
                Log out all devices
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

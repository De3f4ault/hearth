"use client";

import { ArrowRight, Eye, EyeOff, Flame, Loader2, Lock } from "lucide-react";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { loginAction, type LoginActionState } from "@/app/login/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface LoginFormProps {
  nextPath: string;
}

const INITIAL_STATE: LoginActionState = { error: null };

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();

  return (
    <Button
      type="submit"
      disabled={pending || disabled}
      className="w-full gap-2"
    >
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" />
          <span>Unlocking Hearth…</span>
        </>
      ) : (
        <>
          <span>Continue</span>
          <ArrowRight className="size-4" />
        </>
      )}
    </Button>
  );
}

export function LoginForm({ nextPath }: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(
    loginAction,
    INITIAL_STATE
  );
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div
        className={cn(
          "w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm transition-opacity duration-200",
          isPending && "pointer-events-none opacity-50"
        )}
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex size-11 items-center justify-center rounded-xl border border-border bg-muted/60">
            <Flame className="size-5 text-foreground" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            Unlock Hearth
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Enter your Hearth password to continue.
          </p>
        </div>

        <form action={formAction} className="space-y-4">
          <input type="hidden" name="next" value={nextPath} />

          <div className="space-y-2">
            <Label htmlFor="hearth-password" className="text-xs font-medium">
              Password
            </Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="hearth-password"
                name="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your Hearth password"
                autoComplete="current-password"
                autoFocus
                disabled={isPending}
                required
                className="pr-9 pl-8"
              />
              <button
                type="button"
                disabled={isPending}
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none"
              >
                {showPassword ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
          </div>

          {state.error ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {state.error}
            </div>
          ) : null}

          <SubmitButton disabled={password.length === 0} />
        </form>
      </div>
    </div>
  );
}

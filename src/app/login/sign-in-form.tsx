"use client";

import { TRPCClientError } from "@trpc/client";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { safeNextPath } from "@/components/session/lock";
import { api } from "@/trpc/client";

const INPUT_CLASS =
  "w-full rounded border border-border-rule-strong bg-bg-workplane px-3 text-[13px] text-text-primary placeholder:text-text-muted transition-colors duration-120 focus-visible:border-accent-primary";

function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function resolveSignInError(cause: unknown): { message: string; retryAfterSeconds?: number } {
  const data = cause instanceof TRPCClientError ? cause.data : undefined;
  if (data?.code === "TOO_MANY_REQUESTS") {
    const retryAfter = data.retryAfterSeconds;
    const retryAfterSeconds =
      typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.ceil(retryAfter)
        : undefined;
    return {
      message: "Too many failed attempts. Wait before trying again.",
      retryAfterSeconds,
    };
  }
  if (data?.code === "UNAUTHORIZED" || data?.code === "BAD_REQUEST") {
    return { message: "Email or password is incorrect." };
  }
  return { message: "Couldn’t sign in. Try again." };
}

export function SignInForm({ readQueryParams = false }: { readQueryParams?: boolean }) {
  return readQueryParams ? <SignInFormWithQuery /> : <SignInFormInner locked={false} next="/dashboard" />;
}

function SignInFormWithQuery() {
  const searchParams = useSearchParams();
  const locked = searchParams.get("locked") === "1";
  const next = safeNextPath(searchParams.get("next") ?? undefined);
  return <SignInFormInner locked={locked} next={next} />;
}

function SignInFormInner({ locked, next }: { locked: boolean; next: string }) {
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [retryAt, setRetryAt] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const submitting = useRef(false);

  useEffect(() => {
    if (!retryAt) return;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1_000));
      setRemaining(seconds);
      if (!seconds) {
        setError("");
        setRetryAt(0);
      }
    }, 1_000);
    return () => clearInterval(timer);
  }, [retryAt]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || remaining) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email") ?? "");
    const password = String(fields.get("password") ?? "");
    submitting.current = true;
    setPending(true);
    setError("");

    try {
      await api.auth.login.mutate({ email, password });
      location.replace(next);
    } catch (cause) {
      const { message, retryAfterSeconds } = resolveSignInError(cause);
      if (retryAfterSeconds) {
        setRemaining(retryAfterSeconds);
        setRetryAt(Date.now() + retryAfterSeconds * 1_000);
      }
      setError(message);
      submitting.current = false;
      setPending(false);
    }
  }

  const passwordLabel = showPassword ? "Hide password" : "Show password";

  return (
    <>
      {locked && (
        <div
          role="status"
          className="mt-5 flex items-start gap-2.5 rounded border border-accent-border bg-accent-wash px-3 py-2.5 text-[12.5px]/[1.45] text-text-primary"
        >
          <LockKeyhole
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-accent-primary"
            size={14}
            strokeWidth={1.75}
          />
          <p>Workspace locked. Sign in to resume your session.</p>
        </div>
      )}
      <form className="mt-5 flex flex-col gap-4" onSubmit={signIn} aria-busy={pending}>
      {error && (
        <p
          id="sign-in-error"
          role="alert"
          className="rounded border border-status-danger-border bg-status-danger-fill px-3 py-2.5 text-[12.5px]/[1.4] text-status-danger-text"
        >
          {error}
        </p>
      )}
      <div className="grid gap-1.5">
        <label htmlFor="email" className="text-[12.5px] font-medium text-text-primary">
          Email
        </label>
        <input
          id="email"
          name="email"
          autoComplete="username"
          type="email"
          required
          className={`${INPUT_CLASS} h-9`}
        />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="password" className="text-[12.5px] font-medium text-text-primary">
          Password
        </label>
        <div className="relative">
          <input
            id="password"
            name="password"
            autoComplete="current-password"
            type={showPassword ? "text" : "password"}
            required
            className={`${INPUT_CLASS} h-9 pr-10`}
          />
          <button
            type="button"
            aria-label={passwordLabel}
            title={passwordLabel}
            className="absolute inset-y-1 right-1 grid w-8 place-items-center rounded text-text-muted transition-colors hover:text-text-primary"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? (
              <EyeOff aria-hidden="true" size={14} strokeWidth={1.75} />
            ) : (
              <Eye aria-hidden="true" size={14} strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>
      <button
        type="submit"
        disabled={pending || remaining > 0}
        className="mt-1 h-9 rounded border border-accent-primary bg-accent-primary px-4 text-center text-[13px] font-medium text-accent-on-primary transition-colors enabled:hover:border-accent-hover enabled:hover:bg-accent-hover disabled:border-border-rule disabled:bg-bg-frame disabled:text-text-muted"
      >
        {remaining > 0 ? (
          <span className="tabular-nums">Locked for {formatCountdown(remaining)}</span>
        ) : pending ? (
          "Signing in…"
        ) : (
          "Sign in"
        )}
      </button>
    </form>
    </>
  );
}

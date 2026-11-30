"use client";

import { TRPCClientError } from "@trpc/client";
import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/trpc/client";

export function SignInForm({ next }: { next: string }) {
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
      const data = cause instanceof TRPCClientError ? cause.data : undefined;
      if (data?.code === "TOO_MANY_REQUESTS") {
        const retryAfter = data.retryAfterSeconds;
        if (typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0) {
          const seconds = Math.ceil(retryAfter);
          setRemaining(seconds);
          setRetryAt(Date.now() + seconds * 1_000);
        }
        setError("Too many failed attempts. Wait before trying again.");
      } else if (data?.code === "UNAUTHORIZED" || data?.code === "BAD_REQUEST") {
        setError("Email or password is incorrect.");
      } else {
        setError("Couldn’t sign in. Try again.");
      }
      submitting.current = false;
      setPending(false);
    }
  }

  const input = "w-full rounded border border-border-hairline bg-bg-canvas px-3 text-text-primary placeholder:text-text-muted";
  const passwordLabel = showPassword ? "Hide password" : "Show password";
  const countdown = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;

  return (
    <form className="mt-4 flex flex-col gap-4" onSubmit={signIn} aria-busy={pending}>
      {error && (
        <p id="sign-in-error" role="alert" className="rounded border border-status-danger-border bg-status-danger-fill px-3 py-2.5 text-xs/4 text-status-danger-text">
          {error}
        </p>
      )}
      <div className="grid gap-1">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" autoComplete="username" type="email" required className={`${input} h-[38px]`} />
      </div>
      <div className="grid gap-1">
        <label htmlFor="password">Password</label>
        <div className="relative">
          <input id="password" name="password" autoComplete="current-password" type={showPassword ? "text" : "password"} required className={`${input} h-[34px] pr-10`} />
          <button type="button" aria-label={passwordLabel} title={passwordLabel} className="absolute inset-y-1 right-1 grid w-8 place-items-center rounded text-text-muted transition-colors hover:text-text-primary" onClick={() => setShowPassword(!showPassword)}>
            {showPassword ? <EyeOff aria-hidden="true" size={14} strokeWidth={1.75} /> : <Eye aria-hidden="true" size={14} strokeWidth={1.75} />}
          </button>
        </div>
      </div>
      <button type="submit" disabled={pending || remaining > 0} className="h-[33px] rounded bg-accent-primary px-3 text-center font-medium text-accent-on-primary transition-colors enabled:hover:bg-accent-primary/90 disabled:bg-border-hairline disabled:text-text-muted">
        {remaining > 0 ? <span className="tabular-nums">Locked for {countdown}</span> : pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

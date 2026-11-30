import { LockKeyhole } from "lucide-react";
import { Brand } from "@/components/brand/brand-mark";
import { ThemeToggle } from "@/components/preferences";
import { safeNextPath } from "@/components/session/lock";
import { SignInForm } from "@/app/login/sign-in-form";

type SearchParams = Promise<{ locked?: string | string[]; next?: string | string[] }>;

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const { locked, next } = await searchParams;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex justify-end px-5 pt-5 sm:px-7">
        <ThemeToggle />
      </header>
      <main className="grid flex-1 place-items-center px-3 py-6">
        <section aria-label="Sign in" className="w-full max-w-[360px] rounded-md border border-border-hairline bg-bg-surface px-[26px] py-7">
          <h1><Brand /></h1>
          <p className="eyebrow mt-2 text-text-muted">Private research workspace</p>
          {locked === "1" && (
            <div role="status" className="mt-4 flex items-center gap-2 rounded border border-accent-primary bg-accent-wash px-3 py-2.5 text-xs/4">
              <LockKeyhole aria-hidden="true" className="shrink-0 text-accent-primary" size={14} strokeWidth={1.75} />
              <p>Workspace locked. Sign in to resume your session.</p>
            </div>
          )}
          <SignInForm next={safeNextPath(typeof next === "string" ? next : undefined)} />
          <p className="mt-4 flex items-center justify-center gap-2 font-mono text-[11px] text-text-muted">
            <LockKeyhole aria-hidden="true" className="text-status-done-text" size={12} strokeWidth={1.75} />
            Owner access only
          </p>
        </section>
      </main>
    </div>
  );
}

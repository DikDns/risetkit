import { LockKeyhole } from "lucide-react";
import { Suspense } from "react";
import { Brand } from "@/components/brand/brand-mark";
import { ThemeToggle } from "@/components/preferences";
import { SignInForm } from "@/app/login/sign-in-form";

export default function LoginPage() {
  return (
    <div className="grid min-h-dvh bg-bg-workplane lg:grid-cols-[minmax(0,1fr)_440px]">
      <section className="flex flex-col justify-between border-b border-border-rule bg-bg-frame px-6 py-8 sm:px-10 lg:border-r lg:border-b-0 lg:px-12 lg:py-10">
        <div className="flex items-center justify-between gap-4">
          <Brand />
          <div className="lg:hidden">
            <ThemeToggle />
          </div>
        </div>

        <div className="my-10 max-w-[42ch] lg:my-0">
          <h1 className="text-[22px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary sm:text-[26px]/[1.2]">
            Personal research workbench
          </h1>
          <p className="mt-3 text-[13.5px]/[1.55] text-text-muted">
            Keep active manuscripts, comparative state-of-the-art tables, Zotero references, and
            advisor meeting actions synchronized between the web workspace and local AI agents.
          </p>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-border-rule pt-4 text-[12px] text-text-muted">
          <span className="inline-flex items-center gap-1.5">
            <LockKeyhole
              aria-hidden="true"
              className="text-accent-primary"
              size={13}
              strokeWidth={1.75}
            />
            Owner access only
          </span>
          <div className="hidden lg:block">
            <ThemeToggle />
          </div>
        </div>
      </section>

      <main className="flex flex-col justify-center px-6 py-10 sm:px-10">
        <section aria-label="Sign in" className="w-full max-w-[340px]">
          <h2 className="text-[18px]/[1.3] font-semibold tracking-[-0.015em] text-text-primary">
            Sign in
          </h2>
          <p className="mt-1 text-[13px]/[1.45] text-text-muted">
            Enter your owner credentials to unlock the workspace.
          </p>

          <Suspense fallback={<SignInForm />}>
            <SignInForm readQueryParams />
          </Suspense>
        </section>
      </main>
    </div>
  );
}

import { requireWebSession } from "@/server/auth";

export default async function DashboardPage() {
  // Next.js can render the page in parallel with its layout.
  await requireWebSession();

  return (
    <div className="flex flex-1 flex-col gap-5 p-4 md:px-7 md:py-6">
      <header>
        <h1 className="text-[22px]/[1.18] font-bold tracking-[-0.03em]">Dashboard</h1>
        <p className="mt-1 text-text-muted">Welcome to your research workspace.</p>
      </header>
      <section className="grid min-h-72 flex-1 place-items-center rounded-md border border-border-hairline bg-bg-surface p-5">
        <div className="max-w-sm text-center">
          <p className="eyebrow text-accent-primary">Private workspace ready</p>
          <h2 className="mt-3 text-[15px]/[1.25] font-semibold tracking-[-0.02em]">No research projects yet</h2>
        </div>
      </section>
    </div>
  );
}

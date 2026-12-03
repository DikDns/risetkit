import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function ResearchNotFoundPage() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-start gap-4 rounded-md border border-border-hairline bg-bg-surface p-6">
      <div className="space-y-1">
        <p className="eyebrow text-text-muted">404</p>
        <h1 className="text-[18px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
          Research project not found
        </h1>
        <p className="text-[13px]/[1.5] text-text-muted">
          This research project may have been renamed or deleted. Return to your dashboard to open
          an active project.
        </p>
      </div>
      <Button asChild variant="primary" size="md">
        <Link href="/dashboard">Back to Dashboard</Link>
      </Button>
    </div>
  );
}

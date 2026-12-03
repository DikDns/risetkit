import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function PaperNotFoundPage() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-start gap-4 rounded-md border border-border-hairline bg-bg-surface p-6">
      <div className="space-y-1">
        <p className="eyebrow text-text-muted">404</p>
        <h1 className="text-[18px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
          Paper not found
        </h1>
        <p className="text-[13px]/[1.5] text-text-muted">
          This paper could not be found in the requested research project. Return to your dashboard
          to browse active projects.
        </p>
      </div>
      <Button asChild variant="primary" size="md">
        <Link href="/dashboard">Back to Dashboard</Link>
      </Button>
    </div>
  );
}

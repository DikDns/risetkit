import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

export type EmptyStateProps = {
  icon?: ReactNode;
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
};

export function EmptyState({
  icon,
  eyebrow,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-start justify-center rounded border border-border-rule bg-bg-workplane-subtle px-6 py-7 text-left",
        className,
      )}
    >
      {icon && (
        <div className="mb-3 flex size-8 items-center justify-center rounded border border-border-rule bg-bg-workplane text-text-muted">
          {icon}
        </div>
      )}
      {eyebrow && <p className="text-[12px]/[1.35] font-medium text-accent-primary">{eyebrow}</p>}
      <h3
        className={cn(
          "text-[15px]/[1.3] font-semibold tracking-[-0.01em] text-text-primary",
          eyebrow && "mt-1",
        )}
      >
        {title}
      </h3>
      {description && (
        <p className="mt-1.5 max-w-[60ch] text-[13px]/[1.5] text-text-muted">{description}</p>
      )}
      {action && <div className="mt-4 flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

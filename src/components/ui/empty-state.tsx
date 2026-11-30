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
        "flex flex-col items-center justify-center rounded-md border border-border-hairline bg-bg-surface px-5 py-8 text-center",
        className,
      )}
    >
      {icon && (
        <div className="mb-3 flex size-9 items-center justify-center rounded-md border border-border-hairline bg-bg-canvas text-text-muted">
          {icon}
        </div>
      )}
      {eyebrow && <p className="eyebrow text-accent-primary">{eyebrow}</p>}
      <h3 className={cn("text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary", eyebrow && "mt-2")}>
        {title}
      </h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-[12px]/[1.45] text-text-muted">{description}</p>
      )}
      {action && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}

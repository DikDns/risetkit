import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { HTMLAttributes } from "react";
import { cn } from "@/components/ui/cn";

export const statusPillVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border px-2 py-[2px] text-[12px]/[1.25] font-medium transition-colors duration-120",
  {
    variants: {
      variant: {
        done: "border-status-done-border bg-status-done-fill text-status-done-text",
        pending: "border-status-pending-border bg-status-pending-fill text-status-pending-text",
        neutral: "border-border-rule bg-status-neutral-fill text-status-neutral-text",
        danger: "border-status-danger-border bg-status-danger-fill text-status-danger-text",
        accent: "border-accent-border bg-accent-wash text-accent-primary",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export type StatusPillProps = HTMLAttributes<HTMLSpanElement> &
  VariantProps<typeof statusPillVariants> & {
    asChild?: boolean;
  };

export function StatusPill({ className, variant, asChild = false, ...props }: StatusPillProps) {
  const Component = asChild ? Slot.Root : "span";
  return <Component className={cn(statusPillVariants({ variant }), className)} {...props} />;
}

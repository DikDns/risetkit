import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { HTMLAttributes } from "react";
import { cn } from "@/components/ui/cn";

export const statusPillVariants = cva(
  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[12px] px-2 py-[2px] text-[11px]/[1.1] font-medium transition-colors duration-150",
  {
    variants: {
      variant: {
        done: "bg-status-done-fill text-status-done-text",
        pending: "bg-status-pending-fill text-status-pending-text",
        neutral: "border border-border-hairline bg-status-neutral-fill text-status-neutral-text",
        danger: "border border-status-danger-border bg-status-danger-fill text-status-danger-text",
        accent: "bg-accent-wash text-accent-primary",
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

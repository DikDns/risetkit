import { Label as RadixLabel } from "radix-ui";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/components/ui/cn";

export type LabelProps = ComponentPropsWithoutRef<typeof RadixLabel.Root> & {
  eyebrow?: boolean;
  required?: boolean;
};

export function Label({ className, eyebrow = false, required = false, children, ...props }: LabelProps) {
  return (
    <RadixLabel.Root
      className={cn(
        "inline-flex items-center gap-1 select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        eyebrow
          ? "eyebrow text-text-muted"
          : "text-[12px]/[1.4] font-medium text-text-primary",
        className,
      )}
      {...props}
    >
      {children}
      {required && (
        <span aria-hidden="true" className="text-status-danger-text">
          *
        </span>
      )}
    </RadixLabel.Root>
  );
}
